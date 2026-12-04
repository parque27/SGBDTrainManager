import {
  TrainFront,
  Clock3,
  Radio,
  PanelLeft,
} from 'lucide-react'

interface HeaderProps {
  onToggleSidebar: () => void
}

export default function Header({
  onToggleSidebar,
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
      <div className="hidden items-center gap-2 rounded-full border border-app-border bg-app-bg px-3 py-1.5 text-xs text-app-muted md:flex">
        <Radio size={14} />
        Simulació no connectada
      </div>

      {/* Rellotge simulat */}
      <div className="flex items-center gap-3">
        <Clock3 size={18} className="text-app-muted" />

        <div>
          <p className="text-xs text-app-muted">
            Hora simulada
          </p>
          <p className="font-mono text-sm">
            --/--/---- --:--
          </p>
        </div>
      </div>
    </header>
  )
}