import { useEffect, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'

type ResourceScope = object | undefined
type Result<T> = { key: string; scope: ResourceScope; data?: T; error?: unknown; retryAt?: number }

export function useTrainResource<T>(
  load: (resourceId: string, signal: AbortSignal) => Promise<T>,
  resourceId: string | null,
  key: string | null,
  { delay = 0, cooldown, displayKey = key, scope }: {
    delay?: number
    cooldown?: { current: number }
    displayKey?: string | null
    scope?: ResourceScope
  } = {},
) {
  const [result, setResult] = useState<Result<T>>()
  const localRetryAt = useRef(0)
  const retryAt = cooldown ?? localRetryAt
  const lastSuccess = useRef<{ key: string; scope: ResourceScope } | null>(null)

  useEffect(() => {
    if (!resourceId || !key || (lastSuccess.current?.key === key && lastSuccess.current.scope === scope)) return
    const request = new AbortController()
    let timer: number

    const fetchResource = async () => {
      if (retryAt.current) {
        retryAt.current = 0
        setResult((previous) => previous?.retryAt ? {
          key, scope, data: previous.scope === scope ? previous.data : undefined,
        } : previous)
      }
      try {
        const data = await load(resourceId, request.signal)
        if (request.signal.aborted) return
        lastSuccess.current = { key, scope }
        setResult({ key, scope, data })
      } catch (error) {
        if (request.signal.aborted) return
        const wait = requestRetryWait(error)
        if (wait != null) {
          retryAt.current = Date.now() + Math.max(1000, wait)
          timer = window.setTimeout(fetchResource, retryAt.current - Date.now())
        }
        lastSuccess.current = null
        setResult((previous) => ({
          key, scope, error, retryAt: wait == null ? undefined : retryAt.current,
          data: scope && previous?.scope === scope ? previous.data : undefined,
        }))
      }
    }

    // Defer one task so Strict Mode's first setup can be cleaned up before issuing a GET.
    timer = window.setTimeout(fetchResource, Math.max(delay, retryAt.current - Date.now()))
    return () => {
      request.abort()
      window.clearTimeout(timer)
    }
  }, [load, resourceId, key, delay, retryAt, scope])

  // Rate limits and service backoffs still apply when the snapshot advances.
  if (!displayKey || !result) return undefined
  if (result.retryAt && result.scope !== scope) return { ...result, data: undefined }
  if (result.scope === scope && (result.key === displayKey || result.retryAt)) return result
  // Only a successful response in the explicitly requested journey scope can be retained.
  return scope && result.scope === scope && result.data !== undefined ? result : undefined
}
