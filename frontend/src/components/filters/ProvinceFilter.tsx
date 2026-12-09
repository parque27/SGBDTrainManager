import { MapPin } from 'lucide-react'
import { provinceLabels } from '../../types/filters'
import type { Province } from '../../types/filters'

interface ProvinceFilterProps {
  province: Province | null
  onChange: (province: Province | null) => void
}

export default function ProvinceFilter({ province, onChange }: ProvinceFilterProps) {
  return (
    <section>
      <label htmlFor="province-filter" className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <MapPin size={16} className="text-app-muted" aria-hidden="true" />
        Província
      </label>
      <select
        id="province-filter"
        value={province ?? ''}
        onChange={(event) => onChange(event.target.value ? event.target.value as Province : null)}
        className="w-full rounded-lg border border-app-border bg-app-bg px-3 py-2.5 text-sm text-app-muted"
      >
        <option value="">Totes les províncies</option>
        {Object.entries(provinceLabels).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
    </section>
  )
}
