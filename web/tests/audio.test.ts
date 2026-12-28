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
      return fail ? Response.json({ error: 'Voice unavailable' }, { status: 503 }) : Response.json({ controller: 'tab-1', sdp: 'answer' })
    },
    Audio: class { play() { return Promise.resolve() } pause() { paused = true } },
    RTCPeerConnection: function() { return peer }
  })
  return { stream: stream as unknown as MediaStream, track, sent, clean: () => stopped && closed && paused }
}
test('media connects, mute affects the microphone and closure releases all resources once', async () => {
  const mock = mockAudio()
  const call = await connect('/interviews/one', mock.stream, () => { })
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
  await assert.rejects(connect('/interviews/two', mock.stream, () => { }), /Voice unavailable/)
  assert.ok(mock.clean())
  assert.deepEqual(mock.sent, ['/api/v1/interviews/two/voice'])
})
