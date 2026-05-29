import { useEffect, useRef, useState } from 'react'

export interface NodeMetric {
  id: string; name: string; status: string
  cpu: number; maxcpu: number; mem: number; maxmem: number
}
export interface ClusterMetrics {
  nodes: NodeMetric[]
  ts: number
  error?: string
}
export type LiveMetricsData = Record<string, ClusterMetrics>

export function useLiveMetrics() {
  const [data, setData] = useState<LiveMetricsData>({})
  const [connected, setConnected] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    const wsUrl = (import.meta.env.VITE_WS_URL ?? 'ws://localhost:5000') + '/ws/metrics'

    const connect = () => {
      try {
        const ws = new WebSocket(wsUrl)
        wsRef.current = ws
        ws.onopen = () => setConnected(true)
        ws.onclose = () => { setConnected(false); setTimeout(connect, 3000) }
        ws.onerror = () => ws.close()
        ws.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data)
            if (msg.type === 'metrics') setData(msg.data)
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }

    connect()
    return () => { wsRef.current?.close() }
  }, [])

  return { data, connected }
}
