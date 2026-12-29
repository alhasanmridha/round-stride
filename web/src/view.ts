import type { History, Me, Mode, Report } from './api.ts'

export function initialMode(local: boolean, last: string | null): Mode {
  if (!local) return 'voice'
  return last === 'voice' || last === 'chatgpt' ? last : 'practice'
}

export function modeBlocked(mode: Mode, resuming: boolean, voice: boolean, plan: boolean) {
  // A disconnected candidate can still finish their code against the original deadline.
  return (mode === 'chatgpt' && !resuming && !plan) || (mode === 'voice' && !voice)
}

export const defaultSizes = { problem: 38, tests: 34 }
export type Sizes = typeof defaultSizes

// Sizes are percentages of each split's available space, independent of screen pixels.
export function panelSizes(saved: Partial<Sizes> | null): Sizes {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.round(Math.max(min, Math.min(value, max)))
      : fallback
  return {
    problem: clamp(saved?.problem, defaultSizes.problem, 25, 62),
    tests: clamp(saved?.tests, defaultSizes.tests, 20, 70),
  }
}

export function practiceView(me: Me, history: History) {
  const featured = !me.active && !me.eligible ? history[0] : undefined
  const status = me.active ? 'resume' : me.eligible ? 'ready' : (featured?.state ?? 'used')
  const recent = history.filter((row) => row.id !== featured?.id && row.id !== me.active?.id).slice(0, 3)
  return { featured, status, recent }
}

export function coaching(report: Report) {
  const assessed = report.ratings.filter((item) => item.score !== null)
  const sorted = assessed.sort((a, b) => b.score! - a.score!)
  const highest = sorted[0],
    lowest = sorted.at(-1)
  // Don't call a low rating a strength or suggest a gap based on tied scores.
  const strength = highest && highest.score! >= 7 ? highest : undefined
  const focus = lowest && lowest.score !== strength?.score ? lowest : undefined
  return { strength, focus }
}

export function verdict(status: string) {
  if (status === 'passed') return 'good'
  if (['unavailable', 'pending', 'completed'].includes(status)) return 'muted'
  return 'bad'
}
