import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-react'
import type { ReactNode } from 'react'

export interface PanelControls {
  expanded: boolean
  maximized: boolean
  covered: boolean
  onToggleExpanded: () => void
  onToggleMaximized: () => void
}

export default function PanelHeading({
  id, label, icon, count, expanded, maximized, onToggleExpanded, onToggleMaximized,
}: PanelControls & { id: string; label: string; icon: ReactNode; count?: ReactNode }) {
  const Chevron = expanded ? ChevronDown : ChevronUp
  const SizeIcon = maximized ? Minimize2 : Maximize2
  const sizeLabel = `${maximized ? 'Restaurar' : 'Maximitzar'} ${label.toLocaleLowerCase('ca')}`
  return (
    <div className="flex shrink-0 items-center gap-1 px-2 py-1">
      <h2 id={`${id}-title`} className="min-w-0 flex-1">
        <button id={`${id}-toggle`} type="button" onClick={onToggleExpanded}
          aria-expanded={expanded} aria-controls={`${id}-content`} disabled={maximized}
          className="touch-target flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold text-app-text not-disabled:hover:bg-app-surface">
          {icon} {label} {count}
          {!maximized && <Chevron aria-hidden="true" size={16} className="ml-auto shrink-0 text-app-muted" />}
        </button>
      </h2>
      <button id={`${id}-size`} type="button" onClick={(event) => {
        event.currentTarget.focus()
        onToggleMaximized()
      }}
        className="icon-control touch-target size-8" aria-label={sizeLabel} title={sizeLabel} aria-controls={`${id}-content`} aria-expanded={maximized}>
        <SizeIcon size={15} aria-hidden="true" />
      </button>
    </div>
  )
}
