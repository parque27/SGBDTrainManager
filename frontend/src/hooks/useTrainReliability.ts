import { useEffect, useState } from 'react'
import { HttpError, NetworkError, requestRetryWait } from '../api/http'
import { getTrainReliability } from '../api/trains'
import type { Reliability } from '../types/history'
import { matchesReliabilityResponse, reliabilityQueryKey } from '../utils/trainReliability'

export function useTrainReliability(
  trainNumber: string | null, days: number, refDate: string | null, expanded: boolean,
) {
  const [success, setSuccess] = useState<{ key: string; data: Reliability }>()
  const [failure, setFailure] = useState<{ key: string; attempt: number; error: unknown }>()
  const [attempt, setAttempt] = useState(0)
  const [retryAt, setRetryAt] = useState(0)

  const key = expanded && trainNumber && days > 0 && refDate
    ? reliabilityQueryKey({ trainNumber, days, refDate }) : null
  const data = key && success?.key === key ? success.data : undefined
  const currentFailure = key && failure?.key === key && failure.attempt === attempt ? failure : undefined

  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])

  useEffect(() => {
    if (!key || !trainNumber || !refDate || data || currentFailure || retryAt) return
    const requestKey = key
    const query = { trainNumber, days, refDate }
    const controller = new AbortController()
    const { signal } = controller

    async function load() {
      try {
        const response = await getTrainReliability(query, signal)
        if (signal.aborted) return
        if (!matchesReliabilityResponse(query, response)) {
          throw new Error('La resposta del servidor no coincideix amb el tren i el període sol·licitats.')
        }
        setSuccess({ key: requestKey, data: response })
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof HttpError && (error.status === 429 || error.retryAfterMs != null)) {
          const wait = requestRetryWait(error)
          if (wait) setRetryAt(Date.now() + wait)
        }
        setFailure({ key: requestKey, attempt, error })
      }
    }

    // Let Strict Mode clean up its first effect before starting the GET.
    const timer = window.setTimeout(() => void load(), 0)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [key, trainNumber, days, refDate, data, currentFailure, retryAt, attempt])

  return {
    data,
    retained: !refDate && trainNumber && success?.data.train_number === trainNumber ? success.data : undefined,
    error: currentFailure?.error,
    waiting: Boolean(retryAt),
    retry: () => { if (!retryAt) setAttempt((previous) => previous + 1) },
  }
}

export function reliabilityRequestError(error: unknown) {
  if (error instanceof NetworkError) return 'No s’ha pogut connectar amb el servidor.'
  if (error instanceof HttpError) {
    if (error.status === 422) return 'El servidor no ha acceptat els paràmetres de fiabilitat (422).'
    if (error.status === 429) return 'Límit de peticions assolit (429).'
    if (error.status === 503) return 'El servei de fiabilitat no està disponible temporalment (503).'
  }
  return error instanceof Error ? error.message : 'No s’ha pogut completar la consulta de fiabilitat.'
}
