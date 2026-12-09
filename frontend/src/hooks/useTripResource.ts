import { useEffect, useState } from 'react'
import { HttpError, requestRetryWait } from '../api/http'

export function useTripResource<T>(
  load: (tripId: string, signal: AbortSignal) => Promise<T>, tripId: string, enabled = true,
) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<
    { attempt: number; data: T } | { attempt: number; error: unknown }
  >()
  const [retryAt, setRetryAt] = useState(0)
  const current = result?.attempt === attempt ? result : undefined

  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])

  useEffect(() => {
    if (!enabled || current) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const data = await load(tripId, signal)
        if (!signal.aborted) setResult({ attempt, data })
      } catch (error) {
        if (signal.aborted) return
        const wait = requestRetryWait(error)
        if (wait) setRetryAt(Date.now() + wait)
        setResult({ attempt, error })
      }
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [load, tripId, enabled, current, attempt])

  const error = current && 'error' in current ? current.error : undefined
  return {
    data: current && 'data' in current ? current.data : undefined,
    error,
    missing: error instanceof HttpError && error.status === 404,
    waiting: Boolean(retryAt),
    retry: () => { if (!retryAt) setAttempt((previous) => previous + 1) },
  }
}
