import { lazy, Suspense, useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, AudioLines, CalendarClock, Check, ChevronRight, CircleCheck, Clock3, Code2, FileChartColumn, History as Past, LoaderCircle, LogOut, Mic, RotateCcw, UserRound, X } from 'lucide-react'
import { api, auth, init, date, languages, message, type Config, type History, type Me, type Session, type Settings } from './api'
import { connect, getMic, type Connection } from './audio'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'

const Interview = lazy(() => import('./Interview'))
type Live = { session: Session, connection: Connection }
const loading = <div className="loading"><LoaderCircle className="spin" /> Getting ready…</div>

function Brand() {
  return <span className="brand"><span><AudioLines size={23} strokeWidth={2.6} /></span>Better Prep</span>
}
function Orb() {
  return <svg className="orb" viewBox="0 0 380 212" aria-hidden="true">
    <defs>
      <linearGradient id="line" x1="0" y1="0" x2=".8" y2="1">
        <stop stopColor="#d0d1ff" /><stop offset=".47" stopColor="#907aff" /><stop offset="1" stopColor="#63e8e1" />
      </linearGradient>
      <radialGradient id="center"><stop stopColor="#7c6bff" stopOpacity=".65" /><stop offset="1" stopColor="#7563ff" stopOpacity="0" /></radialGradient>
    </defs>
    <circle cx="190" cy="106" r="103" fill="url(#center)" />
    {Array.from({ length: 44 }, (_, i) => <ellipse key={i} cx="190" cy="106" rx={77 + Math.sin(i * .14) * 11} ry={52 + Math.cos(i * .11) * 7} transform={'rotate(' + i * 4 + ' 190 106)'} fill="none" stroke="url(#line)" strokeWidth=".85" opacity={.36 + i * .009} />)}
    {[10, 23, 37, 20, 43, 29, 14].map((v, i) => <rect key={i} x={161 + i * 9} y={106 - v / 2} width="5" height={v} rx="3" fill="white" />)}
    {[[68, 68], [316, 148], [95, 174], [298, 42]].map(([x, y]) => <path key={x} transform={'translate(' + x + ' ' + y + ')'} d="M-4 0Q0 0 0-6Q0 0 4 0Q0 0 0 6Q0 0-4 0" fill="#cdd1ff" />)}
  </svg>
}
function Home({ me, config, onStart, busy }: { me: Me, config: Config, onStart: (s: Settings) => void, busy: boolean }) {
  const [minutes, setMinutes] = useState(me.active?.minutes || 30)
  const [language, setLanguage] = useState<Settings['language']>(me.active?.language || 'python')
  const [mic, setMic] = useState('')
  const disabled = !!me.active || !me.eligible || busy
  const [checking, setChecking] = useState(false)
  const [level, setLevel] = useState(0)
  const cancel = useRef<AbortController | null>(null)
  useEffect(() => () => cancel.current?.abort(), [])
  async function check() {
    if (checking) { cancel.current?.abort(); return }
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
        const value = Math.min(1, Math.sqrt(samples.reduce((a, b) => a + b*b, 0) / samples.length) * 14)
        peak = Math.max(peak, value)
        setLevel(value)
        await new Promise(resolve => setTimeout(resolve, 75))
      }
      setMic(peak > .04 ? 'Sound detected · Check again' : 'No sound detected · Retry')
    } catch { setMic('Allow microphone access and retry') }
    finally {
      stream?.getTracks().forEach(track => track.stop())
      void context?.close()
      setChecking(false)
      if (control.signal.aborted) setMic('')
    }
  }
  return <main className="wrap">
    <div className="intro"><h1>{me.active ? 'Continue your interview' : 'Set up your interview'}</h1>
      <p>{me.active ? 'Your saved program is ready. The original timer is still running.' : 'Choose your session length and the language you’ll code in.'}</p></div>
    <div className="homegrid">
      <section className="panel setup">
        <h2><Clock3 />Interview length</h2>
        <div className="choices">{[30, 45].map(n => <button key={n} aria-pressed={minutes === n} disabled={disabled} onClick={() => setMinutes(n)}>
          <span className="radio" /><strong>{n} <span>min</span></strong>
          <small>{n === 30 ? 'Standard problem' : 'Advanced problem'}</small>
        </button>)}</div>
        <h2><Code2 />Programming language</h2>
        <div className="langs">{Object.entries(languages).map(([id, name]) =>
          <button disabled={disabled} key={id} aria-pressed={id === language} onClick={() => setLanguage(id as Settings['language'])}>
            {id === language && <Check size={16} />}{name}</button>)}</div>
        <div className="availability">
          {me.active ? <><RotateCcw />{me.active.problem.title}</> : me.eligible ? <><CircleCheck />1 of 1 weekly interviews available</> : <><CalendarClock />Next interview on {date(me.reset)}</>}
        </div>
        <button disabled={busy} className="textbtn miccheck" onClick={check}>
          <Mic />{mic || 'Check microphone'}
          {checking && <meter min={0} max={1} value={level} aria-label="Microphone level" />}
        </button>
        <button className="primary full" onClick={() => onStart({ minutes, language })} disabled={checking || busy || (!me.eligible && !me.active)}>
          {busy ? <><LoaderCircle className="spin" />Connecting…</> : <>{me.active ? 'Resume interview' : me.eligible ? 'Start interview' : 'Weekly interview used'}<ArrowRight /></>}
        </button>
      </section>
      <aside className="guide">
        <Orb />
        <h2>{config.voice ? 'Meet your AI interviewer' : 'Local practice mode'}</h2>
        <p>{config.voice ? 'Talk through your approach. Your interviewer can see code snapshots and respond as you work.' : 'Try the editor and run real code locally. Live AI voice and AI feedback are off in this preview.'}</p>
        <ul>
          <li><Mic />{config.voice ? 'Live, two-way conversation' : 'Optional spoken prompts'}</li>
          <li><Code2 />Sample tests and custom input</li>
          <li><FileChartColumn />{config.voice ? 'Scored feedback and saved code' : 'Practice report and saved code'}</li>
        </ul>
      </aside>
    </div>
    <footer>Weekly allowance resets Monday at 00:00 UTC. <span>Next reset · {date(me.reset)}</span></footer>
  </main>
}
function Results({ session: s, back }: { session: Session, back: () => void }) {
  const r = s.report
  return <main className="wrap report">
    <button className="textbtn" onClick={back}>← Interview history</button>
    <h1>{s.problem.title}</h1><p>{languages[s.language]} · {s.minutes} minutes · {date(s.started_at)}</p>
    {!r ? <div className="panel loading"><LoaderCircle className="spin" />Checking your final program. You can return from History.</div> : <>
      <div className="panel summary">
        <h2>Final checks</h2>
        <strong>{r.checks.filter(c => c === 'passed').length} of {r.checks.length} passed</strong>
        <p>{r.checks.map((c, i) => 'Case ' + (i + 1) + ' · ' + c.replaceAll('_', ' ')).join('    /    ')}</p>
        <p>Revision {s.revision} · {r.ran_final ? 'Run during the interview' : 'Saved after the last run or never run'} · {r.runs.length} {r.runs.length === 1 ? 'run' : 'runs'}</p>
        {r.runs.length > 0 && <details><summary>Run history</summary>
          {r.runs.map((run, i) => <p key={i}>v{run.revision} · {run.kind === 'custom' ? 'Custom input' : 'Sample ' + (Number(run.kind.split('-')[1]) + 1)} · {run.status.replaceAll('_', ' ')}</p>)}
        </details>}
      </div>
      <h2>{r.ai ? 'Interview feedback' : 'Practice feedback'}</h2>
      {!r.ai && <p>AI evaluation is unavailable. Only observed run activity can receive a practice score.</p>}
      {r.ratings.map(item => <div className="rating" key={item.category}><h3>{item.category}<span>{item.score ? item.score + ' / 10' : 'Not assessed'}</span></h3><p>{item.feedback}</p></div>)}
    </>}
    <h2>Final program</h2><pre className="program">{s.source}</pre>
  </main>
}

function App() {
  const [config, setConfig] = useState<Config>()
  const [name, setName] = useState('')
  const [page, setPage] = useState('practice')
  const [me, setMe] = useState<Me>()
  const [history, setHistory] = useState<History>([])
  const [live, setLive] = useState<Live>()
  const [report, setReport] = useState<Session>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const current = useRef<Connection | null>(null)
  const fail = (e: unknown) => setError(message(e))
  function close() { current.current?.close(); current.current = null; setLive(undefined) }
  function go(next: string) {
    setError(''); setPage(next); setReport(undefined)
    if (next === 'practice') api<Me>('/me').then(setMe).catch(fail)
    if (next === 'history') api<History>('/interviews').then(setHistory).catch(fail)
  }
  useEffect(() => {
    init().then(async c => {
      setConfig(c)
      if (auth) {
        const session = (await auth.auth.getSession()).data.session
        if (!session) return
        setName(session.user.email || 'Account')
      } else setName('Local preview')
      go('practice')
    }).catch(fail)
    return () => current.current?.close()
  }, [])
  useEffect(() => {
    if (report?.state !== 'scoring') return
    const interval = setInterval(() => api<Session>('/interviews/' + report.id + '/report').then(s => {
      setReport(prev => prev?.id === s.id ? s : prev)
    }).catch(fail), 1600)
    return () => clearInterval(interval)
  }, [report?.state, report?.id])

  async function launch(settings: Settings) {
    setBusy(true); setError(''); setOffline(false)
    let mic: MediaStream | null = null
    let connection: Connection | undefined
    try {
      if (config?.voice) mic = await getMic()
      const { id } = await api<{ id: string }>('/interviews', settings)
      const path = '/interviews/' + id
      connection = await connect(path, mic, () => setOffline(true))
      const session = await api<Session>(path + '/start', { ...settings, controller: connection.controller })
      current.current = connection
      setLive({ session, connection })
    } catch (e) {
      connection?.close()
      mic?.getTracks().forEach(t => t.stop())
      fail(e); api<Me>('/me').then(setMe).catch(fail)
    } finally { setBusy(false) }
  }
  function results(s: Session) { close(); setReport(s); setPage('history'); setError('') }
  if (config && live) return <Suspense fallback={loading}>
    <Interview {...live} voice={config.voice} offline={offline} done={results} leave={() => { close(); go('practice') }} />
  </Suspense>
  return <>
    <header><div className="bar">
      <Brand />
      {name && <><nav>{['practice', 'history'].map((key, i) => <button key={key} disabled={busy} className={page === key ? 'selected' : ''} onClick={() => go(key)}>
        {i ? <Past /> : <Code2 />}{i ? 'History' : 'Practice'}</button>)}</nav>
        <div className="account"><UserRound size={17} /><span>{name}</span>{auth && <button aria-label="Sign out" onClick={() => auth?.auth.signOut().then(() => location.reload())}><LogOut size={16} /></button>}</div></>}
    </div></header>
    {error && <div className="alert" role="alert">{error}<button aria-label="Dismiss" onClick={() => setError('')}><X /></button></div>}
    {config?.supabase && !name ? <main className="login panel"><Orb /><h1>Practice a coding interview</h1><p>One live AI interview every week, with feedback on your final program.</p>
      <button className="primary" onClick={() => auth?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } }).then(({ error }) => { if (error) fail(error) })}>Continue with Google <ArrowRight /></button></main> :
      report ? <Results session={report} back={() => go('history')} /> :
        page === 'history' ? <main className="wrap"><h1>Interview history</h1><p>Your final programs and feedback.</p>
          {!history.length && <section className="panel empty"><Past /><h2>No interviews yet</h2><button className="textbtn" onClick={() => go('practice')}>Set up an interview <ArrowRight /></button></section>}
          {history.map(s => <button className="panel record" key={s.id} onClick={() => api<Session>('/interviews/' + s.id + '/report').then(results).catch(fail)}>
            <div><h3>{s.title}</h3><small>{date(s.started_at)} · {languages[s.language]} · {s.minutes} min</small></div>
            <span>{s.state === 'complete' ? 'View report' : 'Scoring'}</span><ChevronRight /></button>)}</main> :
          me && config ? <Home {...{ me, config, busy }} key={me.active?.id || 'home'} onStart={launch} /> : !error && loading}
  </>
}
createRoot(document.getElementById('root')!).render(<App />)
