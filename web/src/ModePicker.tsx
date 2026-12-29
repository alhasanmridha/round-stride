import { useEffect, useState } from 'react'
import { MessagesSquare, Mic, PenLine, SlidersHorizontal } from 'lucide-react'
import { api, message, type Config, type Mode, type Session } from './api'
import { Alert } from './ui'
import { initialMode, modeBlocked } from './view'

type Account = { id: string; label: string; connected: boolean; enabled: boolean }
type Accounts = { accounts: Account[]; selected: string | null }

export function ManageUsage() {
  return (
    <a className="usage-link" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
      Manage usage
    </a>
  )
}

export function useMode(config: Config, active: Session | null) {
  const [selected, select] = useState(() =>
    initialMode(config.local, config.local ? localStorage.getItem('roundstride.mode') : null)
  )
  const mode = active?.mode ?? selected
  const [profiles, setProfiles] = useState<Accounts>()
  const [choice, setChoice] = useState('')
  function choose(id: string) {
    setChoice(id)
    localStorage.setItem('roundstride.account', id)
  }
  const [error, setError] = useState('')
  const [working, work] = useState(false)
  const account = profiles?.accounts.find((a) => a.id === (active?.account || choice || profiles.selected))
  const blocked = working || modeBlocked(mode, !!active, config.voice, !!account?.enabled)
  function change(next: Mode) {
    localStorage.setItem('roundstride.mode', next)
    select(next)
    setError('')
  }
  useEffect(() => {
    if (mode !== 'chatgpt') return
    let live = true
    api<Accounts>('/chatgpt/accounts')
      .then((data) => {
        if (live) {
          setProfiles(data)
          const recent = localStorage.getItem('roundstride.account')
          if (recent && data.accounts.some((a) => a.id === recent)) setChoice(recent)
        }
      })
      .catch((e) => {
        if (live) setError(message(e))
      })
    return () => {
      live = false
    }
  }, [mode])
  async function connect(id?: string) {
    work(true)
    setError('')
    try {
      const { url } = await api<{ url: string }>('/chatgpt/connect', { account: id })
      location.assign(url)
    } catch (e) {
      work(false)
      setError(message(e))
    }
  }
  async function disconnect() {
    work(true)
    setError('')
    try {
      const result = await api<{ revoked: boolean }>('/chatgpt/disconnect', { account: account?.id })
      setProfiles(await api<Accounts>('/chatgpt/accounts'))
      if (!result.revoked)
        setError('Signed out locally. Check your ChatGPT login connections to confirm disconnection.')
    } catch (e) {
      setError(message(e))
    } finally {
      work(false)
    }
  }
  return { mode, change, account, profiles, choose, error, blocked, working, connect, disconnect }
}

export function ModePicker({
  picker: p,
  voice,
  busy,
  resume,
}: {
  picker: ReturnType<typeof useMode>
  voice: boolean
  busy: boolean
  resume: boolean
}) {
  const { account, profiles, mode } = p
  const disabled = busy || p.working
  return (
    <fieldset disabled={disabled} className="mode-picker">
      <legend>
        <SlidersHorizontal />
        {resume && mode === 'chatgpt' ? 'Interview account' : 'Interview mode'}
      </legend>
      {!resume && (
        <div className="mode-options">
          <button aria-pressed={mode === 'practice'} onClick={() => p.change('practice')}>
            <PenLine />
            Independent
          </button>
          <button aria-pressed={mode === 'chatgpt'} onClick={() => p.change('chatgpt')}>
            <MessagesSquare />
            ChatGPT text
          </button>
          {(voice || mode === 'voice') && (
            <button aria-pressed={mode === 'voice'} onClick={() => p.change('voice')}>
              <Mic />
              Live voice
            </button>
          )}
        </div>
      )}
      {mode === 'practice' && (
        <p>Work at your own pace with local tests and optional spoken prompts. AI feedback is off.</p>
      )}
      {mode === 'voice' && (
        <p>
          {voice
            ? 'Live voice and scoring use your separately billed OpenAI API key.'
            : resume
              ? 'Restore LIVE_VOICE and your API key to resume this voice interview.'
              : 'Voice is unavailable. Configure LIVE_VOICE and an API key, or select another mode.'}
        </p>
      )}
      {mode === 'chatgpt' && (
        <>
          <p>
            Send your messages, code and test results to OpenAI for a text interview and scored feedback. This
            uses your ChatGPT allowance or permitted credits. <ManageUsage />
          </p>
          <div className="account-controls">
            {profiles && profiles.accounts.length > 0 && (
              <select
                aria-label="ChatGPT account"
                disabled={resume}
                value={account?.id ?? ''}
                onChange={(e) => p.choose(e.target.value)}
              >
                {profiles.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} · {a.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            )}
            {!profiles && !p.error ? (
              <span>Checking connection…</span>
            ) : account?.enabled ? (
              <strong className="good">Plan connected</strong>
            ) : (
              <button className="btn inverse" onClick={() => p.connect(account?.id)}>
                Continue with ChatGPT
              </button>
            )}
            {account?.enabled && (
              <button className="link-action" onClick={() => p.connect(account.id)}>
                Reconnect
              </button>
            )}
            {!resume && account && (
              <button className="link-action" onClick={() => p.connect()}>
                Add account
              </button>
            )}
            {account?.connected && (
              <button className="link-action" onClick={p.disconnect}>
                Disconnect
              </button>
            )}
          </div>
          {account?.connected && !account.enabled && (
            <p>Signed in. Continue again to authorize plan usage.</p>
          )}
          {resume && !account?.enabled && (
            <p>The timer is running. You can resume coding while ChatGPT is unavailable.</p>
          )}
          {p.error && <Alert>{p.error}</Alert>}
        </>
      )}
    </fieldset>
  )
}
