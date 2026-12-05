import { lazy, Suspense, useMemo, useState } from 'react'
import { networkRequestError } from '../../api/network'
import { useDelayStatistics } from '../../hooks/useDelayStatistics'
import { serviceLabels, services } from '../../types/filters'
import type { Service } from '../../types/filters'
import type { DelayPeriod, StatsOperator } from '../../types/stats'
import {
  delayMetricKeys, delayMetrics, formatDelayDate, formatDelayInterval, formatDelayMinutes, formatDelayTime, toggleDelayMetric,
  visibleDelaySeries,
} from '../../utils/delaySeries'
import type { DelayMetric } from '../../utils/delaySeries'
import { groupCommercialLines } from '../../utils/routeCatalog'
import type { CommercialLine, RouteCatalog } from '../../utils/routeCatalog'
import { formatOperator } from '../../utils/trainPresentation'
import { statsOperators as operators } from '../../utils/statsPresentation'
import { statsSelectClass } from './StatsStatus'

const DelayChart = lazy(() => import('./DelayChart'))

const periods = { day: 'Tot el dia simulat', 'three-hours': 'Últimes 3 hores', hour: 'Última hora' } as const
const bucketOptions = [1, 5, 15, 30, 60]

function serviceOperator(service: Service): StatsOperator {
  return service === 'fgc' ? 'fgc' : 'renfe'
}

function availableLines(catalog: RouteCatalog, service: Service | '', operator: StatsOperator | '') {
  if (catalog.status !== 'ready') return []
  return groupCommercialLines(catalog.routes.filter((route) =>
    operators.some((value) => route.operator === value)
    && (!service || route.service === service) && (!operator || route.operator === operator),
  )).flatMap(({ lines }) => lines)
}

export interface EvolutionFilters {
  service: Service | ''
  operator: StatsOperator | ''
  lineKey: string
}

interface DelayEvolutionProps {
  active: boolean
  enabled: boolean
  suspended: boolean
  simulatedAt: string | null
  epoch: number
  catalog: RouteCatalog
  onRetryCatalog: () => void
  filters: EvolutionFilters
  onFilters: (filters: EvolutionFilters) => void
}

export default function DelayEvolution({
  active, enabled, suspended, simulatedAt, epoch, catalog, onRetryCatalog, filters, onFilters,
}: DelayEvolutionProps) {
  const { service, operator, lineKey } = filters
  const [period, setPeriod] = useState<DelayPeriod>('day')
  const [bucket, setBucket] = useState(15)
  const [visibleMetrics, setVisibleMetrics] = useState<readonly DelayMetric[]>(delayMetricKeys)
  const lines = useMemo(() => availableLines(catalog, service, operator), [catalog, service, operator])
  const line = lines.find(({ key }) => key === lineKey)
  const appliedOperator = operators.find((value) => value === (line?.operator ?? operator))
  const { data, error, retrying, stale } = useDelayStatistics(active, simulatedAt, epoch, {
    service: service || undefined, operator: appliedOperator, line: line?.name,
  }, bucket, suspended)
  const view = useMemo(() => data ? visibleDelaySeries(data, period) : null, [data, period])

  function updateFilters(nextService: Service | '', nextOperator: StatsOperator | '') {
    const keepLine = !line || availableLines(catalog, nextService, nextOperator).some(({ key }) => key === line.key)
    onFilters({ service: nextService, operator: nextOperator, lineKey: keepLine ? lineKey : '' })
  }

  function lineLabel(option: CommercialLine) {
    return `${option.name} · ${formatOperator(option.operator)}`
  }

  const latestBucket = view?.latest.average ?? view?.latest.maximum
  const differentIntervals = view?.latest.average && view.latest.maximum && view.latest.average !== view.latest.maximum
  const filterLabels = [service ? serviceLabels[service] : 'Tots els serveis',
    appliedOperator ? formatOperator(appliedOperator) : 'Tots els operadors', line?.name ?? 'Totes les línies']
  const announceStatus = !simulatedAt || Boolean(error) || !view
  const status = !simulatedAt ? 'Esperant la connexió amb la simulació…'
    : error ? `${networkRequestError(error)}${retrying ? ' Es tornarà a provar després de l’espera.' : ''}`
    : !view ? 'Carregant les estadístiques…'
    : stale ? 'Dades desactualitzades. Actualitzant…' : null

  if (!enabled) return null

  return (
    <>
      <div className="delay-filters grid gap-3 text-xs text-app-muted">
        <label>Servei
          <select className={statsSelectClass} value={service} onChange={(event) => {
            const next = event.target.value as Service | ''
            updateFilters(next, next && operator && operator !== serviceOperator(next) ? '' : operator)
          }}>
            <option value="">Tots els serveis</option>
            {services.map((value) => <option key={value} value={value}>{serviceLabels[value]}</option>)}
          </select>
        </label>
        <label>Operador
          <select className={statsSelectClass} value={operator} onChange={(event) => {
            const next = event.target.value as StatsOperator | ''
            updateFilters(next && service && next !== serviceOperator(service) ? '' : service, next)
          }}>
            <option value="">Tots els operadors</option>
            {operators.map((value) => <option key={value} value={value}>{formatOperator(value)}</option>)}
          </select>
        </label>
        <label>Línia
          <select className={statsSelectClass} value={line?.key ?? ''} disabled={catalog.status !== 'ready'}
            onChange={(event) => onFilters({ ...filters, lineKey: event.target.value })}>
            <option value="">Totes les línies</option>
            {lines.map((option) => <option key={option.key} value={option.key}>{lineLabel(option)}</option>)}
          </select>
        </label>
        <label>Període visible
          <select className={statsSelectClass} value={period} onChange={(event) => setPeriod(event.target.value as DelayPeriod)}>
            {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Agrupació
          <select className={statsSelectClass} value={bucket} onChange={(event) => setBucket(Number(event.target.value))}>
            {bucketOptions.map((value) => <option key={value} value={value}>{value} {value === 1 ? 'minut' : 'minuts'}</option>)}
          </select>
        </label>
      </div>
      <div role="group" aria-label="Sèries visibles" className="mt-3 flex flex-wrap gap-2 text-xs">
        {delayMetricKeys.map((metric) => (
          <button type="button" key={metric} aria-pressed={visibleMetrics.includes(metric)}
            disabled={visibleMetrics.length === 1 && visibleMetrics.includes(metric)}
            className="touch-target rounded-md border border-app-control px-2.5 py-1 text-app-muted hover:bg-app-surface aria-pressed:border-app-accent aria-pressed:bg-app-surface aria-pressed:text-app-text"
            onClick={() => setVisibleMetrics((visible) => toggleDelayMetric(visible, metric))}>
            {delayMetrics[metric].label}
          </button>
        ))}
      </div>
      {catalog.status === 'loading' && <p className="mt-2 text-xs text-app-muted">Carregant el catàleg de línies…</p>}
      {catalog.status === 'error' && <button type="button" className="mt-2 text-xs text-app-warning underline"
        onClick={onRetryCatalog}>Reintentar la càrrega del catàleg de línies</button>}
      {status && <p role={announceStatus ? 'status' : undefined} className={`mt-2 text-sm ${error ? 'text-app-warning' : 'text-app-muted'}`}>{status}</p>}
      {view && <div className="mt-3 space-y-2">
        <p className="text-xs text-app-muted">
          Consulta del {formatDelayDate(view.end)} · Període {formatDelayTime(view.start)}–{formatDelayTime(view.end)} (hora de Barcelona)
          <br />{filterLabels.join(' · ')} · Intervals de {bucket} min
        </p>
        {latestBucket ? <>
          <p className="text-xs text-app-muted">
            Resum de les dades rebudes · {differentIntervals ? 'Últims intervals amb dades' :
              `Últim interval amb dades · ${formatDelayInterval(latestBucket.time, view.bucket, view.end)}`}
          </p>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {delayMetricKeys.map((metric) => {
              const point = view.latest[metric]
              return <div key={metric}>
                <dt className="text-xs text-app-muted">
                  {delayMetrics[metric].label}
                  {differentIntervals && point && ` · ${formatDelayInterval(point.time, view.bucket, view.end)}`}
                </dt>
                <dd className="font-semibold tabular-nums" style={{ color: delayMetrics[metric].color }}>
                  {formatDelayMinutes(point?.[metric] ?? null)}
                </dd>
              </div>
            })}
          </dl>
        </> : null}
        {visibleMetrics.filter((metric) => !view.latest[metric]).map((metric) => (
          <p key={metric} role="status" className="text-sm text-app-muted">{delayMetrics[metric].label} sense dades per als filtres i el període seleccionats.</p>
        ))}
        {visibleMetrics.some((metric) => view.latest[metric]) && (
          <Suspense fallback={<p role="status">Carregant el gràfic…</p>}>
            <DelayChart buckets={view.buckets} end={view.end} bucket={view.bucket} visible={visibleMetrics} />
          </Suspense>
        )}
        <p className="text-xs text-app-muted">
          El retard mitjà resumeix les dades de cada interval.{!line && ' Si hi ha diverses línies, és la mitjana de les seves mitjanes.'}
          {' '}El retard màxim és el valor més alt registrat dins de l’interval. Els valors negatius indiquen avançaments.
        </p>
      </div>}
    </>
  )
}
