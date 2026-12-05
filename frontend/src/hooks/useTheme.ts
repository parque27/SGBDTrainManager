import { useLayoutEffect, useState } from 'react'

const preferenceKey = 'ocemt-theme'
const mediaQuery = '(prefers-color-scheme: light)'

export type ThemePreference = 'dark' | 'light' | 'system'
export type ColorTheme = Exclude<ThemePreference, 'system'>

function initialPreference(): ThemePreference {
  const value = document.documentElement.dataset.themePreference
  return value === 'light' || value === 'system' ? value : 'dark'
}

export function useTheme() {
  const [preference, setPreference] = useState(initialPreference)
  const [systemLight, setSystemLight] = useState(() => window.matchMedia(mediaQuery).matches)
  const theme: ColorTheme = preference === 'system' ? (systemLight ? 'light' : 'dark') : preference

  useLayoutEffect(() => {
    const media = window.matchMedia(mediaQuery)
    const sync = () => setSystemLight(media.matches)
    media.addEventListener('change', sync)
    sync()
    return () => media.removeEventListener('change', sync)
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.themePreference = preference
  }, [preference, theme])

  function changePreference(next: ThemePreference) {
    setPreference(next)
    try { localStorage.setItem(preferenceKey, next) } catch { /* The in-memory choice still applies. */ }
  }

  return { preference, theme, changePreference }
}
