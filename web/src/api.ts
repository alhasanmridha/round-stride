import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const languages = { python: 'Python', cpp: 'C++', java: 'Java', kotlin: 'Kotlin' }
export type Language = keyof typeof languages
export type Mode = 'practice' | 'voice' | 'chatgpt'
export type Settings = { minutes: number; language: Language; mode: Mode; account?: string | null }
export type Turn = { message: string | null; revision: number; reply: string; discussion: boolean }
export type Problem = {
  id: string
  title: string
  statement: string
  constraints: string
  input: string
  output: string
  samples: { input: string; expected: string }[]
}
export type Report = {
  feedback_error?: string
  checks: string[]
  ran_final: boolean
  ai: boolean
  runs: { revision: number; kind: string; status: string }[]
  ratings: { category: string; score: number | null; feedback: string }[]
}
export type Session = Settings & {
  turns: Turn[] | null
  plan_limited: boolean
  feedback: 'ready' | 'retrying' | 'retryable' | 'expired' | 'limited'
  retry_until: string | null
  id: string
  state: 'active' | 'discussion' | 'scoring' | 'complete'
  started_at: string
  problem: Problem
  source: string
  revision: number
  deadline: string
  server_time: string
  followup: string | null
  report: Report | null
}
export type History = (Pick<Session, 'id' | 'language' | 'minutes' | 'started_at' | 'state'> & {
  title: string
  retryable?: boolean
})[]
export type Me = { eligible: boolean; active: Session | null; reset: string | null }
export type Run = {
  status: string
  revision: number
  kind: string
  result?: { stdout: string; stderr: string; expected: string | null }
}
export type Config = { local: boolean; supabase: [string, string] | null; voice: boolean }
export let auth: SupabaseClient | null = null

export async function init() {
  const config: Config = await fetch('/api/v1/config').then((r) => r.json())
  if (config.supabase) auth = createClient(...config.supabase)
  if (!auth && !localStorage.prepId) localStorage.prepId = 'demo-' + crypto.randomUUID()
  return config
}

export async function api<T>(path: string, data?: object, method = data ? 'POST' : 'GET'): Promise<T> {
  const token = auth ? (await auth.auth.getSession()).data.session?.access_token : localStorage.prepId
  const response = await fetch('/api/v1' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(/\/(turns|retry)$/.test(path) ? 115000 : 40000),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw Object.assign(
      new Error(error.error || 'Request failed (' + response.status + '). Please try again.'),
      { status: response.status }
    )
  }
  return response.json()
}
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
export const date = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
