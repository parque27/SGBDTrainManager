import type { Selection } from '../../types/filters'

interface SelectionActionsProps<T> {
  selection: Selection<T>
  onChange: (selection: Selection<T>) => void
  all: 'tots' | 'totes'
  subject: string
}

const buttonClass = 'rounded border border-app-border px-2 py-1 text-app-text hover:bg-app-surface disabled:text-app-muted disabled:opacity-60 disabled:hover:bg-transparent'

export default function SelectionActions<T>({
  selection, onChange, all, subject,
}: SelectionActionsProps<T>) {
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      <button
        type="button"
        className={buttonClass}
        aria-label={`Selecciona ${all} ${subject}`}
        disabled={selection === null}
        onClick={() => onChange(null)}
      >
        Selecciona {all}
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label={`Desmarca ${all} ${subject}`}
        disabled={selection?.size === 0}
        onClick={() => onChange(new Set<T>())}
      >
        Desmarca {all}
      </button>
    </div>
  )
}
