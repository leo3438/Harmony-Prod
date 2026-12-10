import { useState } from 'react'
import { Header } from '../components/layout/Header'
import { SshTerminal } from '../components/terminal/SshTerminal'

const LAYOUTS = [1, 2, 4]

export default function MultiTerminal() {
  const [count, setCount] = useState(2)
  return (
    <div className="flex flex-col h-full">
      <Header title="Terminal multi-fenêtres" />
      <div className="flex items-center gap-2 px-4 pt-4 text-xs text-gray-400">
        Fenêtres
        {LAYOUTS.map(n => (
          <button key={n} onClick={() => setCount(n)} className="px-3 py-1.5 rounded-lg text-gray-200"
            style={{ backgroundColor: n === count ? '#4f46e5' : '#1a1a2e', border: '1px solid #2a2a4a' }}>
            {n}
          </button>
        ))}
        {count > 1 && <span>Réduire le nombre ferme les dernières fenêtres.</span>}
      </div>
      <div className={`flex-1 min-h-0 p-4 grid gap-3 ${count > 1 ? 'grid-cols-2' : ''} ${count > 2 ? 'grid-rows-2' : ''}`}>
        {Array.from({ length: count }, (_, i) => <SshTerminal key={i} />)}
      </div>
    </div>
  )
}
