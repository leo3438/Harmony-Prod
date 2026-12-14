import { useClusterChoice, useNodeOf } from '../../hooks/useNodeChoice'
import { useFetch } from '../../hooks/useFetch'
import { LoadError } from '../../components/ui/LoadError'
import { useState } from 'react'
import { TrendingUp, TrendingDown, Minus, AlertTriangle } from '../../components/ui/icon'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { useAppStore } from '../../store/appStore'
import type { NodeCapacity, TrendData } from '../../api/nodes/capacity'

// ── Helpers ──────────────────────────────────────────────────────────────────

interface TrendBadgeProps { trend: TrendData }
function TrendBadge({ trend }: TrendBadgeProps) {
  if (trend.trend === 'up') {
    return (
      <span className="flex items-center gap-1 text-xs text-red-400 bg-red-900/30 px-2 py-0.5 rounded-full">
        <TrendingUp size={11} /> Montante
      </span>
    )
  }
  if (trend.trend === 'down') {
    return (
      <span className="flex items-center gap-1 text-xs text-emerald-400 bg-emerald-900/30 px-2 py-0.5 rounded-full">
        <TrendingDown size={11} /> Descendante
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1 text-xs text-gray-400 bg-gray-700/30 px-2 py-0.5 rounded-full">
      <Minus size={11} /> Stable
    </span>
  )
}

interface ResourceCardProps {
  label: string
  resource: { data: number[]; trend: TrendData }
  color: string
  timeframe: 'week' | 'month'
}

function ResourceCard({ label, resource, color, timeframe }: ResourceCardProps) {
  const { data, trend } = resource
  const chartData = data.map((v, i) => ({
    day: timeframe === 'week' ? `J-${data.length - 1 - i}` : `J-${data.length - 1 - i}`,
    value: parseFloat(v.toFixed(1)),
  }))

  const warn = trend.forecast_7d > 85

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">{label}</h3>
        <TrendBadge trend={trend} />
      </div>

      <ResponsiveContainer width="100%" height={120}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
          <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--mut)' }} />
          <YAxis tick={{ fontSize: 10, fill: 'var(--mut)' }} domain={[0, 100]} />
          <Tooltip
            contentStyle={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)', borderRadius: 4, fontSize: 12 }}
            formatter={(v: number) => [`${v}%`, label]}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            dot={false}
            strokeWidth={2}
          />
        </LineChart>
      </ResponsiveContainer>

      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-500">Actuellement</span>
        <span className="text-sm font-mono text-gray-200">{data.length ? `${data[data.length - 1].toFixed(1)}%` : ''}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          {warn && <AlertTriangle size={11} className="text-yellow-400" />}
          Prévision 7j
        </span>
        <span className={`text-sm font-mono font-semibold ${warn ? 'text-yellow-400' : 'text-gray-200'}`}>
          {data.length ? `${trend.forecast_7d.toFixed(1)}%` : ''}
        </span>
      </div>

      {warn && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-800/50 text-xs text-yellow-400">
          <AlertTriangle size={13} />
          La prévision dépasse 85 % : il faudra plus de capacité.
        </div>
      )}
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Capacity() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useClusterChoice()
  const { nodes, node, setNode, nodesError } = useNodeOf(clusterId)
  const [timeframe, setTimeframe] = useState<'week' | 'month'>('week')
  const { data: cap, error, loading } = useFetch<NodeCapacity>(
    node ? `/clusters/${clusterId}/capacity?node=${encodeURIComponent(node)}&timeframe=${timeframe}` : null)

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full">
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="flex items-center gap-3">
          <TrendingUp size={20} className="text-harmony-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Capacity Planning</h1>
        </div>
        <div className="flex gap-3">
          <select
            value={clusterId}
            onChange={e => setClusterId(e.target.value)}
            className="field"
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select
            value={node}
            onChange={e => setNode(e.target.value)}
            className="field"
          >
            {nodes.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <div className="flex rounded-lg overflow-hidden border border-[var(--line)]">
            {(['week', 'month'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTimeframe(t)}
                className={`px-3 py-1.5 text-sm transition-colors ${
                  timeframe === t
                    ? 'bg-harmony-500 text-on'
                    : 'bg-[var(--hov)] text-gray-400 hover:text-gray-200'
                }`}
              >
                {t === 'week' ? '7 jours' : '30 jours'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6">
        <LoadError message={nodesError ?? error} />
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1,2,3].map(i => (
              <div key={i} className="card h-52 animate-pulse" style={{ backgroundColor: 'var(--hov)' }} />
            ))}
          </div>
        ) : cap && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <ResourceCard label="CPU %"    resource={cap.cpu}  color="var(--acc)" timeframe={timeframe} />
            <ResourceCard label="RAM %"    resource={cap.mem}  color="var(--acc)" timeframe={timeframe} />
            <ResourceCard label="Disque %" resource={cap.disk} color="var(--ok)" timeframe={timeframe} />
          </div>
        )}
      </div>
    </div>
  )
}
