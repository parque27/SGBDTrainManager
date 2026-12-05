import { TrainFront } from 'lucide-react'
import { serviceLabels, services } from '../../types/filters'
import type { Selection } from '../../types/filters'
import { isSelected, updateSelection } from '../../utils/trainFilters'
import SelectionActions from './SelectionActions'

interface ServiceFilterProps {
  selection: Selection<string>
  onChange: (selection: Selection<string>) => void
}

export default function ServiceFilter({ selection, onChange }: ServiceFilterProps) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <TrainFront size={16} className="text-app-muted" aria-hidden="true" />
        Servei
      </legend>
      <SelectionActions
        selection={selection}
        onChange={onChange}
        all="tots"
        subject="els serveis"
      />
      {services.map((service) => (
        <label key={service} className="touch-target flex cursor-pointer items-center gap-3 text-sm text-app-muted">
          <input
            type="checkbox"
            checked={isSelected(selection, service)}
            onChange={(event) => onChange(updateSelection(selection, services, [service], event.target.checked))}
            className="h-4 w-4 accent-app-accent"
          />
          {serviceLabels[service]}
        </label>
      ))}
    </fieldset>
  )
}
