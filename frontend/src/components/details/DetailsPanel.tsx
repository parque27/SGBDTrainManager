import { Crosshair, Info, Maximize2, Minimize2, X } from 'lucide-react'
import { Children } from 'react'
import type { ReactNode } from 'react'

interface DetailsPanelProps {
  title: string
  icon?: typeof Info
  onClose: () => void
  expanded: boolean
  onToggleExpanded: () => void
  children?: ReactNode
}

export default function DetailsPanel({ title, icon: Icon = Info, onClose, expanded, onToggleExpanded, children }: DetailsPanelProps) {
  const SizeIcon = expanded ? Minimize2 : Maximize2
  return (
    <aside aria-labelledby="details-title" className="details-panel map-card absolute top-3 right-14 z-20 flex h-fit max-h-[calc(100%-3rem)] w-88 max-w-[calc(100%-4rem)] flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-app-border bg-app-surface/60 px-3 py-2">
        <div className="flex items-center gap-2">
          <Icon size={18} aria-hidden="true" className="shrink-0 text-app-accent" />
          <h2 id="details-title" tabIndex={-1} className="text-sm font-semibold">{title}</h2>
        </div>
        <div className="flex shrink-0 gap-1">
          <button id="details-size" type="button" onClick={onToggleExpanded}
            aria-label={expanded ? 'Restaurar informació' : 'Ampliar informació'}
            aria-expanded={expanded} aria-controls="details-content"
            className="icon-control touch-target md:hidden">
            <SizeIcon size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={onClose} aria-label="Tancar informació" title="Tancar informació"
            className="icon-control touch-target size-8">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div id="details-content" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 [overflow-wrap:anywhere]">
        {Children.toArray(children).length ? children : <p className="text-sm text-app-muted">Selecciona un tren o una estació al mapa, o fes servir El meu tren.</p>}
      </div>
    </aside>
  )
}

interface TrainControlsProps {
  canLocate: boolean
  canShowTrail: boolean
  following: boolean
  showTrail: boolean
  trailStatus: string
  trailError: boolean
  onCenter: () => void
  onFollow: (value: boolean) => void
  onShowTrail: (value: boolean) => void
}

export function TrainControls({
  canLocate, canShowTrail, following, showTrail, trailStatus, trailError, onCenter, onFollow, onShowTrail,
}: TrainControlsProps) {
  return (
    <div className="space-y-2 border-t border-app-border pt-3 text-sm">
      <button
        type="button"
        disabled={!canLocate}
        onClick={onCenter}
        className="touch-target flex items-center gap-2 rounded-lg border border-app-border px-3 py-1.5 hover:bg-app-surface disabled:opacity-50"
      >
        <Crosshair size={16} aria-hidden="true" /> Centrar tren
      </button>
      <label className="touch-target flex items-center gap-2">
        <input type="checkbox" checked={following} disabled={!canLocate} onChange={(event) => onFollow(event.target.checked)} />
        Seguir tren automàticament
      </label>
      <label className="touch-target flex items-center gap-2">
        <input type="checkbox" checked={showTrail} disabled={!canShowTrail && !showTrail}
          aria-describedby="train-trail-description" onChange={(event) => onShowTrail(event.target.checked)} />
        Mostrar estela
      </label>
      <p id="train-trail-description" className="text-xs text-app-muted">
        L’estela uneix les posicions enregistrades dels darrers 30 minuts i pot no coincidir exactament amb les vies.
      </p>
      {showTrail && (
        <p role="status" className={`min-h-8 text-xs ${trailError ? 'text-app-warning' : 'text-app-muted'}`}>
          {trailStatus}
        </p>
      )}
    </div>
  )
}
