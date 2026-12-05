const configuredBase = import.meta.env?.VITE_API_BASE_URL?.trim()
const defaultBase = import.meta.env?.PROD ? '/api' : 'http://127.0.0.1:8080'

export function apiUrl(path: string, base = configuredBase || defaultBase) {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

export const invalidSearchCharacters = 'La cerca conté caràcters de control que el servidor no accepta.'

export function hasControlCharacters(value: string) {
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export class HttpError extends Error {
  constructor(
    status: number,
    message: string,
    retryAfterMs: number | null,
    body: unknown,
  ) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.retryAfterMs = retryAfterMs
    this.body = body
  }

  readonly status: number
  readonly retryAfterMs: number | null
  readonly body: unknown
}

export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('No s’ha pogut connectar amb el servidor.', { cause })
    this.name = 'NetworkError'
  }
}

function parseRetryAfter(value: string | null) {
  if (!value) return null
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null
}

export async function getJson<T>(path: string, signal?: AbortSignal, accept = 'application/json'): Promise<T> {
  const timeout = AbortSignal.timeout(10_000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  let body: unknown

  try {
    response = await fetch(apiUrl(path), {
      headers: { Accept: accept },
      cache: 'no-store',
      signal: requestSignal,
    })
    body = await response.json().catch((error: unknown) => {
      if (response.ok || requestSignal.aborted) throw error
      return null
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new NetworkError(error)
  }

  if (!response.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null
    throw new HttpError(
      response.status,
      typeof detail === 'string' ? detail : response.statusText || `HTTP ${response.status}`,
      parseRetryAfter(response.headers.get('Retry-After')),
      body,
    )
  }

  return body as T
}

export function requestRetryWait(error: unknown) {
  if (error instanceof NetworkError) return 5_000
  if (!(error instanceof HttpError)) return null
  return error.retryAfterMs ?? (error.status === 429 ? 60_000 : error.status === 503 ? 5_000 : null)
}

export function redisUnavailable(error: unknown) {
  return error instanceof HttpError && error.status === 503
    && error.message === 'Redis is not available: live data cannot be read right now.'
}

export function requestErrorMessage(error: unknown, notFound = 'El recurs no s’ha trobat (404).') {
  if (error instanceof NetworkError) {
    return error.cause instanceof Error && error.cause.name === 'TimeoutError'
      ? 'El servidor ha trigat massa a respondre.'
      : error.message
  }
  if (!(error instanceof HttpError)) return 'No s’ha pogut completar la consulta.'
  switch (error.status) {
    case 404: return notFound
    case 422: return 'Els paràmetres introduïts no són vàlids (422).'
    case 429: return 'Límit de peticions assolit (429).'
    case 503:
      if (redisUnavailable(error)) return 'Redis no està disponible temporalment (503).'
      if (error.message === 'Redis could not answer this request.') {
        return 'Redis no ha pogut respondre a aquesta consulta (503).'
      }
      if (error.message.startsWith('The search index ') && error.message.includes(' does not exist yet (')) {
        return 'L’índex de cerca no està disponible temporalment (503).'
      }
      if (error.message === 'PostgreSQL is not available yet, try again.') {
        return 'PostgreSQL no està disponible temporalment (503).'
      }
      return 'El servei no està disponible temporalment (503).'
    default: return `No s’ha pogut completar la consulta (${error.status}).`
  }
}
