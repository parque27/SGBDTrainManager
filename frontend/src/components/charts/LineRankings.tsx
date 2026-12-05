import { useMemo, useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { getStatsLines } from '../../api/stats'
import { useStatsSnapshot } from '../../hooks/useStatsSnapshot'
import type { StatsOperator } from '../../types/stats'
import type { RouteCatalog } from '../../utils/routeCatalog'
import { formatRankedDelay, formatStatsCount, lineCatalogInfo, rankedLines, statsOperators } from '../../utils/statsPresentation'
import type { LinesSort } from '../../utils/statsPresentation'
import { validLines } from '../../utils/statsSnapshot'
import { formatOperator } from '../../utils/trainPresentation'
import TrainLineBadge from '../details/TrainLineBadge'
import { statsSelectClass, StatsStatus } from './StatsStatus'

const sortLabels = { avg_delay_s: 'Retard mitjà', max_delay_s: 'Retard màxim', trains: 'Nombre de trens' }

export default function LineRankings({ active, enabled, suspended, simulatedAt, epoch, catalog, onEvolution }: {
  active: boolean
  enabled: boolean
  suspended: boolean
  simulatedAt: string | null
  epoch: number
  catalog: RouteCatalog
  onEvolution: (line: { operator: StatsOperator; lineKey: string }) => void
}) {
  const [operator, setOperator] = useState('')
  const [order, setOrder] = useState<LinesSort>('avg_delay_s')
  const result = useStatsSnapshot(active, simulatedAt, epoch, getStatsLines, validLines, suspended)
  const { data } = result
  const rows = useMemo(() => rankedLines(data?.lines ?? [], operator, order), [data, operator, order])

  if (!enabled) return null

  return (
    <div className="ranking-layout space-y-2">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <label className="text-xs text-app-muted">Operador
          <select className={statsSelectClass} value={operator} onChange={(event) => setOperator(event.target.value)}>
            <option value="">Tots els operadors</option>
            {statsOperators.map((value) => <option key={value} value={value}>{formatOperator(value)}</option>)}
          </select>
        </label>
        <label className="text-xs text-app-muted">Ordena de major a menor per
          <select className={statsSelectClass} value={order} onChange={(event) => setOrder(event.target.value as LinesSort)}>
            {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <StatsStatus connected={Boolean(simulatedAt)} {...result} />
      {data && (rows.length === 0 ? (
        <p className="text-sm text-app-muted">
          {data.lines.length === 0 ? 'Cap línia amb dades de retard en aquest minut.'
            : 'Cap línia amb dades de retard per a l’operador seleccionat.'}
        </p>
      ) : (
        <>
          <p id="ranking-scroll-hint" className="text-xs text-app-muted md:hidden">
            Desplaça la taula horitzontalment o fes servir les fletxes amb la taula enfocada.
          </p>
          <div className="ranking-scroll overflow-auto rounded-lg border border-app-border" role="region"
            aria-label="Taula de retards per línia" aria-describedby="ranking-scroll-hint" tabIndex={0}>
            <table className="ranking-table w-full whitespace-nowrap text-left text-sm tabular-nums" aria-label="Classificació de línies">
              <thead className="border-b border-app-border text-xs text-app-muted">
                <tr>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Posició</span>#</th>
                  <th scope="col" className="px-2 py-2">Línia</th>
                  <th scope="col" className="px-2 py-2">Operador</th>
                  <th scope="col" aria-sort={order === 'trains' ? 'descending' : undefined} className="px-2 py-2 text-right">Trens amb dades</th>
                  <th scope="col" aria-sort={order === 'avg_delay_s' ? 'descending' : undefined} className="px-2 py-2 text-right">Retard mitjà</th>
                  <th scope="col" aria-sort={order === 'max_delay_s' ? 'descending' : undefined} className="px-2 py-2 text-right">Retard màxim</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Evolució</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-app-border">
                {rows.map((row, index) => {
                  const { color, evolution } = lineCatalogInfo(catalog.status === 'ready' ? catalog.routes : [], row)
                  return (
                    <tr className="even:bg-app-surface/35 hover:bg-app-surface" key={JSON.stringify([row.operator, row.line])}>
                      <td className="px-2 py-1 text-app-muted">{index + 1}</td>
                      <th scope="row" className="px-2 py-1"><TrainLineBadge line={row.line} color={color} /></th>
                      <td className="px-2 py-1">{formatOperator(row.operator)}</td>
                      <td className="px-2 py-1 text-right">{formatStatsCount(row.trains)}</td>
                      <td className="px-2 py-1 text-right">{formatRankedDelay(row.avg_delay_s)}</td>
                      <td className="px-2 py-1 text-right">{formatRankedDelay(row.max_delay_s)}</td>
                      <td className="px-2 py-1 text-right">
                        {evolution && <button type="button" onClick={() => onEvolution(evolution)}
                          className="touch-target inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-app-accent hover:bg-app-surface focus-visible:outline-app-accent"
                          aria-label={`Consulta l’evolució de ${row.line} · ${formatOperator(row.operator)}`}>
                          <ChartNoAxesCombined aria-hidden size={14} /> Evolució
                        </button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      ))}
      <p className="text-xs text-app-muted">
        La classificació només inclou trens amb dades numèriques de retard. El recompte pot diferir del nombre total de trens en circulació.
        Els valors negatius indiquen avançaments.
      </p>
    </div>
  )
}
