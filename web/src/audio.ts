import { api, wait } from './api.ts'

export async function getMic() {
  if (!navigator.mediaDevices) throw Error('Use HTTPS or localhost to enable your microphone.')
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
}
export type Connection = { controller: string, close: () => void, mute: (muted: boolean) => void }

export async function connect(path: string, mic: MediaStream | null, disconnected: () => void): Promise<Connection> {
  if (!mic) {
    const { controller } = await api<{ controller: string }>(path + '/voice', {})
    return { controller, close: () => { }, mute: () => { } }
  }
  const pc = new RTCPeerConnection()
  const audio = new Audio()
  audio.autoplay = true
  pc.ontrack = event => { audio.srcObject = event.streams[0] ?? new MediaStream([event.track]) }
  const track = mic.getAudioTracks()[0]
  track.enabled = false
  pc.addTrack(track, mic)
  const channel = pc.createDataChannel('oai-events')
  let controller = ''
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    if (controller) void api(path + '/presence', { controller, close: true }).catch(() => { })
    pc.onconnectionstatechange = null
    track.onended = null
    channel.close()
    pc.close()
    audio.pause()
    audio.srcObject = null
    track.stop()
  }
  try {
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    const answer = await api<{ controller: string, sdp: string }>(path + '/voice', { sdp: offer.sdp })
    controller = answer.controller
    await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
    const until = Date.now() + 15000
    while (pc.connectionState !== 'connected' || channel.readyState !== 'open') {
      if (['failed', 'closed'].includes(pc.connectionState) || Date.now() > until) throw Error('Audio connection failed. Please retry.')
      await wait(100)
    }
    if (!audio.srcObject) throw Error('No interviewer audio track. Please retry.')
    // The provider may send no audio until /start. Wait for a connected
    // media track and data channel, not the first spoken sentence.
    void audio.play().catch(disconnected)
    track.enabled = true
    track.onended = disconnected
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) disconnected()
    }
    return { controller, close, mute: (muted: boolean) => { track.enabled = !muted } }
  } catch (e) { close(); throw e }
}
