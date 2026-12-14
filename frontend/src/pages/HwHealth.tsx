import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { getHwHealth } from '../api/sysadmin'
import type { NodeHwHealth, SmartDisk } from '../api/sysadmin'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useAppStore } from '../store/appStore'
import { Cpu, HardDrive, Thermometer, AlertTriangle, CheckCircle, Wind } from '../components/ui/icon'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }

function TempGauge({ temp, label }: { temp: number; label: string }) {
  const color = temp >= 80 ? 'var(--err)' : temp >= 70 ? 'var(--warn)' : temp >= 60 ? 'var(--warn)' : 'var(--ok)'
  const pct = Math.min(100, (temp / 100) * 100)
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center">
        <span className="text-xs text-gray-400">{label}</span>
        <span className="text-sm font-mono font-bold" style={{ color }}>{temp}°C</span>
      </div>
      <div className="h-1.5 rounded-full" style={{ backgroundColor: 'var(--line)' }}>
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  )
}

function SmartStatus({ disk }: { disk: SmartDisk }) {
  const ok = disk.smart_status === 'PASSED'
  return (
    <div className="flex items-center justify-between py-2" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 50%, transparent)' }}>
      <div className="flex items-center gap-2">
        <HardDrive size={13} className={ok ? 'text-emerald-400' : 'text-red-400'} />
        <span className="text-sm text-gray-200 font-mono">{disk.device}</span>
        <span className="text-xs text-gray-500">{disk.model}</span>
      </div>
      <div className="flex items-center gap-4 text-xs text-gray-400">
        <span>{disk.size}</span>
        <span className="font-mono">{disk.temperature}°C</span>
        <span className={ok ? 'text-emerald-400' : 'text-red-400'}>
          {ok ? '✓ PASSED' : '✗ FAILED'}
        </span>
        {disk.reallocated_sectors > 0 && (
          <span className="text-orange-400 flex items-center gap-1">
            <AlertTriangle size={10} /> {disk.reallocated_sectors} secteurs
          </span>
        )}
      </div>
    </div>
  )
}

export default function HwHealth() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [nodes, setNodes] = useState<NodeHwHealth[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    getHwHealth(activeCluster)
      .then(n => { setNodes(n); setError(null) })
      .catch(e => { setNodes([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [activeCluster])

  const criticalDisks = nodes.flatMap(n => n.disks.filter(d => d.smart_status !== 'PASSED'))
  const hotNodes = nodes.filter(n => n.cpu_temp >= 70 || n.nvme_temp >= 70)

  return (
    <div className="flex flex-col h-full">
      <Header title="HW Health" loading={loading} onRefresh={load} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Santé Matérielle</h1>
            <p className="text-sm text-gray-400 mt-0.5">Températures & SMART par nœud</p>
          </div>
        </div>

        <LoadError message={error} />

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><AlertTriangle size={14} className="text-red-400" /><span className="text-xs text-gray-400">Disques SMART KO</span></div>
            <p className="text-2xl font-bold text-red-400">{criticalDisks.length}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><Thermometer size={14} className="text-orange-400" /><span className="text-xs text-gray-400">Nœuds chauds (&gt;70°)</span></div>
            <p className="text-2xl font-bold text-orange-400">{hotNodes.length}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><CheckCircle size={14} className="text-emerald-400" /><span className="text-xs text-gray-400">Nœuds sains</span></div>
            <p className="text-2xl font-bold text-emerald-400">{nodes.filter(n => !n.error).length - hotNodes.length}</p>
          </div>
        </div>

        {/* Node cards */}
        <div className="space-y-4">
          {nodes.map(node => (
            <div key={node.node} className="rounded-xl overflow-hidden" style={CARD}>
              <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--line)' }}>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Cpu size={16} className="text-harmony-400" />
                    <span className="font-semibold text-white text-lg">{node.node}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-gray-400">
                    {!node.error && <span className="flex items-center gap-1"><Wind size={11} /> {node.fan_speed} RPM</span>}
                  </div>
                </div>
                {node.error ? <LoadError message={node.error} /> : <div className="grid grid-cols-3 gap-6">
                  <TempGauge temp={node.cpu_temp} label="CPU" />
                  <TempGauge temp={node.motherboard_temp} label="Carte mère" />
                  {node.nvme_temp > 0 && <TempGauge temp={node.nvme_temp} label="NVMe" />}
                </div>}
              </div>

              {node.disks.length > 0 && (
                <div className="px-5 py-3">
                  <p className="text-xs text-gray-400 mb-3 flex items-center gap-2">
                    <HardDrive size={12} /> {node.disks.length} disque{node.disks.length > 1 ? 's' : ''}
                  </p>
                  {node.disks.map(disk => <SmartStatus key={disk.device} disk={disk} />)}
                </div>
              )}
            </div>
          ))}

          {nodes.length === 0 && !loading && (
            <div className="rounded-xl p-12 text-center" style={CARD}>
              <Thermometer size={40} className="mx-auto mb-3 text-gray-600" />
              <p className="text-gray-400">Aucune donnée matérielle disponible</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
