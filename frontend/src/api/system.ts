import { getJson, HttpError } from './http'
import type { Health, Metadata } from '../types/system'

export async function getHealth(signal?: AbortSignal): Promise<Health> {
  try {
    return await getJson<Health>('/health', signal)
  } catch (error) {
    // /health returns its diagnostic document even when a dependency is down.
    if (error instanceof HttpError && error.status === 503) {
      const { body } = error
      if (body && typeof body === 'object' && 'status' in body && body.status === 'degraded'
        && 'redis' in body && 'postgres' in body) {
        return body as Health
      }
    }
    throw error
  }
}

export function getMetadata(signal?: AbortSignal) {
  return getJson<Metadata>('/meta', signal)
}
