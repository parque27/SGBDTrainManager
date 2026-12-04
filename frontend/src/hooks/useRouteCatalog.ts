import { useEffect, useState } from 'react'
import { getRoutes } from '../api/network'
import { groupCommercialLines } from '../utils/routeCatalog'
import type { RouteCatalog } from '../utils/routeCatalog'

export function useRouteCatalog() {
  const [catalog, setCatalog] = useState<RouteCatalog>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    // Let Strict Mode clean up its first effect before requesting the catalog.
    const timer = window.setTimeout(async () => {
      try {
        const routes = await getRoutes(controller.signal)
        if (!controller.signal.aborted) {
          setCatalog({ status: 'ready', groups: groupCommercialLines(routes), routes })
        }
      } catch {
        if (!controller.signal.aborted) setCatalog({ status: 'error' })
      }
    }, 0)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])

  function retry() {
    setCatalog({ status: 'loading' })
    setAttempt((previous) => previous + 1)
  }

  return { catalog, retry }
}
