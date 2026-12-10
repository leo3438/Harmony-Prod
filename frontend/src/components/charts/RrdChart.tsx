import { useState, useEffect } from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend
} from 'recharts'
import { Loader2, RefreshCw } from 'lucide-react'
import { fetchNodeRrd, fetchVmRrd } from '../../api/rrd'
import type { RrdPoint, Timeframe } from '../../api/rrd'
import { format } from 'date-fns'
import clsx from 'clsx'

// ── Helpers ───────────────────────────────────────────────────────────────────

const TIMEFRAMES: { label: string; value: Timeframe }[] = [
  { label: '1h',  value: 'hour'  },
  { label: '24h', value: 'day'   },
  { label: '7j',  value: 'week'  },
  { label: '1m',  value: 'month' },
  { label: '1a',  value: 'year'  },
]

const CHART_COLORS = {
  cpu:      '#818cf8',
  mem:      '#34d399',
  netin:    '#38bdf8',
  netout:   '#f472b6',
  diskread: '#fb923c',
  diskwrite:'#a78bfa',
}

function fmtBytes(b: number): string {
  if (!b || isNaN(b)) return '0'
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`
  if (b >= 1e3) return `${(b / 1e3).toFixed(1)} KB`
  return `${Math.round(b)} B`
}

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`
}

function tickTime(ts: number, tf: Timeframe): string {
  const d = new Date(ts * 1000)
  if (tf === 'hour')  return format(d, 'HH:mm')
  if (tf === 'day')   return format(d, 'HH:mm')
  if (tf === 'week')  return format(d, 'EEE HH:mm')
  if (tf === 'month') return format(d, 'dd/MM')
  return format(d, 'MM/yy')
}

// ── Sous-graphe ───────────────────────────────────────────────────────────────

interface MiniChartProps {
  data:   RrdPoint[]
  title:  string
  series: { key: keyof RrdPoint; color: string; label: string; fmt: (v: number) => string }[]
  tf:     Timeframe
}

function MiniChart({ data, title, series, tf }: MiniChartProps) {
  const filtered = data.filter(d => series.some(s => d[s.key] != null))

  return (
    <div className="rounded-xl p-4" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">{title}</p>
      <ResponsiveContainer width="100%" height={140}>
        <AreaChart data={filtered} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map(s => (
              <linearGradient key={s.key as string} id={`grad-${s.key as string}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={s.color} stopOpacity={0.3} />
                <stop offset="95%" stopColor={s.color} stopOpacity={0}   />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#2a2a4a" />
          <XAxis
            dataKey="time"
            tickFormatter={v => tickTime(v, tf)}
            tick={{ fill: '#6b7280', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tickFormatter={v => series[0]?.fmt(v) ?? String(v)}
            tick={{ fill: '#6b7280', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <Tooltip
            contentStyle={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a', borderRadius: '8px', fontSize: 12 }}
            labelStyle={{ color: '#9ca3af' }}
            labelFormatter={v => tickTime(v as number, tf)}
            formatter={(val: number, name: string) => {
              const s = series.find(s => s.label === name)
              return [s ? s.fmt(val) : val, name]
            }}
          />
          {series.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: '#9ca3af', paddingTop: 6 }} />
          )}
          {series.map(s => (
            <Area
              key={s.key as string}
              type="monotone"
              dataKey={s.key as string}
              name={s.label}
              stroke={s.color}
              fill={`url(#grad-${s.key as string})`}
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
              connectNulls
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Composant principal ───────────────────────────────────────────────────────

interface RrdChartProps {
  clusterId: string
  node:      string
  vmType?:   'qemu' | 'lxc'
  vmid?:     number
  title?:    string
}

export function RrdChart({ clusterId, node, vmType, vmid, title }: RrdChartProps) {
  const [tf,      setTf]      = useState<Timeframe>('hour')
  const [data,    setData]    = useState<RrdPoint[]>([])
  const [loading, setLoading] = useState(false)

  const isVm = vmType != null && vmid != null

  const load = async (timeframe: Timeframe) => {
    setLoading(true)
    try {
      const raw = isVm
        ? await fetchVmRrd(clusterId, vmType!, vmid!, node, timeframe)
        : await fetchNodeRrd(clusterId, node, timeframe)
      // Filtrer les points null (PVE renvoie null pour les intervalles sans données)
      setData(raw.filter(p => p.time > 0))
    } catch {
      setData([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(tf) }, [clusterId, node, vmType, vmid, tf])

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        {title && <p className="text-sm font-semibold text-white">{title}</p>}
        <div className="flex items-center gap-2 ml-auto">
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
            {TIMEFRAMES.map(t => (
              <button
                key={t.value}
                onClick={() => setTf(t.value)}
                className={clsx(
                  'px-2.5 py-1 text-xs transition-colors',
                  tf === t.value
                    ? 'bg-harmony-500/30 text-harmony-300'
                    : 'text-gray-500 hover:text-gray-300'
                )}
                style={{ backgroundColor: tf === t.value ? undefined : '#0f0f1a' }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => load(tf)}
            disabled={loading}
            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-200 transition-colors"
            style={{ border: '1px solid #2a2a4a', backgroundColor: '#0f0f1a' }}
          >
            {loading
              ? <Loader2 size={13} className="animate-spin" />
              : <RefreshCw size={13} />
            }
          </button>
        </div>
      </div>

      {loading && data.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-gray-600 text-sm gap-2">
          <Loader2 size={16} className="animate-spin" />
          Chargement des données RRD…
        </div>
      ) : data.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-gray-600 text-sm">
          Aucune donnée disponible pour cette période
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* CPU */}
          <MiniChart
            data={data} title="CPU" tf={tf}
            series={[{ key: 'cpu', color: CHART_COLORS.cpu, label: 'CPU', fmt: fmtPct }]}
          />

          {/* RAM */}
          <MiniChart
            data={data} title="RAM" tf={tf}
            series={[
              { key: 'mem',    color: CHART_COLORS.mem,  label: 'Utilisée', fmt: fmtBytes },
              { key: 'maxmem', color: '#4b5563',          label: 'Total',    fmt: fmtBytes },
            ]}
          />

          {/* Réseau */}
          <MiniChart
            data={data} title="Réseau" tf={tf}
            series={[
              { key: 'netin',  color: CHART_COLORS.netin,  label: 'In',  fmt: fmtBytes },
              { key: 'netout', color: CHART_COLORS.netout, label: 'Out', fmt: fmtBytes },
            ]}
          />

          {/* Disque */}
          <MiniChart
            data={data} title="Disque" tf={tf}
            series={[
              { key: 'diskread',  color: CHART_COLORS.diskread,  label: 'Lecture',   fmt: fmtBytes },
              { key: 'diskwrite', color: CHART_COLORS.diskwrite, label: 'Écriture',  fmt: fmtBytes },
            ]}
          />
        </div>
      )}
    </div>
  )
}

// ── Modal RRD ─────────────────────────────────────────────────────────────────

import { createPortal } from 'react-dom'
import { X, Activity } from 'lucide-react'

interface RrdModalProps {
  clusterId: string
  node:      string
  vmType?:   'qemu' | 'lxc'
  vmid?:     number
  name:      string
  onClose:   () => void
}

export function RrdModal({ clusterId, node, vmType, vmid, name, onClose }: RrdModalProps) {
  return createPortal(
    <>
      <div className="fixed inset-0 z-40"
           style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(3px)' }}
           onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="pointer-events-auto w-full max-w-3xl rounded-2xl overflow-hidden"
             style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a', maxHeight: '90vh' }}>

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4"
               style={{ borderBottom: '1px solid #2a2a4a' }}>
            <div className="flex items-center gap-2.5">
              <Activity size={16} className="text-harmony-400" />
              <div>
                <p className="text-sm font-semibold text-white">Métriques RRD</p>
                <p className="text-xs text-gray-500">{name} · {node}</p>
              </div>
            </div>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-300 p-1 rounded">
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div className="overflow-y-auto p-5" style={{ maxHeight: 'calc(90vh - 64px)' }}>
            <RrdChart
              clusterId={clusterId}
              node={node}
              vmType={vmType}
              vmid={vmid}
            />
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}
