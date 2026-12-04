import {
  TrainFront,
  Clock3,
  Radio,
  PanelLeft,
} from 'lucide-react'
import type { Clock } from '../../types/live'

interface HeaderProps {
  onToggleSidebar: () => void
  sidebarOpen: boolean
  connected: boolean
  connectionLabel: string
  clock: Clock | null
}

const simulatedDate = new Intl.DateTimeFormat('ca-ES', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Madrid',
})

const speedFormat = new Intl.NumberFormat('ca-ES')
const statusLabels = { playing: 'En reproducció', paused: 'En pausa', finished: 'Finalitzada' }

export default function Header({
  onToggleSidebar,
  sidebarOpen,
  connected,
  connectionLabel,
  clock,
}: HeaderProps) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-app-border bg-app-panel px-4">

      {/* Identitat de l'aplicació */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="rounded-md p-2 text-app-muted hover:bg-app-surface hover:text-white"
          aria-label="Mostrar o ocultar filtres"
          aria-expanded={sidebarOpen}
          aria-controls="dashboard-filters"
        >
          <PanelLeft size={20} />
        </button>

        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-sky-500/10 p-2.5">
            <TrainFront
              size={24}
              className="text-app-accent"
            />
          </div>

          <div>
            <h1 className="text-lg font-bold tracking-wide">
              OCEMT
            </h1>
            <p className="text-xs text-app-muted">
              Train Manager
            </p>
          </div>
        </div>
      </div>

      {/* Estat de la simulació */}
      <div role="status" className="flex items-center gap-2 text-xs text-app-muted md:rounded-full md:border md:border-app-border md:bg-app-bg md:px-3 md:py-1.5">
        <Radio size={14} className={connected ? 'text-emerald-400' : 'text-app-muted'} aria-hidden="true" />
        <span className="sr-only md:not-sr-only">{connectionLabel}</span>
      </div>

      {/* Rellotge simulat */}
      <div className="flex items-center gap-3">
        <Clock3 size={18} className="hidden text-app-muted sm:block" />

        <div>
          <p className="text-xs text-app-muted">
            {clock
              ? `${statusLabels[clock.status]} · ×${speedFormat.format(clock.speed)}`
              : 'Hora simulada'}
          </p>
          <p className="font-mono text-sm">
            {clock ? (
              <time dateTime={clock.simulated_at} title="Hora simulada · Europe/Madrid">
                {simulatedDate.format(new Date(clock.simulated_at))}
              </time>
            ) : '—'}
          </p>
        </div>
      </div>
    </header>
  )
}
