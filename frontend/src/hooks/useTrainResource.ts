import { useEffect, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'

type Result<T> = { key: string; data?: T; error?: unknown; retryAt?: number }

export function useTrainResource<T>(
  load: (resourceId: string, signal: AbortSignal) => Promise<T>,
  resourceId: string | null,
  key: string | null,
  { delay = 0, cooldown }: { delay?: number; cooldown?: { current: number } } = {},
) {
  const [result, setResult] = useState<Result<T>>()
  const localRetryAt = useRef(0)
  const retryAt = cooldown ?? localRetryAt
  const lastSuccess = useRef<string | null>(null)

  useEffect(() => {
    if (!resourceId || !key || lastSuccess.current === key) return
    const request = new AbortController()
    let timer: number

    const fetchResource = async () => {
      if (retryAt.current) {
        retryAt.current = 0
        setResult((previous) => previous?.retryAt ? { key } : previous)
      }
      try {
        const data = await load(resourceId, request.signal)
        if (request.signal.aborted) return
        lastSuccess.current = key
        setResult({ key, data })
      } catch (error) {
        if (request.signal.aborted) return
        const wait = requestRetryWait(error)
        if (wait != null) {
          retryAt.current = Date.now() + Math.max(1000, wait)
          timer = window.setTimeout(fetchResource, retryAt.current - Date.now())
        }
        lastSuccess.current = null
        setResult({ key, error, retryAt: wait == null ? undefined : retryAt.current })
      }
    }

    // Defer one task so Strict Mode's first setup can be cleaned up before issuing a GET.
    timer = window.setTimeout(fetchResource, Math.max(delay, retryAt.current - Date.now()))
    return () => {
      request.abort()
      window.clearTimeout(timer)
    }
  }, [load, resourceId, key, delay, retryAt])

  // Rate limits and service backoffs still apply when the snapshot advances.
  return key && (result?.key === key || result?.retryAt) ? result : undefined
}
