import { serviceLabels, provinceLabels } from '../../types/filters'
import type { Province, Service } from '../../types/filters'
import type { LiveTrainDetail } from '../../types/live'
import type { ObservedTrain } from '../../utils/trainIdentity'
import { formatDelay, formatMovement, formatOperator, formatSpeed, formatTrainTime, unavailable } from '../../utils/trainPresentation'
import TrainLineBadge from './TrainLineBadge'

export function LastTrainObservation({ train }: { train: ObservedTrain }) {
  const { line, color, operator, headsign, train_number, time } = train
  return (
    <section aria-label="Última informació coneguda" className="space-y-2 text-sm">
      <p className="text-xs text-app-muted">Última informació coneguda</p>
      <div className="flex flex-wrap items-center gap-2 font-semibold">
        {line && <TrainLineBadge line={line} color={color} />}
        {operator && <span>{formatOperator(operator)}</span>}
        {train_number?.trim() && <span>Tren {train_number}</span>}
        {!line && !operator && !headsign && !train_number?.trim() && <span className="break-all">{train.train_id}</span>}
      </div>
      {headsign && <p>Destinació · <strong>{headsign}</strong></p>}
      <p className="text-app-muted">Última observació · <time dateTime={time}>{formatTrainTime(time)}</time></p>
      <details className="text-xs">
        <summary className="cursor-pointer text-app-muted">Identificadors</summary>
        <dl className="mt-2 space-y-2">
          <div><dt className="text-app-muted">ID del tren</dt><dd className="break-all">{train.train_id}</dd></div>
          <div><dt className="text-app-muted">ID del viatge</dt><dd className="break-all">{train.trip_id}</dd></div>
        </dl>
      </details>
    </section>
  )
}

export default function TrainDetails({ train, updating, offline }: { train: LiveTrainDetail; updating: boolean; offline: boolean }) {
  const service = serviceLabels[train.service as Service] ?? unavailable
  const province = provinceLabels[train.province as Province] ?? unavailable
  const fields = [
    ['Operador', formatOperator(train.operator)],
    ['Servei', service],
    ['Velocitat', formatSpeed(train.speed_kmh)],
    ['Estat', formatMovement(train.movement)],
    ['Estació actual', train.movement === 'stopped_station' ? train.station_name || unavailable : unavailable],
    ['Pròxima estació', train.next_station_name || unavailable],
    ['Província', province],
    ['Minut de les dades', formatTrainTime(train.time)],
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <TrainLineBadge line={train.line} color={train.color} />
        {train.train_number && <span className="text-sm font-medium">Tren {train.train_number}</span>}
      </div>
      <p className="text-base font-semibold">{train.headsign || 'Destinació no disponible'}</p>
      <div className="flex items-center justify-between rounded-lg border border-app-border bg-app-surface px-2.5 py-1.5 text-sm">
        <span className="text-app-muted">Retard</span>
        <strong className={`tabular-nums ${(train.delay_s ?? 0) > 0 ? 'text-app-warning' : ''}`}>{formatDelay(train.delay_s)}</strong>
      </div>
      <dl className="divide-y divide-app-border/60 text-sm">
        {fields.map(([label, value]) => (
          <div key={label} className="grid grid-cols-2 gap-3 py-1.5">
            <dt className="text-app-muted">{label === 'Minut de les dades' && updating ? 'Minut · actualitzant…'
            : label === 'Minut de les dades' && offline ? 'Minut · últimes dades' : label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <details className="border-t border-app-border pt-2 text-xs">
        <summary className="cursor-pointer text-app-muted">Identificadors</summary>
        <dl className="mt-2 space-y-2">
          <div><dt className="text-app-muted">ID del tren</dt><dd className="break-all">{train.train_id}</dd></div>
          <div><dt className="text-app-muted">ID del viatge</dt><dd className="break-all">{train.trip_id ?? unavailable}</dd></div>
        </dl>
      </details>
    </>
  )
}
