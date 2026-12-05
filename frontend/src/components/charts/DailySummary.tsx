import { CalendarRange, Timer, TrainFront, TriangleAlert } from 'lucide-react'
import { getStatsToday } from '../../api/stats'
import { useStatsSnapshot } from '../../hooks/useStatsSnapshot'
import { delayedShare, formatStatsCount } from '../../utils/statsPresentation'
import { validToday } from '../../utils/statsSnapshot'
import { StatsStatus } from './StatsStatus'

export default function DailySummary({ active, enabled, suspended, simulatedAt, epoch, maximized }: {
  maximized: boolean
  active: boolean
  enabled: boolean
  suspended: boolean
  simulatedAt: string | null
  epoch: number
}) {
  const result = useStatsSnapshot(active, simulatedAt, epoch, getStatsToday, validToday, suspended)
  if (!enabled) return null
  const { data } = result
  const share = data && delayedShare(data)
  return (
    <div className={maximized ? 'daily-summary-max' : 'space-y-2'}>
      <p className="text-sm text-app-muted">Tota la xarxa monitorada</p>
      <StatsStatus connected={Boolean(simulatedAt)} {...result} />
      {data && <>
        <dl className="daily-summary-cards grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { Icon: TrainFront, label: 'Trens en circulació', value: formatStatsCount(data.trains_now) },
            { Icon: Timer, label: 'Retard ≥ 15 min', value: formatStatsCount(data.over_15_min_now),
              detail: share?.percent && `${share.percent} dels trens en circulació` },
            { Icon: CalendarRange, label: 'Trens diferents registrats avui', value: formatStatsCount(data.distinct_trains_today, true) },
            { Icon: TriangleAlert, label: 'Incidències actives', value: formatStatsCount(data.active_incidents) },
          ].map(({ Icon, label, value, detail }) => (
            <div key={label} className="rounded-xl border border-app-border bg-app-surface/70 px-3 py-2.5">
              <dt className="flex items-center gap-2 text-xs text-app-muted"><Icon size={15} aria-hidden="true" className="shrink-0 text-app-accent" />{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
              {detail && !maximized && <dd className="text-xs text-app-muted">{detail}</dd>}
            </div>
          ))}
        </dl>
        {maximized && share?.fraction != null && share.remaining != null && (
          <section aria-labelledby="daily-delay-share" className="daily-delay-share space-y-3 rounded-xl border border-app-border bg-app-surface/50">
            <h3 id="daily-delay-share" className="text-sm font-semibold">Proporció de trens amb retard ≥ 15 minuts</h3>
            <p className="text-3xl font-semibold tabular-nums text-app-warning">{share.percent}</p>
            <div aria-hidden="true" className="flex h-4 overflow-hidden rounded-full bg-app-control">
              <span className="bg-app-warning" style={{ width: `${share.fraction * 100}%` }} />
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs text-app-muted sm:text-sm">
              <div>
                <dt>Trens amb retard ≥ 15 minuts</dt>
                <dd className="text-lg font-semibold tabular-nums text-app-text">{formatStatsCount(data.over_15_min_now)}</dd>
              </div>
              <div>
                <dt>Resta de trens en circulació</dt>
                <dd className="text-lg font-semibold tabular-nums text-app-text">{formatStatsCount(share.remaining)}</dd>
              </div>
            </dl>
            <p className="text-xs text-app-muted">La resta pot incloure retards inferiors a 15 minuts o trens sense informació de retard.</p>
          </section>
        )}
        {share?.inconsistent && <p role="status" className="text-sm text-app-warning">
          El recompte de trens amb retard igual o superior a 15 minuts supera el total de trens en circulació.
        </p>}
        <p className="text-xs text-app-muted">
          HyperLogLog estima el nombre de trens diferents amb una estructura de memòria compacta i un error estàndard aproximat del 0,8 %.
          Si el replay arrenca o fa un salt enrere a mig dia, l’estimació comença en aquell punt.
        </p>
      </>}
    </div>
  )
}
