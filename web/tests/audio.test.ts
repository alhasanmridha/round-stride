import test from 'node:test'
import assert from 'node:assert/strict'
import { connect } from '../src/audio.ts'

function mockAudio(fail = false) {
  const sent: string[] = []
  let stopped = false, closed = false, paused = false
  const track = { enabled: true, stop() { stopped = true } }
  const stream = { getAudioTracks: () => [track] }
  const peer = {
    ontrack: (_event: unknown) => { }, connectionState: 'connected',
    addTrack() { }, createDataChannel: () => ({ readyState: 'open', close() { } }),
    createOffer: async () => ({ sdp: 'v=0' }), setLocalDescription: async () => { },
    setRemoteDescription: async () => peer.ontrack({ streams: [stream] }),
    close() { closed = true }
  }
  Object.assign(globalThis, {
    localStorage: { prepId: 'demo-test' },
    fetch: async (url: string) => {
      sent.push(url)
      return fail ? Response.json({ error: 'Voice unavailable' }, { status: 503 }) : Response.json({ controller: 'tab-1', connection: 'call-1', sdp: 'answer' })
    },
    Audio: class { play() { return Promise.resolve() } pause() { paused = true } },
    RTCPeerConnection: function() { return peer }
  })
  return { stream: stream as unknown as MediaStream, track, sent, clean: () => stopped && closed && paused }
}
test('media connects, mute affects the microphone and closure releases all resources once', async () => {
  const mock = mockAudio()
  const call = await connect('/interviews/one', mock.stream, () => { }, 'tab-1')
  assert.equal(call.controller, 'tab-1')
  call.mute(true)
  assert.equal(mock.track.enabled, false)
  call.mute(false)
  assert.equal(mock.track.enabled, true)
  call.close()
  call.close()
  assert.ok(mock.clean())
  assert.deepEqual(mock.sent, ['/api/v1/interviews/one/voice', '/api/v1/interviews/one/presence'])
})
test('failed setup stops the microphone and never reveals the problem', async () => {
  const mock = mockAudio(true)
  await assert.rejects(connect('/interviews/two', mock.stream, () => { }, 'tab-1'), /Voice unavailable/)
  assert.ok(mock.clean())
  assert.deepEqual(mock.sent, ['/api/v1/interviews/two/voice'])
})

test('reconnection keeps the tab and mute setting and stops a scheduled retry on exit', async () => {
  const mock = mockAudio()
  const log: boolean[] = []
  const requests: [string, any][] = []
  Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {
    mediaDevices: {getUserMedia: async () => mock.stream}
  }})
  Object.assign(globalThis, {
    fetch: async (url: string, options: RequestInit) => {
      requests.push([url, JSON.parse(options.body as string)])
      return Response.json(url.endsWith('/presence') ? {active:true, connected:true} :
         {controller:'one',connection:'conn-' + requests.length,sdp:'answer'})
    }
  })
  const call = await connect('/interviews/resume',mock.stream, lost => log.push(lost),'one')
  call.mute(true)
  call.retry()
  call.retry()
  await new Promise(resolve => setTimeout(resolve, 1150))
  assert.deepEqual(log, [true,false])
  assert.equal(mock.track.enabled,false)
  assert.deepEqual(requests.filter(([url]) => url.endsWith('/voice')).map(([,body]) => body.controller),['one','one'])
  call.retry()
  call.close()
  await new Promise(resolve => setTimeout(resolve, 1150))
  assert.equal(requests.filter(([url]) => url.endsWith('/voice')).length,2)
})
