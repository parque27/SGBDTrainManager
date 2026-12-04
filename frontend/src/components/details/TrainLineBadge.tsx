import { normalizeRouteColor } from '../../utils/routeColor'

export default function TrainLineBadge({ line, color }: { line?: string | null; color?: string | null }) {
  const routeColor = normalizeRouteColor(color) ?? '#94a3b8'
  return (
    <span className="shrink-0 rounded border border-app-border px-2 py-0.5 text-xs font-semibold">
      <span className="mr-1.5 inline-block size-2 rounded-full" style={{ backgroundColor: routeColor }} />
      {line || 'Línia desconeguda'}
    </span>
  )
}
