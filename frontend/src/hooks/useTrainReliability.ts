import { useEffect, useState } from 'react'
import { HttpError, requestErrorMessage, requestRetryWait } from '../api/http'
import { getTrainReliability } from '../api/trains'
import type { Reliability } from '../types/history'
import { matchesReliabilityResponse, reliabilityQueryKey } from '../utils/trainReliability'

const responseMismatch = 'La resposta del servidor no coincideix amb el tren i el període sol·licitats.'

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
          throw new Error(responseMismatch)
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
  return error instanceof Error && error.message === responseMismatch ? responseMismatch
    : requestErrorMessage(error, 'No s’han trobat dades de fiabilitat per a aquest tren (404).')
}
