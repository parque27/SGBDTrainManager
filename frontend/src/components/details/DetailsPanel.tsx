import { Info, X } from 'lucide-react'

interface DetailsPanelProps {
  onClose: () => void
}

export default function DetailsPanel({
  onClose,
}: DetailsPanelProps) {
  return (
    <aside className="absolute right-14 top-4 z-20 w-80 max-w-[85%] overflow-hidden rounded-xl border border-app-border bg-app-panel shadow-xl">

      <div className="flex items-center justify-between border-b border-app-border p-4">
        <div className="flex items-center gap-2">
          <Info size={18} className="text-app-accent" />
          <h2 className="font-semibold">Informació</h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Tancar informació"
          className="rounded p-1 text-app-muted hover:bg-app-surface"
        >
          <X size={20} />
        </button>
      </div>

      <div className="p-6 text-center">
        <Info
          size={36}
          className="mx-auto mb-4 text-app-muted"
        />

        <h3 className="mb-2 text-sm font-medium">
          Cap element seleccionat
        </h3>

        <p className="text-sm text-app-muted">
          Selecciona un tren o una estació al mapa
          per consultar-ne la informació.
        </p>
      </div>
    </aside>
  )
}