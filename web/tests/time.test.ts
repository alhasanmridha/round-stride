import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countdown, remaining } from '../src/time.ts'
test('restore server time after twelve minutes', () => {
  const deadline = '2026-12-28T00:30:00Z'
  const start = '2026-12-28T00:00:00Z'
  assert.equal(countdown(remaining(deadline, start, 720000)), '18:00')
  assert.equal(countdown(remaining(deadline, start, 1500000)), '05:00')
  assert.equal(countdown(remaining(deadline, start, 1900000)), '00:00')
})
