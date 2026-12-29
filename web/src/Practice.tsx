import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  CodeXml,
  History as Past,
  LoaderCircle,
  Mic,
  RotateCcw,
  Square,
} from 'lucide-react'
import {
  api,
  date,
  languages,
  message,
  type Me,
  type History,
  type Config,
  type Settings,
  type Session,
} from './api'
import { ModePicker, useMode } from './ModePicker'
import { getMic } from './audio'
import { countdown, remaining } from './time'
import { practiceView } from './view'
import { Alert, Loading } from './ui'

type Props = {
  page: 'practice' | 'history'
  config: Config
  busy: boolean
  launch: (settings: Settings) => Promise<boolean>
  open: (id: string) => void
  navigate: (page: 'practice' | 'history') => void
}

function MicCheck({
  checking,
  setChecking,
  busy,
}: {
  checking: boolean
  busy: boolean
  setChecking: (value: boolean) => void
}) {
  const [mic, setMic] = useState('')
  const [level, setLevel] = useState(0)
  const cancel = useRef<AbortController | null>(null)
  useEffect(() => () => cancel.current?.abort(), [])
  async function check() {
    if (checking) {
      cancel.current?.abort()
      return
    }
    const control = new AbortController()
    cancel.current = control
    setChecking(true)
    setMic('Allow microphone access')
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    try {
      stream = await getMic()
      if (control.signal.aborted) return
      context = new AudioContext()
      const analyser = context.createAnalyser()
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      setMic('Speak now · Stop check')
      let peak = 0
      for (let n = 0; n < 60 && !control.signal.aborted; n++) {
        analyser.getFloatTimeDomainData(samples)
        const value = Math.min(1, Math.sqrt(samples.reduce((a, b) => a + b * b, 0) / samples.length) * 14)
        peak = Math.max(peak, value)
        setLevel(value)
        await new Promise((resolve) => setTimeout(resolve, 75))
      }
      setMic(peak > 0.04 ? 'Sound detected · Check again' : 'No sound detected · Retry')
    } catch {
      setMic('Allow microphone access and retry')
    } finally {
      stream?.getTracks().forEach((track) => track.stop())
      void context?.close()
      setChecking(false)
      if (control.signal.aborted) setMic('')
    }
  }
  return (
    <button type="button" className="text-btn mic-check" disabled={busy} onClick={check}>
      {checking ? <Square size={14} /> : <Mic />}
      <span aria-live="polite">{mic || 'Check microphone'}</span>
      {checking && <meter min={0} max={1} value={level} aria-label="Microphone level" />}
    </button>
  )
}

function Remaining({ session, refresh }: { session: Session; refresh: () => void }) {
  const [stamp] = useState(Date.now)
  const seconds = () => remaining(session.deadline, session.server_time, Date.now() - stamp)
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    const timer = setInterval(() => {
      const value = seconds()
      setLeft(value)
      if (!value) refresh()
    }, 1000)
    return () => clearInterval(timer)
  }, [session])
  return (
    <span className="remaining">
      <Clock3 />
      {left ? countdown(left) + ' remaining' : 'Finalizing…'}
    </span>
  )
}

function Setup({
  me,
  config,
  busy,
  launch,
  refresh,
  rows,
  open,
}: Pick<Props, 'config' | 'busy' | 'launch' | 'open'> & { me: Me; rows: History; refresh: () => void }) {
  const [minutes, setMinutes] = useState(30)
  const [language, setLanguage] = useState<Settings['language']>('python')
  const [checking, setChecking] = useState(false)
  const { active } = me
  const picker = useMode(config, active)
  const { featured, status } = practiceView(me, rows)
  const ready = status === 'ready'
  const scoring = status === 'scoring'
  const start = async () => {
    const started = await launch(
      active
        ? { minutes: active.minutes, language: active.language, mode: active.mode, account: active.account }
        : {
            minutes,
            language,
            mode: picker.mode,
            account: picker.mode === 'chatgpt' ? picker.account?.id : undefined,
          }
    )
    if (!started) refresh()
  }
  return (
    <>
      <div className="page-title">
        <h1>
          {ready
            ? config.local
              ? 'Practice interview'
              : 'Weekly interview'
            : active
              ? 'Continue your interview'
              : scoring
                ? 'Scoring your interview'
                : featured
                  ? 'Your report is ready'
                  : 'Weekly interview'}
        </h1>
        {ready && (
          <span className="available">
            <CircleCheck />
            {config.local ? 'Local practice' : 'Available this week'}
          </span>
        )}
      </div>
      <p className="subtitle">
        {active
          ? 'The original timer is still running. Resume with your saved program.'
          : !ready && me.reset
            ? 'Your next interview is available ' + date(me.reset) + '.'
            : config.local
              ? 'Choose how you want to practice. Start another round whenever you like.'
              : 'Talk through one coding problem with a live AI interviewer.'}
      </p>
      {(ready || active || featured) && (
        <div className="setup surface">
          {config.local &&
            (ready || active?.mode === 'chatgpt' || (active?.mode === 'voice' && !config.voice)) && (
              <ModePicker picker={picker} voice={config.voice} busy={busy || checking} resume={!!active} />
            )}
          {ready ? (
            <>
              <fieldset disabled={busy}>
                <legend>
                  <Clock3 />
                  Duration
                </legend>
                <div className="durations">
                  {[30, 45].map((n) => (
                    <button key={n} aria-pressed={minutes === n} onClick={() => setMinutes(n)}>
                      <strong>{n} min</strong>
                      <span>{n === 30 ? 'Standard' : 'Advanced'}</span>
                      <i />
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset disabled={busy}>
                <legend>
                  <CodeXml />
                  Language
                </legend>
                <div className="languages">
                  {(Object.keys(languages) as Settings['language'][]).map((id) => (
                    <button key={id} aria-pressed={language === id} onClick={() => setLanguage(id)}>
                      {language === id && <Check />}
                      {languages[id]}
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          ) : (
            <div className="session-summary">
              <div>
                <h2>{active?.problem.title ?? featured?.title}</h2>
                <p>
                  {languages[(active || featured)!.language]} · {(active || featured)!.minutes} min ·{' '}
                  {date((active || featured)!.started_at)}
                </p>
              </div>
              {active ? (
                <Remaining key={active.server_time} session={active} refresh={refresh} />
              ) : scoring ? (
                <LoaderCircle className="spin" />
              ) : (
                <CircleCheck className="good" />
              )}
            </div>
          )}
          <div className="setup-actions">
            {featured ? (
              <>
                <span className="muted">
                  {scoring ? 'Checking your final program…' : 'Interview complete'}
                </span>
                <button className="btn primary" disabled={busy} onClick={() => open(featured.id)}>
                  {scoring ? 'View status' : 'View report'}
                  <ArrowRight />
                </button>
              </>
            ) : (
              <>
                {picker.mode === 'voice' ? (
                  <MicCheck busy={busy} checking={checking} setChecking={setChecking} />
                ) : (
                  <span className="muted">
                    {picker.mode === 'chatgpt'
                      ? 'Text interview · No microphone needed'
                      : 'Independent practice'}
                  </span>
                )}
                <button className="btn primary" onClick={start} disabled={checking || busy || picker.blocked}>
                  {busy ? (
                    <>
                      <LoaderCircle className="spin" />
                      Connecting…
                    </>
                  ) : active ? (
                    <>
                      Resume interview
                      <RotateCcw />
                    </>
                  ) : (
                    <>
                      Start interview
                      <ArrowRight />
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {ready && me.reset && (
        <div className="fine-print">
          <CalendarClock />
          Your weekly attempt starts when the problem appears. Next reset · {date(me.reset)}
        </div>
      )}
    </>
  )
}

function InterviewRows({ rows, open, busy }: { rows: History; open: Props['open']; busy: boolean }) {
  return (
    <div className="surface records">
      {rows.map((row) => (
        <button className="record" key={row.id} disabled={busy} onClick={() => open(row.id)}>
          {row.state === 'complete' ? <CircleCheck className="good" /> : <LoaderCircle className="spin" />}
          <strong>{row.title}</strong>
          <span>{languages[row.language]}</span>
          <span>{row.minutes} min</span>
          <time dateTime={row.started_at}>{date(row.started_at)}</time>
          <span className="record-link">
            {row.state === 'scoring' ? 'Scoring' : row.retryable ? 'Retry scoring' : 'View report'}
            <ChevronRight />
          </span>
        </button>
      ))}
    </div>
  )
}

export function Dashboard(props: Props) {
  const { page, open, busy, navigate } = props
  const practice = page === 'practice'
  const [me, setMe] = useState<Me>()
  const [history, setHistory] = useState<History>()
  const [meError, setMeError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion((v) => v + 1)
  useEffect(() => {
    let alive = true
    setMeError('')
    setHistoryError('')
    if (practice)
      api<Me>('/me')
        .then((data) => {
          if (alive) setMe(data)
        })
        .catch((e) => {
          if (alive) setMeError(message(e))
        })
    api<History>('/interviews')
      .then((data) => {
        if (alive) setHistory(data)
      })
      .catch((e) => {
        if (alive) setHistoryError(message(e))
      })
    return () => {
      alive = false
    }
  }, [version, practice])
  useEffect(() => {
    if (!history?.some((row) => row.state === 'scoring') || historyError) return
    const poll = setTimeout(refresh, 4000)
    return () => clearTimeout(poll)
  }, [history, historyError])
  useEffect(() => {
    if (!me?.reset || me.active || me.eligible) return
    const reset = setTimeout(refresh, Math.max(60000, Date.parse(me.reset) - Date.now() + 1000))
    return () => clearTimeout(reset)
  }, [me])
  const rows = me && history ? practiceView(me, history).recent : []
  const list = practice ? rows : history
  return (
    <main className="wrap">
      {practice ? (
        meError ? (
          <Alert retry={refresh}>{meError}</Alert>
        ) : me ? (
          <Setup {...props} me={me} rows={history ?? []} refresh={refresh} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          <h1>Interview history</h1>
          <p className="subtitle">Review your feedback, test runs, and final programs.</p>
        </>
      )}
      {historyError ? (
        <Alert retry={refresh}>Couldn’t load interviews. {historyError}</Alert>
      ) : !history ? (
        (!practice || me) && <Loading>Loading interviews…</Loading>
      ) : list?.length ? (
        <section className="history-list">
          {practice && (
            <div className="list-head">
              <h2>Recent interviews</h2>
              <button className="text-btn" disabled={busy} onClick={() => navigate('history')}>
                View all <ArrowRight />
              </button>
            </div>
          )}
          <InterviewRows rows={list} open={open} busy={busy} />
        </section>
      ) : (
        !practice && (
          <section className="surface empty">
            <Past />
            <h2>No interviews yet</h2>
            <p>Complete a practice interview to see your feedback here.</p>
            <button className="btn primary" onClick={() => navigate('practice')}>
              Set up an interview <ArrowRight />
            </button>
          </section>
        )
      )}
    </main>
  )
}
