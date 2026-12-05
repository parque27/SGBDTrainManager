interface HealthDependency {
  ok: boolean
  version?: string | null
  error?: string
}

export interface Health {
  status: 'ok' | 'degraded'
  postgres: HealthDependency & { postgis?: string }
  redis: HealthDependency
}

export interface Metadata {
  name: string
  version: string
  data_source: string
  data_window: {
    start: string
    end: string
    timezone: string
    days: string[]
  }
  credits: {
    source: string
    text: string
    licence: string
    url: string
  }[]
}
