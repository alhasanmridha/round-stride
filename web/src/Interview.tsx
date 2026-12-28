import { useEffect, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { python } from '@codemirror/lang-python'
import { kotlin } from '@codemirror/legacy-modes/mode/clike'
import { StreamLanguage } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import { AudioLines, Check, Clock3, Code2, LoaderCircle, Mic, MicOff, Play, Square, Volume2, VolumeX, X } from 'lucide-react'
import { api, languages, message, type Session, type Run, wait } from './api'
import type { Connection } from './audio'
import { countdown, remaining } from './time'

const extensions = { python: [python()], cpp: [cpp()], java: [java()], kotlin: [StreamLanguage.define(kotlin)] }
const files = { python: 'main.py', cpp: 'main.cpp', java: 'Main.java', kotlin: 'Main.kt' }
type Props = { session: Session, connection: Connection, voice: boolean, offline: boolean, done: (s: Session) => void, leave: () => void }

export default function Interview({ session, connection, voice, offline, done, leave }: Props) {
  const path = '/interviews/' + session.id
  const p = session.problem
  const [state, setState] = useState(session)
  const [code, setCode] = useState(session.source)
  const source = useRef(code)
  const saved = useRef(session)
  const queue = useRef(Promise.resolve())
  const [saveStatus, setSave] = useState('Saved')
  const [error, setError] = useState('')
  const [replaced, setReplaced] = useState(false)
  const [controlLost, setControlLost] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [muted, setMuted] = useState(false)
  const [speak, setSpeak] = useState(false)
  const [sample, setSample] = useState(0)
  const [custom, setCustom] = useState('')
  const [run, setRun] = useState<Run>()
  const [running, setRunning] = useState(false)
  const [revision, setRevision] = useState(session.revision)
  const [stamp] = useState(Date.now)
  const left = () => remaining(session.deadline, session.server_time, Date.now() - stamp)
  const [seconds, setSeconds] = useState(left)
  const discussion = state.state === 'discussion'
  const ended = seconds === 0
  const [warned, setWarned] = useState(false)
  const prompt = discussion ? state.followup! : 'Talk me through the problem. What would you clarify before you start coding?'
  const sandbox = sample === -1
  const example = p.samples[sample]
  const fail = (e: unknown) => setError(message(e))

  function say(text: string) {
    if (!('speechSynthesis' in window)) return
    speechSynthesis.cancel()
    speechSynthesis.speak(new SpeechSynthesisUtterance(text))
  }
  useEffect(() => {
    const tick = setInterval(() => setSeconds(left()), 300)
    function unload(e: BeforeUnloadEvent) {
      if (source.current !== saved.current.source) { e.preventDefault(); e.returnValue = true }
    }
    window.addEventListener('beforeunload', unload)
    return () => {
      clearInterval(tick)
      window.removeEventListener('beforeunload', unload)
      if (!voice) window.speechSynthesis?.cancel()
    }
  }, [])
  useEffect(() => {
    if (seconds <= 300 && !warned && !ended) {
      setWarned(true)
      if (speak) say('You have five minutes left. Let’s check your program and wrap up.')
    }
  }, [seconds])
  useEffect(() => {
    if (!ended) return
    setConfirm(false)
    connection.close()
    const poll = setInterval(() => api<Session>(path).then(s => {
      if (['scoring', 'complete'].includes(s.state)) done(s)
    }).catch(fail), 1000)
    return () => clearInterval(poll)
  }, [ended])

  useEffect(() => {
    if (ended || replaced) return
    let disposed = false
    const check = setInterval(async () => {
      try {
        const status = await api<{ active: boolean, state: string, connected: boolean }>(path + '/presence', { controller: connection.controller })
        if (disposed) return
        if (status.state === 'complete' || status.state === 'scoring') {
          done(await api<Session>(path))
        } else if (!status.active) {
          connection.close()
          setReplaced(true)
          setConfirm(false)
        } else if (voice && !status.connected) setControlLost(true)
      } catch { /* Transient outages are retried on the next tick. */ }
    }, 5000)
    return () => { disposed = true; clearInterval(check) }
  }, [ended, replaced])
  function flush() {
    const task = queue.current.then(async () => {
      if (replaced || source.current === saved.current.source || left() === 0) return
      setSave('Saving…')
      const next = await api<Session>(path + '/draft', { revision: saved.current.revision, source: source.current, controller: connection.controller }, 'PUT')
      saved.current = next
      setRevision(next.revision)
      setSave(source.current === next.source ? 'Saved' : 'Unsaved')
    })
    queue.current = task.catch(() => setSave('Unsaved'))
    return task
  }
  useEffect(() => {
    if (code === saved.current.source || discussion || ended) return
    const save = setTimeout(() => flush().catch(fail), 550)
    return () => clearTimeout(save)
  }, [code, discussion, ended])
  useEffect(() => {
    const save = setInterval(() => {
      if (!discussion && !ended && !replaced && source.current !== saved.current.source) flush().catch(fail)
    }, 3500)
    return () => clearInterval(save)
  }, [discussion, ended, replaced])
  async function test() {
    setRunning(true); setRun(undefined); setError('')
    try {
      await flush()
      const input = sandbox ? { input: custom } : { sample_id: sample }
      const { id } = await api<{ id: string }>(path + '/runs', { revision: saved.current.revision, controller: connection.controller, request_id: crypto.randomUUID(), ...input })
      for (let i = 0; i < 220; i++) {
        await wait(600)
        const r = await api<Run>(path + '/runs/' + id)
        if (r.status !== 'pending') { setRun(r); return }
      }
      throw Error('Run timed out. Please retry.')
    } catch (e) { fail(e) } finally { setRunning(false) }
  }
  async function finish(action: 'finish' | 'discuss') {
    setBusy(true); setError('')
    try {
      await queue.current
      const next = await api<Session>(path + '/' + action, { controller: connection.controller, revision: saved.current.revision, source: source.current })
      saved.current = next
      if (next.state === 'discussion') {
        setState(next); setRevision(next.revision); setSave('Frozen')
        if (speak && next.followup) say(next.followup)
      } else done(next)
    } catch (e) { fail(e) } finally { setBusy(false); setConfirm(false) }
  }
  async function resume() {
    try { await flush(); leave() } catch (e) { fail(e) }
  }

  return <div className="workspace">
    <div className="toolbar">
      <button className="brand" onClick={resume} title="Save and return to setup"><span><AudioLines /></span>Better Prep</button>
      <div className={'timer ' + (seconds <= 300 ? 'urgent' : '')}><Clock3 />{countdown(seconds)}</div>
      <div className="actions">
        {voice ? <button className="mic" aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => { connection.mute(!muted); setMuted(!muted) }}>{muted ? <MicOff /> : <Mic />}{muted ? 'Muted' : 'Mic on'}</button> :
          <button className="mic" onClick={() => { if (!speak) say(prompt); else window.speechSynthesis?.cancel(); setSpeak(!speak) }}>{speak ? <Volume2 /> : <VolumeX />}Prompts {speak ? 'on' : 'off'}</button>}
        <button className="finish" disabled={busy || ended || replaced} onClick={() => setConfirm(true)}><Square size={13} />Finish</button>
      </div>
    </div>
    {replaced && <div className="notice">Another tab is in control. Copy any unsaved edits before leaving. <button onClick={leave}>Return to setup</button></div>}
    {!replaced && (offline || controlLost) && <div className="notice">Voice disconnected. The timer is still running. <button onClick={resume}>Save and return to resume</button></div>}
    {error && <div className="alert" role="alert">{error}<button onClick={leave}>Back to setup</button><button aria-label="Dismiss" onClick={() => setError('')}><X /></button></div>}
    {warned && !ended && <div className="notice">Less than five minutes left. Test your program and explain your approach.</div>}
    {ended && <div className="notice">Time’s up. Finalizing your last saved draft…</div>}
    <div className="panes">
      <article className="problem">
        <div className="coach"><b><AudioLines />{voice ? 'AI interviewer' : 'Practice prompt'}</b>
          <p>{voice && !discussion ? 'Think aloud as you work. Ask for clarification at any point.' : prompt}</p></div>
        <h1>{p.title}</h1><p>{p.statement}</p>
        <h3>Input</h3><p>{p.input}</p><h3>Output</h3><p>{p.output}</p>
        <h3>Constraints</h3><p>{p.constraints}</p>
        {p.samples.map((item, i) => <section key={i}><h3>Sample {i + 1}</h3>
          <div className="sample"><div><small>Input</small><pre>{item.input}</pre></div><div><small>Expected</small><pre>{item.expected}</pre></div></div>
        </section>)}
      </article>
      <section className="coding">
        <div className="editorbar"><Code2 />{files[session.language]}<span>{languages[session.language]}</span>
          <small>{saveStatus === 'Saved' && <Check size={14} />}{discussion ? 'Frozen' : saveStatus} · v{revision}</small></div>
        <div className="editor"><CodeMirror aria-label="Program editor" value={code} height="100%" theme={oneDark}
          extensions={extensions[session.language]} readOnly={discussion || ended || busy || replaced}
          onChange={v => { source.current = v; setCode(v); setSave(v === saved.current.source ? 'Saved' : 'Unsaved') }} /></div>
        <div className="console">
          <div className="tabs">
            {[...p.samples.map((_, i) => i), -1].map(i => <button key={i} disabled={running} className={sample === i ? 'selected' : ''} onClick={() => { setSample(i); setRun(undefined) }}>{i < 0 ? 'Custom input' : 'Sample ' + (i + 1)}</button>)}
            <button className="run" disabled={running || discussion || ended || busy || replaced} onClick={test}>{running ? <LoaderCircle className="spin" /> : <Play />}{running ? 'Running' : 'Run'}</button>
          </div>
          <div className="output">
            <div><small>Standard input</small>{sandbox ? <textarea aria-label="Custom standard input" value={custom} onChange={e => { setCustom(e.target.value); setRun(undefined) }} disabled={running} /> : <pre>{example.input}</pre>}</div>
            {!sandbox && <div><small>Expected</small><pre>{example.expected}</pre></div>}
            <div><small>Output</small>{run ? <><b className={['completed', 'passed'].includes(run.status) ? 'good' : 'bad'}>{run.status.replaceAll('_', ' ')} · v{run.revision}</b>
              <pre>{run.result?.stdout}{run.result?.stderr}</pre></> : <p>{running ? 'Running your program…' : 'Run to see output'}</p>}</div>
          </div>
        </div>
      </section>
    </div>
    {confirm && <div className="overlay"><section className="panel dialog" role="dialog" aria-modal="true" aria-label="Finish interview">
      <h2>{discussion ? 'Finish discussion?' : 'Ready to finish?'}</h2>
      <p>{discussion ? 'Your original program is frozen. Finish to see your feedback.' : 'Your latest program will be saved for grading. This uses your weekly interview.'}</p>
      {!discussion && seconds > 90 && <button className="primary" disabled={busy} onClick={() => finish('discuss')}>Discuss a follow-up</button>}
      <button className="outline" disabled={busy} onClick={() => finish('finish')}>Finish and get report</button>
      <button className="textbtn" disabled={busy} onClick={() => setConfirm(false)}>Keep going</button>
    </section></div>}
  </div>
}
