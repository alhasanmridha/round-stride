import { useState, type FormEvent } from 'react'
import { api, message, type Config } from './api'
import { Brand, ThemeButton } from './ui'

type Mode = 'login' | 'register' | 'reset' | 'password' | 'link'
const titles = {
  login: 'Sign in', register: 'Create your account', reset: 'Reset your password',
  password: 'Set your password', link: 'Sign-in methods'
}

export function Account({config, token, back}: {config: Config, token: string, back: () => void}) {
  const [mode, setMode] = useState<Mode>(token ? 'password' : config.email ? 'link' : 'login')
  const [note, setNote] = useState(location.search.includes('error') ? 'Sign-in failed. Check your details and beta access.' : '')
  const [busy, setBusy] = useState(false)
  function change(next: Mode) { setMode(next); setNote('') }
  async function submit(event: FormEvent<HTMLFormElement>) {
    if (mode === 'login') return
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setBusy(true)
    try {
      if (mode === 'password') {
        await api('/account/password', {token, password: values.get('password')})
        history.replaceState(null, '', '/')
        setMode('login')
        setNote('Password saved. Sign in to continue.')
      } else {
        await api('/account/email', {purpose: mode, email: config.email || values.get('username')})
        setNote('If your address is eligible, a link will arrive by email. It expires in 20 minutes.')
      }
    } catch (error) { setNote(message(error)) } finally { setBusy(false) }
  }
  async function google() {
    try {
      if (mode === 'link') await api('/account/google', {})
      location.assign('/oauth2/authorization/google')
    } catch (error) { setNote(message(error)) }
  }
  return <main className="auth-screen">
    <section aria-labelledby="auth-title">
      <div className="auth-brand"><button onClick={back}><Brand /></button><ThemeButton /></div>
      <h1 id="auth-title">{titles[mode]}</h1>
      <p>{mode === 'link' ? config.email : 'Private beta · Use your approved email address.'}</p>
      {config.google && (mode === 'login' || mode === 'link') &&
        <button className="auth-provider" onClick={google}>{mode === 'link' ? 'Link Google account' : 'Continue with Google'}</button>}
      <form action="/login" method="post" onSubmit={submit}>
        <input type="hidden" name="_csrf" value={config.csrf} />
        {mode !== 'password' && mode !== 'link' &&
          <label>Email address<input type="email" name="username" autoComplete="username" required /></label>}
        {(mode === 'login' || mode === 'password') &&
          <label>{mode === 'login' ? 'Password' : 'New password · 12 or more characters'}
            <input type="password" name="password" minLength={12} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
          </label>}
        <button className="auth-submit" disabled={busy}>{mode === 'login' ? 'Sign in' : mode === 'password' ? 'Save password' :
          mode === 'link' ? 'Email a link to add a password' : 'Send email link'}</button>
      </form>
      {note && <p role="status">{note}</p>}
      <div className="auth-links">{mode === 'login' ? <>
        <button onClick={() => change('register')}>Create account</button>
        <button onClick={() => change('reset')}>Forgot password?</button>
      </> : mode === 'link' ? <button onClick={back}>Back to practice</button> :
        <button onClick={() => change('login')}>Back to sign in</button>}</div>
    </section>
  </main>
}
