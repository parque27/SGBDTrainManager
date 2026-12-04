import { useEffect, useRef, useState } from 'react'
import { trainRetryWait } from '../api/trains'

type Result<T> = { key: string; data?: T; error?: unknown; retryAt?: number }

export function useTrainResource<T>(
  load: (trainId: string, signal: AbortSignal) => Promise<T>,
  trainId: string | null,
  key: string | null,
) {
  const [result, setResult] = useState<Result<T>>()
  const retryAt = useRef(0)
  const lastSuccess = useRef<string | null>(null)

  useEffect(() => {
    if (!trainId || !key || lastSuccess.current === key) return
    const request = new AbortController()
    let timer: number

    const fetchResource = async () => {
      if (retryAt.current) {
        retryAt.current = 0
        setResult((previous) => previous?.retryAt ? { key } : previous)
      }
      try {
        const data = await load(trainId, request.signal)
        if (request.signal.aborted) return
        lastSuccess.current = key
        setResult({ key, data })
      } catch (error) {
        if (request.signal.aborted) return
        const wait = trainRetryWait(error)
        if (wait != null) {
          retryAt.current = Date.now() + Math.max(1000, wait)
          timer = window.setTimeout(fetchResource, retryAt.current - Date.now())
        }
        lastSuccess.current = null
        setResult({ key, error, retryAt: wait == null ? undefined : retryAt.current })
      }
    }

    // Defer one task so Strict Mode's first setup can be cleaned up before issuing a GET.
    timer = window.setTimeout(fetchResource, Math.max(0, retryAt.current - Date.now()))
    return () => {
      request.abort()
      window.clearTimeout(timer)
    }
  }, [load, trainId, key])

  // Rate limits and service backoffs still apply when the snapshot advances.
  return key && (result?.key === key || result?.retryAt) ? result : undefined
}
