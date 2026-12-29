import { lazy, Suspense, useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { LogOut, UserRound } from 'lucide-react'
import { api, auth, init, message, type Config, type Session, type Settings } from './api'
import { connect, getMic, type Connection } from './audio'
import { Alert, Brand, Loading, ThemeButton, ThemeProvider } from './ui'
import { Dashboard } from './Practice'
import { Results } from './Results'
import { Landing } from './Landing'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'

const Interview = lazy(() => import('./Interview'))
type Live = { session: Session; connection: Connection }
type Page = 'home' | 'practice' | 'history'

function App() {
  const [config, setConfig] = useState<Config>()
  const [name, setName] = useState('')
  const [page, setPage] = useState<Page>('home')
  const [live, setLive] = useState<Live>()
  const [report, setReport] = useState<Session>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const current = useRef<Connection | null>(null)
  const fail = (e: unknown) => setError(message(e))
  function close() {
    current.current?.close()
    current.current = null
    setLive(undefined)
  }
  function go(next: Page) {
    setError('')
    setPage(next)
    setReport(undefined)
    if (!auth) sessionStorage.setItem('roundstride.localPage', next)
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  useEffect(() => {
    init()
      .then(async (c) => {
        setConfig(c)
        if (auth) {
          const {
            data: { session },
          } = await auth.auth.getSession()
          if (!session) return
          setName(session.user.email || 'Account')
          go('practice')
        } else {
          setName('Local practice')
          const result = new URLSearchParams(location.search).get('chatgpt')
          if (result) {
            history.replaceState(null, '', location.pathname)
            go('practice')
            if (result === 'connected') {
              localStorage.setItem('roundstride.mode', 'chatgpt')
              localStorage.removeItem('roundstride.account')
            } else
              setError(
                result === 'cancelled'
                  ? 'ChatGPT sign-in was cancelled.'
                  : 'Could not verify ChatGPT sign-in. Try again.'
              )
            return
          }
          const last = sessionStorage.getItem('roundstride.localPage')
          if (last === 'practice' || last === 'history') go(last)
        }
      })
      .catch(() => setError('Could not reach the interview service. Check the connection and try again.'))
    return () => current.current?.close()
  }, [])

  async function enter() {
    if (!config) {
      location.reload()
      return
    }
    if (name || !auth) {
      go('practice')
      return
    }
    setBusy(true)
    try {
      const { error } = await auth.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin },
      })
      if (error) throw error
    } catch (e) {
      fail(e)
      setBusy(false)
    }
  }

  async function launch(settings: Settings) {
    setBusy(true)
    setError('')
    setOffline(false)
    let mic: MediaStream | null = null
    let connection: Connection | undefined
    try {
      if (settings.mode === 'voice') mic = await getMic()
      const { id } = await api<{ id: string }>('/interviews', settings)
      const path = '/interviews/' + id
      connection = await connect(path, mic, () => setOffline(true))
      const session = await api<Session>(path + '/start', { ...settings, controller: connection.controller })
      current.current = connection
      setLive({ session, connection })
      return true
    } catch (e) {
      connection?.close()
      mic?.getTracks().forEach((t) => t.stop())
      fail(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  function results(s: Session) {
    close()
    setReport(s)
    setError('')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  async function openReport(id: string) {
    setBusy(true)
    setError('')
    try {
      results(await api<Session>('/interviews/' + id + '/report'))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const alert = error && (
    <Alert
      dismiss={config ? () => setError('') : undefined}
      retry={!config ? () => location.reload() : undefined}
    >
      {error}
    </Alert>
  )
  if (config && live)
    return (
      <Suspense fallback={<Loading>Opening interview…</Loading>}>
        <Interview
          {...live}
          voice={live.session.mode === 'voice'}
          offline={offline}
          done={results}
          leave={() => {
            close()
            go('practice')
          }}
        />
      </Suspense>
    )
  if (!config && !error) return <Loading>Opening Roundstride…</Loading>
  if (!config || page === 'home')
    return (
      <Landing
        enter={enter}
        signedIn={!!auth && !!name}
        local={!!config && !config.supabase}
        busy={busy || !config}
        alert={alert}
      />
    )

  return (
    <>
      <header className="site-header app-header">
        <div className="header-inner">
          <button disabled={busy} onClick={() => go('home')} aria-label="Roundstride home">
            <Brand />
          </button>
          <nav className="top-links" aria-label="Main">
            {(['practice', 'history'] as const).map((key) => (
              <button
                key={key}
                disabled={busy}
                aria-current={page === key ? 'page' : undefined}
                onClick={() => go(key)}
              >
                {key === 'practice' ? 'Practice' : 'History'}
              </button>
            ))}
          </nav>
          <div className="header-actions">
            <ThemeButton />
            <div className="account">
              <span className="initial">
                <UserRound size={16} />
              </span>
              <span title={name}>{name}</span>
              {auth && (
                <button
                  className="icon-btn"
                  aria-label="Sign out"
                  title="Sign out"
                  disabled={busy}
                  onClick={() =>
                    auth?.auth.signOut().then(({ error }) => (error ? fail(error) : location.reload()))
                  }
                >
                  <LogOut />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>
      {alert}
      {report ? (
        <Results session={report} origin={page} back={() => go(page)} />
      ) : (
        <Dashboard
          key={page}
          page={page}
          config={config}
          busy={busy}
          launch={launch}
          open={openReport}
          navigate={go}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>
)
