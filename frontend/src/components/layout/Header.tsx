import { Clock3, Monitor, Moon, PanelLeft, Radio, Sun, TrainFront } from 'lucide-react'
import type { ThemePreference } from '../../hooks/useTheme'
import type { Clock } from '../../types/live'

interface HeaderProps {
  onToggleSidebar: () => void
  sidebarOpen: boolean
  sidebarCovered: boolean
  inert: boolean
  connected: boolean
  connectionLabel: { full: string; compact: string }
  clock: Clock | null
  preference: ThemePreference
  changePreference: (theme: ThemePreference) => void
}

const simulatedDate = new Intl.DateTimeFormat('ca-ES', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Madrid',
})

const speedFormat = new Intl.NumberFormat('ca-ES')
const statusLabels = { playing: 'En reproducció', paused: 'En pausa', finished: 'Finalitzada' }
const themeIcons = { dark: Moon, light: Sun, system: Monitor }

export default function Header({
  onToggleSidebar, sidebarOpen, sidebarCovered, inert, connected, connectionLabel, clock, preference, changePreference,
}: HeaderProps) {
  const ThemeIcon = themeIcons[preference]
  return (
    <header inert={inert} className="dashboard-header relative z-50 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-app-border bg-app-panel px-2 py-2 sm:px-4">
      <div className="header-brand flex items-center gap-2 sm:gap-3">
        <button id="filters-toggle" type="button" onClick={onToggleSidebar} disabled={sidebarCovered} className="icon-control touch-target disabled:opacity-50"
          title="Mostrar o ocultar filtres" aria-label="Mostrar o ocultar filtres"
          aria-expanded={sidebarOpen} aria-controls="dashboard-filters">
          <PanelLeft size={18} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <span className="hidden rounded-lg border border-app-accent/25 bg-app-accent/10 p-2 text-app-accent sm:block">
            <TrainFront size={21} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-base leading-tight font-bold tracking-wider">OCEMT</h1>
            <p className="hidden text-xs text-app-muted md:block">Monitoratge ferroviari</p>
          </div>
        </div>
      </div>

      <div className="header-readouts flex flex-wrap items-center gap-2 sm:gap-4">
        <div role="status" title={connectionLabel.full}
          className="header-connection flex items-center gap-1.5 rounded-full border border-app-border bg-app-bg px-2 py-1 text-xs text-app-muted sm:px-3">
          <Radio size={14} className={connected ? 'shrink-0 text-app-success' : 'shrink-0 text-app-warning'} aria-hidden="true" />
          <span className="lg:hidden">{connectionLabel.compact}</span>
          <span className="hidden lg:inline">{connectionLabel.full}</span>
        </div>
        <label className="header-theme flex items-center gap-1.5 text-app-muted">
          <ThemeIcon size={16} aria-hidden="true" className="hidden sm:block" />
          <span className="sr-only">Tema</span>
          <select value={preference} onChange={(event) => changePreference(event.target.value as ThemePreference)}
            className="touch-target rounded-md border bg-app-bg px-1.5 py-1.5 text-xs text-app-text">
            <option value="dark">Fosc</option>
            <option value="light">Clar</option>
            <option value="system">Sistema</option>
          </select>
        </label>
        <div className="header-clock flex min-w-0 items-center gap-x-2 gap-y-1 sm:border-l sm:border-app-border sm:pl-4">
          <Clock3 size={17} className="hidden shrink-0 text-app-accent sm:block" aria-hidden="true" />
          <div className="clock-readout">
            <p className="text-xs leading-tight text-app-muted">
              Simulació{clock ? ` · ×${speedFormat.format(clock.speed)} · ${statusLabels[clock.status]}` : ''}
            </p>
            <p className="text-xs font-semibold whitespace-nowrap tabular-nums sm:text-sm">
              {clock ? <time dateTime={clock.simulated_at} title="Hora simulada · Europe/Madrid">
                {simulatedDate.format(new Date(clock.simulated_at))}
              </time> : '—'}
            </p>
          </div>
        </div>
      </div>
    </header>
  )
}
