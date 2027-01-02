import { api, wait } from './api.ts'

export async function getMic() {
  if (!navigator.mediaDevices) throw Error('Use HTTPS or localhost to enable your microphone.')
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
}

export type Connection = {
  controller: string
  close: () => void
  mute: (muted: boolean) => void
  retry: () => void
}

type Answer = { controller: string, connection: string, sdp: string }

// Tab ownership lasts for the interview. Each media exchange has a shorter lifetime.
export async function connect(path: string, mic: MediaStream | null, offline: (lost: boolean) => void,
  controller: string, voice = true, resume = false): Promise<Connection> {
  let stopped = false
  let muted = false
  let reconnecting = false
  let track: MediaStreamTrack | undefined
  let release = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let delay = 1000

  function close() {
    stopped = true
    clearTimeout(timer)
    release()
  }
  function retry() {
    if (!voice || stopped || reconnecting || timer) return
    offline(true)
    release()
    timer = setTimeout(async () => {
      timer = undefined
      if (stopped) return
      reconnecting = true
      try {
        await exchange(await getMic(), true)
        delay = 1000
        if (!stopped) offline(false)
      } catch {
        delay = Math.min(30000, delay * 2)
        reconnecting = false
        retry()
      } finally { reconnecting = false }
    }, delay)
  }

  async function exchange(stream: MediaStream, recovering: boolean) {
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
    const audio = new Audio()
    const pc = new RTCPeerConnection()
    const local = stream.getAudioTracks()[0]
    track = local
    local.enabled = false
    let disposed = false
    let generation = ''
    const channel = pc.createDataChannel('oai-events')
    const disconnect = () => {
      if (generation) void api(path + '/presence', { controller, connection: generation, close: true }).catch(() => {})
    }
    release = () => {
      if (disposed) return
      disposed = true
      disconnect()
      pc.onconnectionstatechange = pc.ontrack = null
      local.onended = null
      channel.onclose = null
      channel.close()
      pc.close()
      audio.pause()
      audio.srcObject = null
      local.stop()
    }
    try {
      audio.autoplay = true
      pc.ontrack = event => { audio.srcObject = event.streams[0] ?? new MediaStream([event.track]) }
      pc.addTrack(local, stream)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      const answer = await api<Answer>(path + '/voice', { controller, sdp: offer.sdp })
      generation = answer.connection
      if (disposed) { disconnect(); return }
      await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
      const until = Date.now() + 15000
      while (pc.connectionState !== 'connected' || channel.readyState !== 'open') {
        if (disposed || ['failed','closed'].includes(pc.connectionState) || Date.now() > until)
          throw Error('Audio connection failed. Please retry.')
        await wait(100)
      }
      if (!audio.srcObject) throw Error('No interviewer audio track. Please retry.')
      if (recovering) {
        const status = await api<{active: boolean, connected: boolean}>(path + '/presence',
          { controller, connection: generation, ready: true })
        if (!status.active) { close(); return }
        if (!status.connected) throw Error('Voice control unavailable.')
      }
      if (disposed) return
      void audio.play().catch(() => { if (!disposed) retry() })
      local.enabled = !muted
      local.onended = channel.onclose = retry
      pc.onconnectionstatechange = () => {
        if (['failed','disconnected','closed'].includes(pc.connectionState)) retry()
      }
    } catch (error) { release(); throw error }
  }

  if (voice) {
    if (!mic) retry()
    else {
      try { await exchange(mic, resume) }
      catch (error) { if (resume) retry(); else throw error }
    }
  }
  return { controller, close, retry, mute: value => {
    muted = value
    if (track) track.enabled = !value
  } }
}
