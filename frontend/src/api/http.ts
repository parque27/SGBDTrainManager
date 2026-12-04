const baseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:8080')
  .replace(/\/+$/, '')

export function apiUrl(path: string) {
  return `${baseUrl}${path}`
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

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(10_000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  let body: unknown

  try {
    response = await fetch(apiUrl(path), {
      headers: { Accept: 'application/json' },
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
