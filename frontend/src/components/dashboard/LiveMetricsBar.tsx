import type { LiveMetricsData } from '../../hooks/useLiveMetrics'

interface Props {
  data: LiveMetricsData
  connected: boolean
}

function MiniBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="w-16 h-1.5 rounded-full bg-gray-700 overflow-hidden">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%`, backgroundColor: color }}
      />
    </div>
  )
}

export function LiveMetricsBar({ data, connected }: Props) {
  const clusterEntries = Object.entries(data)

  return (
    <div
      className="flex items-center gap-4 px-4 py-2 rounded-lg text-xs overflow-x-auto flex-wrap"
      style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a' }}
    >
      {/* Indicateur connexion */}
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <span
          className={`w-2 h-2 rounded-full flex-shrink-0 ${connected ? 'animate-pulse bg-emerald-400' : 'bg-red-500'}`}
        />
        <span className={connected ? 'text-emerald-400' : 'text-gray-500'}>
          {connected ? 'Live' : 'Métriques hors-ligne'}
        </span>
      </div>

      {connected && clusterEntries.length === 0 && (
        <span className="text-gray-600">En attente de données…</span>
      )}

      {clusterEntries.map(([clusterId, metrics]) => {
        const totalCpu    = metrics.nodes.reduce((s, n) => s + n.cpu, 0)
        const totalMaxCpu = metrics.nodes.reduce((s, n) => s + n.maxcpu, 0)
        const totalMem    = metrics.nodes.reduce((s, n) => s + n.mem, 0)
        const totalMaxMem = metrics.nodes.reduce((s, n) => s + n.maxmem, 0)

        const cpuPct = totalMaxCpu > 0 ? (totalCpu / totalMaxCpu) * 100 : 0
        const memPct = totalMaxMem > 0 ? (totalMem / totalMaxMem) * 100 : 0

        const cpuColor = cpuPct > 80 ? '#f87171' : cpuPct > 60 ? '#fbbf24' : '#34d399'
        const memColor = memPct > 80 ? '#f87171' : memPct > 60 ? '#fbbf24' : '#60a5fa'

        return (
          <div key={clusterId} className="flex items-center gap-2 flex-shrink-0"
               style={{ borderLeft: '1px solid #2a2a4a', paddingLeft: '1rem' }}>
            <span className="text-gray-400 font-medium">{clusterId}</span>
            <span className="text-gray-500">|</span>

            <span className="text-gray-400">CPU</span>
            <span style={{ color: cpuColor }} className="font-mono">{cpuPct.toFixed(0)}%</span>
            <MiniBar pct={cpuPct} color={cpuColor} />

            <span className="text-gray-500 ml-1">|</span>
            <span className="text-gray-400">RAM</span>
            <span style={{ color: memColor }} className="font-mono">{memPct.toFixed(0)}%</span>
            <MiniBar pct={memPct} color={memColor} />
          </div>
        )
      })}
    </div>
  )
}
