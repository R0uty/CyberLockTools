import { useEffect, useState } from 'react'
import { readLocalValue, writeLocalValue } from '../utils/localStorage.js'

export const THEME_KEY = 'rootbook.theme'
export const THEMES = ['light', 'system', 'dark']
export const THEME_LABELS = { light: 'Light', system: 'System', dark: 'Lamplight' }
const THEME_EVENT = 'rootbook:theme'

export function readTheme() {
  const value = readLocalValue(THEME_KEY, 'system')
  return THEMES.includes(value) ? value : 'system'
}

// `system` removes the attribute so the page follows the operating system.
export function applyTheme(choice, root = document.documentElement) {
  if (choice === 'light' || choice === 'dark') root.dataset.theme = choice
  else delete root.dataset.theme
}

export function setTheme(choice) {
  if (!THEMES.includes(choice)) return
  writeLocalValue(THEME_KEY, choice)
  applyTheme(choice)
  window.dispatchEvent(new Event(THEME_EVENT))
}

export function useTheme() {
  const [choice, setChoice] = useState(readTheme)
  useEffect(() => {
    const sync = () => setChoice(readTheme())
    const onStorage = (event) => {
      // A null key means another tab called localStorage.clear().
      if (event.key !== null && event.key !== THEME_KEY) return
      const next = event.key !== null && THEMES.includes(event.newValue) ? event.newValue : 'system'
      applyTheme(next)
      setChoice(next)
    }
    window.addEventListener(THEME_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(THEME_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return [choice, setTheme]
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

// Which theme System shows right now: 'dark' or 'light', or null where the browser cannot say.
export function useSystemTheme() {
  const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null)
  const [system, setSystem] = useState(() => {
    const q = query()
    return q ? (q.matches ? 'dark' : 'light') : null
  })
  useEffect(() => {
    const q = query()
    if (!q?.addEventListener) return undefined
    const onChange = (event) => setSystem(event.matches ? 'dark' : 'light')
    q.addEventListener('change', onChange)
    return () => q.removeEventListener('change', onChange)
  }, [])
  return system
}
