import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  coaching,
  defaultSizes,
  initialMode,
  modeBlocked,
  panelSizes,
  practiceView,
  verdict,
} from '../src/view.ts'
import type { History, Me, Report, Session } from '../src/api.ts'

test('layout preferences are bounded even with bad storage data', () => {
  assert.deepEqual(panelSizes(null), defaultSizes)
  assert.deepEqual(panelSizes({ problem: NaN, tests: Infinity }), defaultSizes)
  assert.deepEqual(panelSizes({ problem: -4, tests: 120 }), { problem: 25, tests: 70 })
  assert.deepEqual(panelSizes({ problem: 88, tests: 5 }), { problem: 62, tests: 20 })
  assert.deepEqual(panelSizes({ problem: 34.2, tests: 36 }), { problem: 34, tests: 36 })
})

const ready: Me = { eligible: true, active: null, reset: '2027-01-04T00:00:00Z' }
const rows: History = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
  id,
  title: id,
  state: 'complete',
  language: 'cpp',
  minutes: 30,
  started_at: '2026-12-21T00:00:00Z',
}))
test('Practice shows setup on the first visit and at most three recent rows after reset', () => {
  assert.deepEqual(practiceView(ready, []), { status: 'ready', featured: undefined, recent: [] })
  assert.deepEqual(practiceView(ready, rows).recent, rows.slice(0, 3))
})
test('Practice prioritizes a running interview and handles unavailable history', () => {
  const used = { ...ready, eligible: false }
  assert.equal(practiceView(used, []).status, 'used')
  const ongoing = { ...used, active: { id: 'a' } as Session }
  assert.equal(practiceView(ongoing, []).status, 'resume')
  assert.deepEqual(practiceView(ongoing, rows).recent, rows.slice(1, 4))
})
test('a featured report is not repeated under recent interviews', () => {
  const used = { ...ready, eligible: false }
  for (const state of ['scoring', 'complete'] as const) {
    const first = { ...rows[0], state }
    assert.deepEqual(practiceView(used, [first, ...rows.slice(1)]), {
      status: state,
      featured: first,
      recent: rows.slice(1, 4),
    })
  }
})
const example = (...scores: (number | null)[]): Report => ({
  ai: true,
  checks: [],
  runs: [],
  ran_final: false,
  ratings: scores.map((score, i) => ({ category: String(i), score, feedback: 'Practice example' })),
})
test('coaching keeps the evidence, skips missing ratings, and leaves category order alone', () => {
  const report = example(null, 5, 9, 7, null)
  const { strength, focus } = coaching(report)
  assert.equal(strength?.category, '2')
  assert.equal(focus?.category, '1')
  assert.deepEqual(
    report.ratings.map((r) => r.score),
    [null, 5, 9, 7, null]
  )
  assert.deepEqual(coaching(example(null, null)), { strength: undefined, focus: undefined })
  assert.equal(coaching(example(null, 3)).strength, undefined)
  assert.equal(coaching(example(8, 8)).focus, undefined)
})
test('completed custom runs and unavailable checks do not imply pass or failure', () => {
  assert.equal(verdict('passed'), 'good')
  assert.equal(verdict('completed'), 'muted')
  assert.equal(verdict('unavailable'), 'muted')
  assert.equal(verdict('wrong_answer'), 'bad')
})

test('mode preferences only apply locally and never select paid voice on a fresh profile', () => {
  assert.equal(initialMode(true, null), 'practice')
  assert.equal(initialMode(true, 'unknown'), 'practice')
  assert.equal(initialMode(true, 'chatgpt'), 'chatgpt')
  assert.equal(initialMode(true, 'voice'), 'voice')
  assert.equal(initialMode(false, 'chatgpt'), 'voice')
})

test('missing consent prevents starting text but leaves editing and tests available on resume', () => {
  assert.equal(modeBlocked('chatgpt', false, true, false), true)
  assert.equal(modeBlocked('chatgpt', true, false, false), false)
  assert.equal(modeBlocked('chatgpt', false, false, true), false)
  assert.equal(modeBlocked('voice', false, false, true), true)
  assert.equal(modeBlocked('practice', false, false, false), false)
})

test('a local score in progress stays in recent interviews without blocking a new session', () => {
  const view = practiceView({ ...ready, reset: null }, [{ ...rows[0], state: 'scoring' }])
  assert.equal(view.status, 'ready')
  assert.equal(view.recent[0].state, 'scoring')
})
