import { TrainFront } from 'lucide-react'

function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
      <div className="flex flex-col items-center gap-4">
        <TrainFront
          size={64}
          className="text-blue-400"
        />

        <h1 className="text-4xl font-bold">
          OCEMT
        </h1>

        <p className="text-lg text-slate-400">
          Train Manager
        </p>

        <div className="rounded-full bg-emerald-500/10 px-4 py-2 text-sm text-emerald-400">
          Frontend initialized
        </div>
      </div>
    </main>
  )
}

export default App