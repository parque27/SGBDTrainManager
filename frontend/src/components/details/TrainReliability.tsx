import { useId, useState } from 'react'
import { reliabilityRequestError, useTrainReliability } from '../../hooks/useTrainReliability'
import type { Reliability } from '../../types/history'
import type { Clock } from '../../types/live'
import type { Metadata } from '../../types/system'
import {
  formatReliabilityDate, formatReliabilityPercent, reliabilityPercentages, reliabilityPeriod, reliabilityStartDate,
} from '../../utils/trainReliability'

interface TrainReliabilityProps {
  trainNumber: string | null
  clock: Clock | null
  dataWindow?: Metadata['data_window']
}

function PeriodDates({ days, refDate }: { days: number; refDate: string }) {
  const start = reliabilityStartDate(refDate, days)

  return (
    <dl className="space-y-1 text-app-muted">
      <div className="flex justify-between gap-2"><dt>Dies analitzats</dt><dd>{days}</dd></div>
      <div className="flex justify-between gap-2"><dt>Data inicial</dt><dd><time dateTime={start}>{formatReliabilityDate(start)}</time></dd></div>
      <div className="flex justify-between gap-2"><dt>Data de referència</dt><dd><time dateTime={refDate}>{formatReliabilityDate(refDate)}</time></dd></div>
    </dl>
  )
}

function ReliabilityResult({ data }: { data: Reliability }) {
  const percentages = reliabilityPercentages(data)

  return (
    <div role="status" className="space-y-2">
      {percentages ? (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <div className="text-app-success">
              <dt>Puntualitat</dt>
              <dd className="text-lg font-semibold">{formatReliabilityPercent(percentages.punctual)}</dd>
            </div>
            <div className="text-app-warning">
              <dt>Amb retard</dt>
              <dd className="text-lg font-semibold">{formatReliabilityPercent(percentages.delayed)}</dd>
            </div>
          </dl>
          <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-app-surface">
            <div className="bg-app-success" style={{ width: `${percentages.punctual}%` }} />
            <div className="bg-app-warning" style={{ width: `${percentages.delayed}%` }} />
          </div>
        </>
      ) : <p className="text-app-muted">No hi ha prou dades històriques per a aquest període</p>}
      <dl className="space-y-1">
        <div className="flex justify-between gap-2"><dt>Viatges analitzats</dt><dd>{data.viatges}</dd></div>
        {data.viatges > 0 && (
          <>
            <div className="flex justify-between gap-2"><dt>Viatges amb retard</dt><dd>{data.viatges_amb_retard}</dd></div>
            <div className="flex justify-between gap-2"><dt>Viatges puntuals</dt><dd>{data.viatges - data.viatges_amb_retard}</dd></div>
          </>
        )}
      </dl>
    </div>
  )
}

export default function TrainReliability({ trainNumber, clock, dataWindow }: TrainReliabilityProps) {
  const [expanded, setExpanded] = useState(false)
  const [preferredDays, setPreferredDays] = useState(4)
  const selectId = useId()
  const period = reliabilityPeriod(clock, dataWindow, preferredDays)
  const { data, retained, error, waiting, retry } = useTrainReliability(
    trainNumber, period?.days ?? 0, period?.refDate ?? null, expanded,
  )

  return (
    <details className="border-t border-app-border pt-3 text-sm" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="touch-target cursor-pointer content-center font-semibold">Fiabilitat històrica</summary>
      {expanded && (
        <div className="mt-3 space-y-3">
          {!trainNumber ? (
            <div className="space-y-1">
              <p>Fiabilitat no disponible per a aquest tren</p>
              <p className="text-app-muted">Les dades històriques de fiabilitat només estan disponibles per als trens RENFE amb número comercial.</p>
            </div>
          ) : !period ? (
            <>
              {retained?.ref_date ? (
                <>
                  <p role="status" className="text-app-warning">No es pot confirmar el dia simulat. Es mostra l’última consulta conservada.</p>
                  <PeriodDates days={retained.dies_analitzats} refDate={retained.ref_date} />
                  <ReliabilityResult data={retained} />
                </>
              ) : <p role="status" className="text-app-muted">Esperant que es confirmi el dia simulat.</p>}
            </>
          ) : period.availableDays === 0 ? (
            <p role="status" className="text-app-muted">És el primer dia de la simulació. Encara no hi ha dies anteriors per consultar.</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={selectId}>Període</label>
                <select
                  id={selectId}
                  className="rounded border border-app-border bg-app-surface px-2 py-1 text-app-text"
                  value={period.days}
                  onChange={(event) => setPreferredDays(Number(event.target.value))}
                >
                  {Array.from({ length: period.availableDays }, (_, index) => index + 1).map((days) => (
                    <option key={days} value={days}>{days} {days === 1 ? 'dia' : 'dies'}</option>
                  ))}
                </select>
              </div>
              <PeriodDates days={period.days} refDate={period.refDate} />
              {data ? <ReliabilityResult data={data} /> : error ? (
                <div className="space-y-2">
                  <p role="status" className="text-app-warning">{reliabilityRequestError(error)}</p>
                  {waiting && <p className="text-app-muted">Podràs reintentar la consulta quan s’acabi l’espera.</p>}
                  <button type="button" className="underline disabled:text-app-muted" disabled={waiting} onClick={retry}>
                    Reintentar la consulta
                  </button>
                </div>
              ) : (
                <p role="status" className="text-app-muted">
                  {waiting ? 'Esperant abans de tornar a consultar…' : 'Carregant la fiabilitat històrica…'}
                </p>
              )}
            </>
          )}
          {trainNumber && (
            <p className="text-xs text-app-muted">
              Un viatge compta com a retard si l’últim retard registrat supera els cinc minuts. Els percentatges són freqüències històriques dels viatges amb dades vàlides del mateix número comercial.
            </p>
          )}
        </div>
      )}
    </details>
  )
}
