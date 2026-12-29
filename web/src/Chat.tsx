import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, MessagesSquare, Send } from 'lucide-react'
import { api, message, type Session, type Turn } from './api'
import { ManageUsage } from './ModePicker'

type Props = {
  session: Session
  controller: string
  save: () => Promise<number>
  disabled: boolean
  paused: boolean
  code: string
  custom: string
  onReply: () => void
}

export function Chat({ session, controller, save, disabled, paused, code, custom, onReply }: Props) {
  const [turns, update] = useState(session.turns || [])
  const [input, type] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [limited, setLimited] = useState(session.plan_limited)
  const [open, expand] = useState(true)
  const [visible, setVisible] = useState(!document.hidden)
  useEffect(() => {
    const change = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  const log = useRef<HTMLDivElement>(null)
  const activity = useRef(0)
  const asked = useRef(false)
  const discussion = session.state === 'discussion'

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns, pending, error, open, discussion])
  useEffect(() => {
    activity.current++
    asked.current = false
  }, [code, custom, input, paused, discussion, disabled, open])
  useEffect(() => {
    if (discussion) expand(true)
  }, [discussion])

  async function send(text: string | null) {
    if (pending !== null || limited || disabled) return
    const generation = activity.current
    setPending(text ?? '')
    setError('')
    if (text) type('')
    try {
      const revision = await save()
      if (!text && (generation !== activity.current || document.hidden)) return
      const turn = await api<Turn & { skipped?: boolean }>('/interviews/' + session.id + '/turns', {
        request_id: crypto.randomUUID(),
        controller,
        revision,
        message: text,
      })
      if (turn.skipped || (!text && (generation !== activity.current || document.hidden))) return
      update((previous) => [...previous, turn])
      onReply()
    } catch (e) {
      if (text) type(text)
      if ((e as { status?: number }).status === 429) setLimited(true)
      else if (text || generation === activity.current) setError(message(e))
    } finally {
      setPending(null)
    }
  }
  useEffect(() => {
    if (
      !visible ||
      disabled ||
      discussion ||
      !open ||
      paused ||
      input ||
      limited ||
      pending !== null ||
      error ||
      asked.current
    )
      return
    const timer = window.setTimeout(() => {
      if (!document.hidden && !asked.current) {
        asked.current = true
        void send(null)
      }
    }, 100000)
    return () => clearTimeout(timer)
  }, [visible, disabled, discussion, open, paused, input, limited, pending, code, custom, error])

  function submit() {
    if (input.trim()) void send(input.trim())
  }
  const split = turns.findIndex((t) => t.discussion)
  return (
    <section className={'text-chat' + (open ? ' expanded' : '')} aria-label="Text interview">
      <button className="chat-heading" onClick={() => expand(!open)} aria-expanded={open}>
        <MessagesSquare />
        {discussion ? 'Follow-up discussion' : 'AI interviewer'}
        {open ? <ChevronDown /> : <ChevronUp />}
      </button>
      {open && (
        <>
          <div className="transcript" ref={log} role="log" aria-label="Interview messages">
            <p>
              What would you clarify about {session.problem.title} before you start? Walk me through your
              approach.
            </p>
            {turns.map((t, i) => (
              <div key={i}>
                {i === split && <p className="followup">{session.followup}</p>}
                {t.message && <p className="candidate">{t.message}</p>}
                <p>{t.reply}</p>
              </div>
            ))}
            {discussion && split < 0 && <p className="followup">{session.followup}</p>}
            {pending && <p className="candidate">{pending}</p>}
            {pending !== null && <p className="muted">Interviewer is thinking…</p>}
            {error && (
              <p role="alert" className="bad">
                {error}
              </p>
            )}
            {limited && (
              <p role="status">
                ChatGPT limit reached. You can still code and test. Retry scoring from your report within
                seven days.
              </p>
            )}
          </div>
          <div className="composer">
            <textarea
              rows={2}
              maxLength={2000}
              aria-label="Message interviewer"
              placeholder="Explain your approach or ask a question…"
              value={input}
              onChange={(e) => type(e.target.value)}
              disabled={disabled || limited || !!pending}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <button
              aria-label="Send message"
              className="btn primary"
              disabled={!input.trim() || disabled || limited || pending !== null}
              onClick={submit}
            >
              <Send />
            </button>
          </div>
          <div className="usage-row">
            <span>{limited ? 'Plan paused' : 'Using ChatGPT plan'}</span>
            <ManageUsage />
          </div>
        </>
      )}
    </section>
  )
}
