import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, LoaderCircle, Moon, Sun, X } from 'lucide-react'

const Theme = createContext({ light: false, toggle: () => {} })

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [light, setLight] = useState(document.documentElement.dataset.theme === 'light')
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f8f8fa' : '#0b0b0d')
  }, [light])
  function toggle() {
    const theme = light ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('roundstride.theme', theme)
    } catch {
      /* Use the current tab only. */
    }
    setLight(!light)
  }
  return <Theme.Provider value={{ light, toggle }}>{children}</Theme.Provider>
}
export const useTheme = () => useContext(Theme)

export function ThemeButton() {
  const { light, toggle } = useTheme()
  const label = light ? 'Switch to dark mode' : 'Switch to light mode'
  return (
    <button className="icon-btn" title={label} aria-label={label} onClick={toggle}>
      {light ? <Moon /> : <Sun />}
    </button>
  )
}

export function Brand() {
  return (
    <span className="brand">
      <img src="/roundstride.svg" alt="" width="32" height="32" />
      <span>Roundstride</span>
    </span>
  )
}

export function Loading({ children = 'Loading…' }: { children?: ReactNode }) {
  return (
    <div role="status" className="loading">
      <LoaderCircle className="spin" />
      {children}
    </div>
  )
}

export function Alert({
  children,
  dismiss,
  retry,
}: {
  children: ReactNode
  dismiss?: () => void
  retry?: () => void
}) {
  return (
    <div role="alert" className="alert">
      <AlertCircle />
      <span>{children}</span>
      {retry && <button onClick={retry}>Try again</button>}
      {dismiss && (
        <button aria-label="Dismiss" onClick={dismiss}>
          <X />
        </button>
      )}
    </div>
  )
}
