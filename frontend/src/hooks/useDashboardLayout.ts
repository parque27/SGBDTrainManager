import { useSyncExternalStore } from 'react'

type DashboardLayout = 'mobile' | 'tablet' | 'desktop'

// Tailwind's md (48rem) and xl (80rem) breakpoints.
const mobile = window.matchMedia('(width < 48rem)')
const desktop = window.matchMedia('(width >= 80rem)')

function subscribe(update: () => void) {
  mobile.addEventListener('change', update)
  desktop.addEventListener('change', update)
  return () => {
    mobile.removeEventListener('change', update)
    desktop.removeEventListener('change', update)
  }
}

function getLayout(): DashboardLayout {
  return desktop.matches ? 'desktop' : mobile.matches ? 'mobile' : 'tablet'
}

export function useDashboardLayout() {
  return useSyncExternalStore(subscribe, getLayout)
}
