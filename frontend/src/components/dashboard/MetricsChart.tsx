import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip
} from 'recharts'
import type { MetricPoint } from '../../api/types'
import { format } from 'date-fns'

interface Props {
  data: MetricPoint[]
  label: string
  color?: string
  unit?: string
  domain?: [number, number]
}

export function MetricsChart({ data, label, color = '#6366f1', unit = '%', domain }: Props) {
  const chartData = data.map(p => ({
    time: p.ts,
    value: p.v,
  }))

  return (
    <div className="card">
      <p className="text-xs text-gray-400 mb-3 font-medium">{label}</p>
      <ResponsiveContainer width="100%" height={100}>
        <AreaChart data={chartData} margin={{ top: 2, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`grad-${label}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%"  stopColor={color} stopOpacity={0.35} />
              <stop offset="95%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1a1a2e" vertical={false} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={v => format(new Date(v), 'HH:mm')}
            tick={{ fontSize: 10, fill: '#6b7280' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={domain ?? [0, 100]}
            tick={{ fontSize: 10, fill: '#6b7280' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={v => `${v}${unit}`}
            width={36}
          />
          <Tooltip
            contentStyle={{ background: '#16162a', border: '1px solid #2a2a4a', borderRadius: 8, fontSize: 12 }}
            labelFormatter={v => format(new Date(v as number), 'HH:mm:ss')}
            formatter={(v: number) => [`${v.toFixed(1)}${unit}`, label]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.5}
            fill={`url(#grad-${label})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
