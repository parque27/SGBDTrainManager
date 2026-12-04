import {
  Search,
  SlidersHorizontal,
  TrainFront,
  MapPin,
  Route,
  Layers,
  Construction,
} from 'lucide-react'

export default function Sidebar() {
  return (
    <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-app-border bg-app-panel">

      <div className="flex items-center gap-2 border-b border-app-border px-4 py-4">
        <SlidersHorizontal
          size={18}
          className="text-app-accent"
        />
        <h2 className="font-semibold">
          Cerca i filtres
        </h2>
      </div>

      <div className="space-y-6 p-4">

        {/* CU01 - El meu tren */}
        <section>
          <h3 className="mb-3 text-sm font-semibold">
            El meu tren
          </h3>

          <div className="flex items-center gap-2 rounded-lg border border-app-border bg-app-bg px-3 py-2.5">
            <Search size={16} className="text-app-muted" />

            <input
              type="search"
              placeholder="Cercar tren o estació..."
              aria-label="Cercar tren o estació"
              disabled
              className="w-full bg-transparent text-sm outline-none placeholder:text-app-muted"
            />
          </div>
        </section>

        {/* CU03 - Servei */}
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <TrainFront size={16} className="text-app-muted" />
            Servei
          </h3>

          <div className="space-y-3">
            {[
              'Rodalies',
              'Regionals',
              'Llarga distància',
              'FGC',
            ].map((service) => (
              <label
                key={service}
                className="flex items-center gap-3 text-sm text-app-muted"
              >
                <input
                  type="checkbox"
                  defaultChecked
                  disabled
                  className="h-4 w-4 accent-sky-500"
                />
                {service}
              </label>
            ))}
          </div>
        </section>

        {/* CU04 - Província */}
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <MapPin size={16} className="text-app-muted" />
            Província
          </h3>

          <select
            disabled
            aria-label="Província"
            className="w-full rounded-lg border border-app-border bg-app-bg px-3 py-2.5 text-sm text-app-muted"
          >
            <option>Totes les províncies</option>
            <option>Barcelona</option>
            <option>Girona</option>
            <option>Lleida</option>
            <option>Tarragona</option>
          </select>
        </section>

        {/* CU05 - Rutes */}
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Route size={16} className="text-app-muted" />
            Línies ferroviàries
          </h3>

          <div className="rounded-lg border border-dashed border-app-border p-3 text-xs text-app-muted">
            Les línies es carregaran des del servidor.
          </div>
        </section>

        {/* CU07 i CU09 - Capes */}
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Layers size={16} className="text-app-muted" />
            Capes del mapa
          </h3>

          <div className="space-y-3">
            {[
              'Vies ferroviàries',
              'Estacions',
              'Incidències',
            ].map((layer) => (
              <label
                key={layer}
                className="flex items-center justify-between text-sm text-app-muted"
              >
                {layer}
                <input
                  type="checkbox"
                  disabled
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
            ))}
          </div>
        </section>
      </div>

      <div className="mt-auto border-t border-app-border p-4">
        <div className="flex items-center gap-2 text-xs text-app-muted">
          <Construction size={14} />
          En desenvolupament
        </div>
      </div>
    </aside>
  )
}