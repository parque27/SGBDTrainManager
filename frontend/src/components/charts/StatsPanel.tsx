import { useMemo, useState } from 'react'
import { ChartNoAxesCombined, ChevronDown, ChevronUp } from 'lucide-react'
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
import DelayChart from './DelayChart'

const operators = ['renfe', 'fgc'] as const
const periods = { day: 'Tot el dia simulat', 'three-hours': 'Últimes 3 hores', hour: 'Última hora' } as const
const bucketOptions = [1, 5, 15, 30, 60]
const selectClass = 'mt-1 block w-full min-w-0 rounded-md border border-app-border bg-app-bg px-2 py-1.5 text-sm text-app-text focus-visible:outline-app-accent disabled:opacity-60'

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

interface StatsPanelProps {
  alongsideIncidents: boolean
  simulatedAt: string | null
  cycle: number
  catalog: RouteCatalog
  onRetryCatalog: () => void
}

export default function StatsPanel({ alongsideIncidents, simulatedAt, cycle, catalog, onRetryCatalog }: StatsPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const [service, setService] = useState<Service | ''>('')
  const [operator, setOperator] = useState<StatsOperator | ''>('')
  const [lineKey, setLineKey] = useState('')
  const [period, setPeriod] = useState<DelayPeriod>('day')
  const [bucket, setBucket] = useState(15)
  const [visibleMetrics, setVisibleMetrics] = useState<readonly DelayMetric[]>(delayMetricKeys)
  const lines = useMemo(() => availableLines(catalog, service, operator), [catalog, service, operator])
  const line = lines.find(({ key }) => key === lineKey)
  const appliedOperator = operators.find((value) => value === (line?.operator ?? operator))
  const { data, error, retrying, stale } = useDelayStatistics(expanded, simulatedAt, cycle, {
    service: service || undefined, operator: appliedOperator, line: line?.name,
  }, bucket)
  const view = useMemo(() => data ? visibleDelaySeries(data, period) : null, [data, period])

  function updateFilters(nextService: Service | '', nextOperator: StatsOperator | '') {
    setService(nextService)
    setOperator(nextOperator)
    if (line && !availableLines(catalog, nextService, nextOperator).some(({ key }) => key === line.key)) setLineKey('')
  }

  function lineLabel(option: CommercialLine) {
    return `${option.name} · ${formatOperator(option.operator)}`
  }

  const latestBucket = view?.latest.average ?? view?.latest.maximum
  const differentIntervals = view?.latest.average && view.latest.maximum && view.latest.average !== view.latest.maximum
  const filterLabels = [service ? serviceLabels[service] : 'Tots els serveis',
    appliedOperator ? formatOperator(appliedOperator) : 'Tots els operadors', line?.name ?? 'Totes les línies']
  const status = !simulatedAt ? 'Esperant la connexió amb la simulació…'
    : error ? `${networkRequestError(error)}${retrying ? ' Es tornarà a provar després de l’espera.' : ''}`
    : !view ? 'Carregant les estadístiques…'
    : stale ? 'Actualitzant les dades…' : null

  return (
    <section aria-labelledby="stats-title" className={`flex shrink-0 flex-col border-t border-app-border bg-app-panel ${alongsideIncidents ? 'max-h-[37dvh]' : 'max-h-[48dvh]'}`}>
      <h2 id="stats-title" className="shrink-0">
        <button
          type="button" onClick={() => setExpanded((open) => !open)} aria-expanded={expanded} aria-controls="stats-content"
          className="flex w-full items-center justify-between gap-3 px-4 py-3 hover:bg-app-surface"
        >
          <span className="flex items-center gap-3 text-left text-sm font-semibold">
            <ChartNoAxesCombined size={18} className="shrink-0 text-app-accent" />
            Estadístiques i evolució dels retards
          </span>
          {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </h2>
      <div id="stats-content" hidden={!expanded} className="min-h-0 overflow-auto border-t border-app-border px-4 py-3">
        {expanded && <>
          <div className="grid grid-cols-2 gap-3 text-xs text-app-muted lg:grid-cols-5">
            <label>Servei
              <select className={selectClass} value={service} onChange={(event) => {
                const next = event.target.value as Service | ''
                updateFilters(next, next && operator && operator !== serviceOperator(next) ? '' : operator)
              }}>
                <option value="">Tots els serveis</option>
                {services.map((value) => <option key={value} value={value}>{serviceLabels[value]}</option>)}
              </select>
            </label>
            <label>Operador
              <select className={selectClass} value={operator} onChange={(event) => {
                const next = event.target.value as StatsOperator | ''
                updateFilters(next && service && next !== serviceOperator(service) ? '' : service, next)
              }}>
                <option value="">Tots els operadors</option>
                {operators.map((value) => <option key={value} value={value}>{formatOperator(value)}</option>)}
              </select>
            </label>
            <label>Línia
              <select className={selectClass} value={line?.key ?? ''} disabled={catalog.status !== 'ready'}
                onChange={(event) => setLineKey(event.target.value)}>
                <option value="">Totes les línies</option>
                {lines.map((option) => <option key={option.key} value={option.key}>{lineLabel(option)}</option>)}
              </select>
            </label>
            <label>Període visible
              <select className={selectClass} value={period} onChange={(event) => setPeriod(event.target.value as DelayPeriod)}>
                {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Agrupació
              <select className={selectClass} value={bucket} onChange={(event) => setBucket(Number(event.target.value))}>
                {bucketOptions.map((value) => <option key={value} value={value}>{value} {value === 1 ? 'minut' : 'minuts'}</option>)}
              </select>
            </label>
          </div>
          <div role="group" aria-label="Sèries visibles" className="mt-3 flex flex-wrap gap-2 text-xs">
            {delayMetricKeys.map((metric) => (
              <button type="button" key={metric} aria-pressed={visibleMetrics.includes(metric)}
                disabled={visibleMetrics.length === 1 && visibleMetrics.includes(metric)}
                className="rounded-md border border-app-border px-2.5 py-1 text-app-muted hover:bg-app-surface aria-pressed:bg-app-surface aria-pressed:text-app-text"
                onClick={() => setVisibleMetrics((visible) => toggleDelayMetric(visible, metric))}>
                {delayMetrics[metric].label}
              </button>
            ))}
          </div>
          {catalog.status === 'loading' && <p className="mt-2 text-xs text-app-muted">Carregant el catàleg de línies…</p>}
          {catalog.status === 'error' && <button type="button" className="mt-2 text-xs text-amber-300 underline"
            onClick={onRetryCatalog}>Reintentar la càrrega del catàleg de línies</button>}
          {status && <p role="status" className={`mt-2 text-sm ${error ? 'text-amber-300' : 'text-app-muted'}`}>{status}</p>}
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
              <DelayChart buckets={view.buckets} end={view.end} bucket={view.bucket} visible={visibleMetrics} />
            )}
            <p className="text-xs text-app-muted">
              El retard mitjà resumeix les dades de cada interval.{!line && ' Si hi ha diverses línies, és la mitjana de les seves mitjanes.'}
              {' '}El retard màxim és el valor més alt registrat dins de l’interval. Els valors negatius indiquen avançaments.
            </p>
          </div>}
        </>}
      </div>
    </section>
  )
}
