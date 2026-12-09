import { ChevronDown, TrainFront } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { ColorTheme } from '../../hooks/useTheme'
import { mapColors } from './mapTheme'
import { neutralTrainColor } from './trainGeoJson'
import { trainOutlineColor } from './trainSymbols'

export default function MapLegend({ theme }: { theme: ColorTheme }) {
  const colors = mapColors[theme]
  const train = <TrainFront size={17} fill={neutralTrainColor} color={trainOutlineColor} aria-hidden="true" />
  return (
    <details className="map-card map-legend group w-max max-w-full text-xs">
      <summary className="touch-target flex list-none items-center gap-2 rounded-xl px-2.5 py-2 font-semibold text-app-text">
        Llegenda <ChevronDown size={14} className="group-open:rotate-180" aria-hidden="true" />
      </summary>
      <ul className="map-legend-items grid gap-2 border-t border-app-border px-2.5 py-2.5 text-app-muted" style={{
        '--rail': colors.track, '--station': colors.station, '--station-edge': colors.stationBorder,
        '--selected': colors.selection,
      } as CSSProperties}>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="grid size-5 place-items-center">{train}</span><span>Tren · color de la línia</span></li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="grid size-5 place-items-center"><span className="size-2.5 rounded-full border-2 border-[var(--station-edge)] bg-[var(--station)]" /></span><span>Estació</span></li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="grid size-5 place-items-center"><span className="w-4 border-t-2 border-[var(--rail)]" /></span><span>Via ferroviària</span></li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="grid size-5 place-items-center rounded-full border-2 border-[var(--selected)]">{train}</span><span>Tren seleccionat</span></li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="grid size-5 place-items-center"><span className="w-4 border-t-2 border-dashed border-[var(--rail)]" /></span><span>Estela</span></li>
      </ul>
    </details>
  )
}
