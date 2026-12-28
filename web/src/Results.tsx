import { useEffect, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, Clipboard, FileCode2, Target, TrendingUp } from 'lucide-react'
import { api, date, languages, message, type Report, type Session } from './api'
import { Alert, Loading } from './ui'
import { coaching, verdict } from './view'

function Feedback({ report }: { report: Report }) {
  const { strength, focus } = coaching(report)
  const others = report.ratings.filter((item) => item !== strength && item !== focus)
  return (
    <>
      {!report.ai && (
        <p className="limited">
          AI evaluation was unavailable. Only recorded test runs can receive a practice rating.
        </p>
      )}
      {(strength || focus) && (
        <section className="highlights" aria-label="Coaching">
          {strength && (
            <article className="strength">
              <h3>
                <TrendingUp />
                {report.ai ? 'Strength' : 'Practice highlight'} · {strength.category}
                <span>{strength.score} / 10</span>
              </h3>
              <p>{strength.feedback}</p>
            </article>
          )}
          {focus && (
            <article>
              <h3>
                <Target />
                Practice next · {focus.category}
                <span>{focus.score} / 10</span>
              </h3>
              <p>{focus.feedback}</p>
            </article>
          )}
        </section>
      )}
      <h2>{others.length === report.ratings.length ? 'Skill feedback' : 'Other skills'}</h2>
      <div className="surface skills">
        {others.map((item) => (
          <article key={item.category}>
            <div>
              <h3>{item.category}</h3>
              {item.score === null ? (
                <span className="muted">Not assessed</span>
              ) : (
                <strong>
                  {item.score}
                  <span> / 10</span>
                </strong>
              )}
            </div>
            <p>{report.ai ? item.feedback : item.feedback.replace(/^No reliable assessment available\. /, '')}</p>
          </article>
        ))}
      </div>
    </>
  )
}

function Evidence({ report, revision }: { report: Report; revision: number }) {
  return (
    <>
      <h2>Final checks</h2>
      <div className="surface evidence">
        <strong>
          {report.checks.filter((c) => c === 'passed').length} of {report.checks.length} passed
        </strong>
        <ul>
          {report.checks.map((status, i) => (
            <li key={i}>
              Case {i + 1}
              <span className={verdict(status)}>{status.replaceAll('_', ' ')}</span>
            </li>
          ))}
        </ul>
        <p>
          Revision {revision} ·{' '}
          {report.ran_final ? 'Run during the interview' : 'Final version was not run during the interview'}
        </p>
        {!!report.runs.length && (
          <details>
            <summary>
              Run history ({report.runs.length})<ChevronDown />
            </summary>
            {report.runs.map((run, i) => (
              <div key={i}>
                <span>v{run.revision}</span>
                {run.kind === 'custom' ? 'Custom input' : 'Sample ' + (Number(run.kind.split('-')[1]) + 1)}
                <span className={verdict(run.status)}>{run.status.replaceAll('_', ' ')}</span>
              </div>
            ))}
          </details>
        )}
      </div>
    </>
  )
}

export function Results({
  session,
  back,
  origin,
}: {
  session: Session
  back: () => void
  origin: 'practice' | 'history'
}) {
  const [current, setCurrent] = useState(session)
  const [error, setError] = useState('')
  const [copy, setCopy] = useState('Copy')
  useEffect(() => {
    if (current.state !== 'scoring' || error) return
    let alive = true
    const poll = setTimeout(() => {
      api<Session>('/interviews/' + current.id + '/report')
        .then((s) => {
          if (alive) setCurrent(s)
        })
        .catch((e) => {
          if (alive) setError(message(e))
        })
    }, 1600)
    return () => {
      alive = false
      clearTimeout(poll)
    }
  }, [current, error])
  const { report, source } = current
  return (
    <main className="wrap report">
      <button className="text-btn back" onClick={back}>
        <ArrowLeft />
        {origin === 'practice' ? 'Practice' : 'Interview history'}
      </button>
      <h1>{current.problem.title}</h1>
      <p className="subtitle">
        {languages[current.language]} · {current.minutes} minutes · {date(current.started_at)}
      </p>
      {report ? (
        <>
          <Feedback report={report} />
          <Evidence report={report} revision={current.revision} />
        </>
      ) : error ? (
        <Alert retry={() => setError('')}>{error}</Alert>
      ) : (
        <Loading>Scoring your interview. You can also return from History.</Loading>
      )}
      <h2>Final program</h2>
      <div className="surface final-code">
        <div className="panel-head">
          <FileCode2 />
          {languages[current.language]}
          {source && (
            <button
              className="text-btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(source)
                  setCopy('Copied')
                } catch {
                  setCopy('Select code to copy')
                }
              }}
            >
              {copy === 'Copied' ? <Check /> : <Clipboard />}
              {copy}
            </button>
          )}
        </div>
        <pre>{source || 'No code submitted.'}</pre>
      </div>
    </main>
  )
}
