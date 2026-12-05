import { normalizeRouteColor } from '../../utils/routeColor'

export default function TrainLineBadge({ line, color }: { line?: string | null; color?: string | null }) {
  const routeColor = normalizeRouteColor(color) ?? '#94a3b8'
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-app-border bg-app-surface px-2 py-0.5 text-xs font-semibold">
      <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-sm ring-1 ring-app-text/35" style={{ backgroundColor: routeColor }} />
      <span className="[overflow-wrap:anywhere]">{line || 'Línia desconeguda'}</span>
    </span>
  )
}
