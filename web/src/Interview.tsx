import { useEffect, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { python } from '@codemirror/lang-python'
import { kotlin } from '@codemirror/legacy-modes/mode/clike'
import { StreamLanguage } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  Clock3,
  CloudCheck,
  CodeXml,
  FileText,
  LoaderCircle,
  Lock,
  Mic,
  MicOff,
  Play,
  Terminal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { api, languages, message, type Session, type Run, wait } from './api'
import type { Connection } from './audio'
import { Alert, Brand, ThemeButton, useTheme } from './ui'
import { Chat } from './Chat'
import { usePanels } from './usePanels'
import { verdict } from './view'
import { countdown, remaining } from './time'

const extensions = {
  python: [python()],
  cpp: [cpp()],
  java: [java()],
  kotlin: [StreamLanguage.define(kotlin)],
}
const files = { python: 'main.py', cpp: 'main.cpp', java: 'Main.java', kotlin: 'Main.kt' }
type Props = {
  session: Session
  connection: Connection
  voice: boolean
  offline: boolean
  done: (s: Session) => void
  leave: () => void
}

export default function Interview({ session, connection, voice, offline, done, leave }: Props) {
  const { light } = useTheme()
  const { style, collapsed, collapse, reading, read, divider } = usePanels()
  const dialog = useRef<HTMLDialogElement>(null)
  const [showDialog, setShowDialog] = useState(false)
  useEffect(() => {
    if (showDialog) dialog.current?.showModal()
    else dialog.current?.close()
  }, [showDialog])
  const path = '/interviews/' + session.id
  const chat = session.mode === 'chatgpt'
  const [unread, markUnread] = useState(false)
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
  const prompt = discussion
    ? state.followup!
    : 'Talk me through the problem. What would you clarify before you start coding?'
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
      if (source.current !== saved.current.source) {
        e.preventDefault()
        e.returnValue = true
      }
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
    setShowDialog(false)
    connection.close()
    const poll = setInterval(
      () =>
        api<Session>(path)
          .then((s) => {
            if (['scoring', 'complete'].includes(s.state)) done(s)
          })
          .catch(fail),
      1000
    )
    return () => clearInterval(poll)
  }, [ended])

  useEffect(() => {
    if (ended || replaced) return
    let disposed = false
    const check = setInterval(async () => {
      try {
        const status = await api<{ active: boolean; state: string; connected: boolean }>(path + '/presence', {
          controller: connection.controller,
        })
        if (disposed) return
        if (status.state === 'complete' || status.state === 'scoring') {
          done(await api<Session>(path))
        } else if (!status.active) {
          connection.close()
          setReplaced(true)
          setShowDialog(false)
        } else if (voice && !status.connected) setControlLost(true)
      } catch {
        /* Transient outages are retried on the next tick. */
      }
    }, 5000)
    return () => {
      disposed = true
      clearInterval(check)
    }
  }, [ended, replaced])
  function flush() {
    const task = queue.current.then(async () => {
      if (replaced || discussion || source.current === saved.current.source || left() === 0) return
      setSave('Saving…')
      const next = await api<Session>(
        path + '/draft',
        { revision: saved.current.revision, source: source.current, controller: connection.controller },
        'PUT'
      )
      saved.current = next
      setRevision(next.revision)
      setSave(source.current === next.source ? 'Saved' : 'Unsaved')
    })
    queue.current = task.catch(() => setSave('Unsaved'))
    return task
  }
  useEffect(() => {
    if (code === saved.current.source || discussion || ended || replaced || busy) return
    const save = setTimeout(() => flush().catch(fail), 550)
    return () => clearTimeout(save)
  }, [code, discussion, ended, replaced, busy])
  useEffect(() => {
    const save = setInterval(() => {
      if (!discussion && !ended && !replaced && !busy && source.current !== saved.current.source)
        flush().catch(fail)
    }, 3500)
    return () => clearInterval(save)
  }, [discussion, ended, replaced, busy])
  async function test() {
    collapse(false)
    setRunning(true)
    setRun(undefined)
    setError('')
    try {
      await flush()
      const input = sandbox ? { input: custom } : { sample_id: sample }
      const { id } = await api<{ id: string }>(path + '/runs', {
        revision: saved.current.revision,
        controller: connection.controller,
        request_id: crypto.randomUUID(),
        ...input,
      })
      for (let i = 0; i < 220; i++) {
        await wait(600)
        const r = await api<Run>(path + '/runs/' + id)
        if (r.status !== 'pending') {
          setRun(r)
          return
        }
      }
      throw Error('Run timed out. Please retry.')
    } catch (e) {
      fail(e)
    } finally {
      setRunning(false)
    }
  }
  async function finish(action: 'finish' | 'discuss') {
    setBusy(true)
    setError('')
    try {
      await queue.current
      const next = await api<Session>(path + '/' + action, {
        controller: connection.controller,
        revision: saved.current.revision,
        source: source.current,
      })
      saved.current = next
      if (next.state === 'discussion') {
        setState(next)
        if (chat) read(true)
        setRevision(next.revision)
        setSave('Frozen')
        if (speak && next.followup) say(next.followup)
      } else done(next)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
      setShowDialog(false)
    }
  }
  async function resume() {
    setBusy(true)
    try {
      await flush()
      leave()
    } catch (e) {
      fail(e)
      setBusy(false)
    }
  }

  const locked = busy || ended || replaced
  const viewName = reading ? 'reading' : 'writing'
  return (
    <div className="workspace">
      <header className="workbar">
        <button
          aria-label="Save and return to Practice"
          title="Save and return to Practice"
          disabled={busy || ended}
          onClick={replaced ? leave : resume}
        >
          <Brand />
        </button>
        <div className={'timer ' + (seconds <= 300 ? 'urgent' : '')}>
          <Clock3 />
          {countdown(seconds)}
        </div>
        <div className="work-actions">
          <ThemeButton />
          {voice ? (
            <button
              className="btn secondary mic"
              disabled={locked}
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => {
                connection.mute(!muted)
                setMuted(!muted)
              }}
            >
              {muted ? <MicOff /> : <Mic className="good" />}
              <span>{muted ? 'Muted' : 'Mic on'}</span>
            </button>
          ) : (
            !chat && (
              <button
                className="btn secondary mic"
                disabled={locked}
                aria-label="Spoken prompts"
                aria-pressed={speak}
                onClick={() => {
                  if (!speak) say(prompt)
                  else window.speechSynthesis?.cancel()
                  setSpeak(!speak)
                }}
              >
                {speak ? <Volume2 className="good" /> : <VolumeX />}
                <span>Prompts {speak ? 'on' : 'off'}</span>
              </button>
            )
          )}
          <button className="btn inverse" disabled={locked} onClick={() => setShowDialog(true)}>
            Finish
          </button>
        </div>
      </header>
      {replaced && (
        <div className="notice" role="alert">
          Another tab is in control. Copy any unsaved edits before leaving.{' '}
          <button onClick={leave}>Return to Practice</button>
        </div>
      )}
      {!replaced && !ended && (offline || controlLost) && (
        <div className="notice" role="alert">
          Voice disconnected. The timer is still running.{' '}
          <button onClick={resume}>Save and return to resume</button>
        </div>
      )}
      {error && !showDialog && (
        <Alert dismiss={() => setError('')}>
          {error}
          <button onClick={leave}>Back to Practice</button>
        </Alert>
      )}
      {warned && !ended && (
        <div className="notice" role="status">
          Less than five minutes left. Test your program and explain your approach.
        </div>
      )}
      {ended && <div className="notice">Time’s up. Finalizing your last saved draft…</div>}
      <div className="mobile-switch" role="group" aria-label="Workspace view">
        <button
          aria-pressed={reading}
          onClick={() => {
            read(true)
            markUnread(false)
          }}
        >
          {chat ? (unread ? 'New reply · Chat' : 'Problem & chat') : 'Problem'}
        </button>
        <button aria-pressed={!reading} onClick={() => read(false)}>
          Code &amp; tests
        </button>
      </div>
      <div className={'panes ' + viewName} style={style}>
        <section className="work-panel statement">
          <div className="panel-head">
            <FileText />
            Problem<small>{session.minutes} min</small>
          </div>
          <article className="problem-copy">
            <h1>{p.title}</h1>
            <p>{p.statement}</p>
            {!chat && (
              <aside className="coach">
                <b>
                  <AudioLines />
                  {discussion ? 'Follow-up discussion' : voice ? 'AI interviewer' : 'Practice prompt'}
                </b>
                <p>
                  {voice && !discussion
                    ? 'Think aloud as you work. Ask for clarification at any point.'
                    : prompt}
                </p>
              </aside>
            )}
            <h3>Input</h3>
            <p>{p.input}</p>
            <h3>Output</h3>
            <p>{p.output}</p>
            <h3>Constraints</h3>
            <p>{p.constraints}</p>
            {p.samples.map((item, i) => (
              <section key={i}>
                <h3>Sample {i + 1}</h3>
                <div className="sample">
                  <div>
                    <small>Input</small>
                    <pre>{item.input}</pre>
                  </div>
                  <div>
                    <small>Expected</small>
                    <pre>{item.expected}</pre>
                  </div>
                </div>
              </section>
            ))}
          </article>
          {chat && (
            <Chat
              session={state}
              controller={connection.controller}
              save={async () => {
                await flush()
                return saved.current.revision
              }}
              code={code}
              custom={custom}
              disabled={locked}
              paused={running || showDialog || saveStatus !== 'Saved'}
              onReply={() => {
                if (!reading) markUnread(true)
              }}
            />
          )}
        </section>
        <div {...divider('problem')} />
        <section className={'coding' + (collapsed ? ' collapsed' : '')} aria-label="Code and tests">
          <div className="work-panel editor-pane">
            <div className="panel-head file">
              <CodeXml />
              {files[session.language]}
              <small aria-live="polite">
                {discussion ? <Lock /> : saveStatus === 'Saved' && <CloudCheck />}
                {discussion ? 'Frozen' : saveStatus} · v{revision}
              </small>
            </div>
            <div className="editor">
              <CodeMirror
                aria-label="Program editor"
                value={code}
                height="100%"
                theme={light ? 'light' : oneDark}
                extensions={extensions[session.language]}
                readOnly={discussion || locked}
                placeholder="Write your program here…"
                onChange={(v) => {
                  source.current = v
                  setCode(v)
                  setSave(v === saved.current.source ? 'Saved' : 'Unsaved')
                }}
              />
            </div>
            <div className="editor-foot">
              <span>{languages[session.language]}</span>
              <button className="btn primary run" disabled={running || discussion || locked} onClick={test}>
                {running ? <LoaderCircle className="spin" /> : <Play fill="currentColor" />}
                {running ? 'Running' : 'Run'}
              </button>
            </div>
          </div>
          {!collapsed && <div {...divider('tests')} />}
          <div className="work-panel console">
            <button
              className="panel-head"
              aria-expanded={!collapsed}
              aria-controls="test-data"
              onClick={() => collapse(!collapsed)}
            >
              <Terminal />
              Test cases
              <small aria-live="polite">
                {run ? (
                  <span className={verdict(run.status)}>
                    {run.status.replaceAll('_', ' ')} · v{run.revision}
                  </span>
                ) : running ? (
                  'Running…'
                ) : (
                  ''
                )}
                {collapsed ? <ChevronUp /> : <ChevronDown />}
              </small>
            </button>
            <div id="test-data" hidden={collapsed}>
              <div className="case-tabs" role="group" aria-label="Test input">
                {[...p.samples.map((_, i) => i), -1].map((i) => (
                  <button
                    key={i}
                    disabled={running}
                    aria-pressed={sample === i}
                    onClick={() => {
                      if (sample !== i) {
                        setSample(i)
                        setRun(undefined)
                      }
                    }}
                  >
                    {i < 0 ? 'Custom input' : 'Sample ' + (i + 1)}
                  </button>
                ))}
              </div>
              <div className="output">
                <div>
                  <small>Input</small>
                  {sandbox ? (
                    <textarea
                      aria-label="Custom standard input"
                      value={custom}
                      placeholder="Enter standard input"
                      spellCheck={false}
                      onChange={(e) => {
                        setCustom(e.target.value)
                        setRun(undefined)
                      }}
                      disabled={running}
                    />
                  ) : (
                    <pre>{example.input}</pre>
                  )}
                </div>
                {!sandbox && (
                  <div>
                    <small>Expected</small>
                    <pre>{example.expected}</pre>
                  </div>
                )}
                <div>
                  <small>Output</small>
                  {run ? (
                    <pre>
                      {run.result?.stdout || (!run.result?.stderr && 'No output')}
                      <span className="bad">{run.result?.stderr}</span>
                    </pre>
                  ) : (
                    <p>{running ? 'Running your program…' : 'Run to see output'}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
      <dialog
        className="finish-dialog"
        ref={dialog}
        aria-labelledby="finish-title"
        onClose={() => setShowDialog(false)}
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <button
          className="icon-btn"
          disabled={busy}
          aria-label="Keep going"
          onClick={() => setShowDialog(false)}
        >
          <X />
        </button>
        <h2 id="finish-title">{discussion ? 'Finish discussion?' : 'Ready to finish?'}</h2>
        <p>
          {discussion
            ? 'Your program is frozen. Finish to see your feedback.'
            : 'Your latest program will be saved for grading. You won’t be able to edit it after this step.'}
        </p>
        {!discussion && seconds > 90 && (
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() => {
              read(true)
              finish('discuss')
            }}
          >
            Discuss a follow-up
          </button>
        )}
        <button className="btn primary" disabled={busy} onClick={() => finish('finish')}>
          {busy && <LoaderCircle className="spin" />}Finish and get report
        </button>
      </dialog>
    </div>
  )
}
