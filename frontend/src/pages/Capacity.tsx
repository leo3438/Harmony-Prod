import { useState, useEffect } from 'react'
import { TrendingUp, TrendingDown, Minus, AlertTriangle } from 'lucide-react'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { useAppStore } from '../store/appStore'
import { getCapacity } from '../api/capacity'
import type { NodeCapacity, TrendData } from '../api/capacity'

// ── Demo data generators ─────────────────────────────────────────────────────

function makeSeries(length: number, base: number, slope: number, noise: number): number[] {
  let v = base
  return Array.from({ length }, (_, i) => {
    v += slope + (Math.random() - 0.5) * noise
    return Math.max(0, Math.min(100, v + i * slope * 0.1))
  })
}

function computeTrend(data: number[]): TrendData {
  const n = data.length
  if (n < 2) return { slope: 0, forecast_7d: data[data.length - 1] ?? 0, trend: 'stable' }
  const xMean = (n - 1) / 2
  const yMean = data.reduce((s, v) => s + v, 0) / n
  let num = 0; let den = 0
  data.forEach((y, x) => { num += (x - xMean) * (y - yMean); den += (x - xMean) ** 2 })
  const slope = den !== 0 ? num / den : 0
  const forecast_7d = Math.min(100, Math.max(0, data[n - 1] + slope * 7))
  const trend: TrendData['trend'] = Math.abs(slope) < 0.1 ? 'stable' : slope > 0 ? 'up' : 'down'
  return { slope, forecast_7d, trend }
}

function makeDemoCapacity(node: string, timeframe: 'week' | 'month'): NodeCapacity {
  const len = timeframe === 'week' ? 7 : 30
  const cpuData  = makeSeries(len, 35, 0.8,  8)
  const memData  = makeSeries(len, 52, 0.05, 3)
  const diskData = makeSeries(len, 48, 0.3,  2)
  return {
    node,
    cpu:  { data: cpuData,  trend: computeTrend(cpuData) },
    mem:  { data: memData,  trend: computeTrend(memData) },
    disk: { data: diskData, trend: computeTrend(diskData) },
  }
}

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
          <CartesianGrid strokeDasharray="3 3" stroke="#2a2a4a" />
          <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#6b7280' }} />
          <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} domain={[0, 100]} />
          <Tooltip
            contentStyle={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a', borderRadius: '8px', fontSize: 12 }}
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
        <span className="text-sm font-mono text-gray-200">{data[data.length - 1]?.toFixed(1)}%</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          {warn && <AlertTriangle size={11} className="text-yellow-400" />}
          Prévision 7j
        </span>
        <span className={`text-sm font-mono font-semibold ${warn ? 'text-yellow-400' : 'text-gray-200'}`}>
          {trend.forecast_7d.toFixed(1)}%
        </span>
      </div>

      {warn && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-800/50 text-xs text-yellow-400">
          <AlertTriangle size={13} />
          Prévision dépasse 85% — planifier une extension
        </div>
      )}
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Capacity() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode]           = useState('pve01')
  const [timeframe, setTimeframe] = useState<'week' | 'month'>('week')
  const [cap, setCap]             = useState<NodeCapacity>(makeDemoCapacity('pve01', 'week'))
  const [loading, setLoading]     = useState(false)

  useEffect(() => {
    if (!clusterId) return
    setLoading(true)
    getCapacity(clusterId, node, timeframe)
      .then(setCap)
      .catch(() => setCap(makeDemoCapacity(node, timeframe)))
      .finally(() => setLoading(false))
  }, [clusterId, node, timeframe])

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <TrendingUp size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Capacity Planning</h1>
        </div>
        <div className="flex gap-3">
          <select
            value={clusterId}
            onChange={e => setClusterId(e.target.value)}
            className="bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select
            value={node}
            onChange={e => setNode(e.target.value)}
            className="bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
          >
            {['pve01','pve02','pve03'].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <div className="flex rounded-lg overflow-hidden border border-[#2a2a4a]">
            {(['week', 'month'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTimeframe(t)}
                className={`px-3 py-1.5 text-sm transition-colors ${
                  timeframe === t
                    ? 'bg-harmony-500 text-white'
                    : 'bg-[#1a1a2e] text-gray-400 hover:text-gray-200'
                }`}
              >
                {t === 'week' ? '7 jours' : '30 jours'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1,2,3].map(i => (
              <div key={i} className="card h-52 animate-pulse" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <ResourceCard label="CPU %"    resource={cap.cpu}  color="#6366f1" timeframe={timeframe} />
            <ResourceCard label="RAM %"    resource={cap.mem}  color="#3b82f6" timeframe={timeframe} />
            <ResourceCard label="Disque %" resource={cap.disk} color="#10b981" timeframe={timeframe} />
          </div>
        )}
      </div>
    </div>
  )
}
