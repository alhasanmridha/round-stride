export const languages = { python: 'Python', cpp: 'C++', java: 'Java', kotlin: 'Kotlin' }
export type Language = keyof typeof languages
export type Settings = { minutes: number, language: Language }
export type Problem = {
  id: string, title: string, statement: string, constraints: string, input: string, output: string,
  samples: { input: string, expected: string }[]
}
export type Report = {
  checks: string[], ran_final: boolean, ai: boolean,
  runs: { revision: number, kind: string, status: string }[],
  ratings: { category: string, score: number | null, feedback: string }[]
}
export type Session = Settings & {
  id: string, state: 'active' | 'discussion' | 'scoring' | 'complete', started_at: string,
  problem: Problem, source: string, revision: number, deadline: string, server_time: string,
  followup: string | null, report: Report | null
}
export type History = (Pick<Session, 'id' | 'language' | 'minutes' | 'started_at' | 'state'> & { title: string })[]
export type Me = { eligible: boolean, active: Session | null, reset: string }
export type Run = { status: string, revision: number, kind: string, result?: { stdout: string, stderr: string, expected: string | null } }
export type Config = { local: boolean, email: string | null, voice: boolean, google: boolean, csrf: string }
let csrf = ''

export async function init(): Promise<Config> {
  const res = await fetch('/api/v1/config')
  if (!res.ok) throw Error('Could not load configuration.')
  const config: Config = await res.json()
  csrf = config.csrf
  return config
}

export async function api<T>(path: string, data?: object, method = data ? 'POST' : 'GET'): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(40000)
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || 'Request failed (' + response.status + '). Please try again.')
  }
  return response.json()
}
export const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
export const message = (e: unknown) => e instanceof Error ? e.message : 'Please try again.'
export const date = (s: string) => new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
