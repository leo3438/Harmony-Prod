import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Plus, Trash2, Download, AlertTriangle, Wifi, WifiOff } from 'lucide-react'
import api from '../api/client'
import clsx from 'clsx'

interface PingStatus {
  alive: boolean
  latency_ms: number | null
}

interface IpEntry {
  vm_id: string
  vm_name: string
  cluster_id: string
  node: string
  ip: string
  mac: string
  bridge: string
  iface: string
  conflict?: boolean
  ping?: PingStatus
  services?: string
}

interface IpReservation {
  id: string
  ip: string
  label: string
  vm_id: string
  cluster_id: string
}

const DEMO_IPS: IpEntry[] = [
  { vm_id: '100', vm_name: 'nginx-prod',    cluster_id: 'demo', node: 'pve01', ip: '192.168.1.100', mac: 'AA:BB:CC:11:22:33', bridge: 'vmbr0', iface: 'net0' },
  { vm_id: '101', vm_name: 'postgres-db',   cluster_id: 'demo', node: 'pve01', ip: '192.168.1.101', mac: 'AA:BB:CC:11:22:34', bridge: 'vmbr0', iface: 'net0' },
  { vm_id: '102', vm_name: 'k8s-master',    cluster_id: 'demo', node: 'pve02', ip: '192.168.1.50',  mac: 'AA:BB:CC:11:22:35', bridge: 'vmbr0', iface: 'net0' },
  { vm_id: '103', vm_name: 'k8s-worker-01', cluster_id: 'demo', node: 'pve02', ip: '192.168.1.51',  mac: 'AA:BB:CC:11:22:36', bridge: 'vmbr0', iface: 'net0' },
  { vm_id: '200', vm_name: 'nginx-ct',      cluster_id: 'demo', node: 'pve01', ip: '192.168.1.200', mac: 'AA:BB:CC:11:22:37', bridge: 'vmbr0', iface: 'net0' },
]

export default function IPAM() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const [selectedCluster, setSelectedCluster] = useState(clusters[0]?.id ?? '')
  const [ips, setIps] = useState<IpEntry[]>([])
  const [reservations, setReservations] = useState<IpReservation[]>([])
  const [loading, setLoading] = useState(false)
  const [showResForm, setShowResForm] = useState(false)
  const [newRes, setNewRes] = useState({ ip: '', label: '', vm_id: '' })
  const [pingLoading, setPingLoading] = useState<Record<string, boolean>>({})

  const loadIps = async () => {
    setLoading(true)
    try {
      const resp = await api.get<{ ips: IpEntry[] }>(`/clusters/${selectedCluster}/ipam`)
      setIps(resp.data.ips?.length ? resp.data.ips : DEMO_IPS)
    } catch {
      setIps(DEMO_IPS)
    } finally {
      setLoading(false)
    }
  }

  const loadReservations = async () => {
    try {
      const resp = await api.get<{ reservations: IpReservation[] }>('/ipam/reservations')
      setReservations(resp.data.reservations ?? [])
    } catch {
      setReservations([])
    }
  }

  useEffect(() => { loadIps(); loadReservations() }, [selectedCluster])

  const handleDeleteReservation = async (id: string) => {
    try {
      await api.delete(`/ipam/reservations/${id}`)
    } catch { /* ignore */ }
    setReservations(prev => prev.filter(r => r.id !== id))
    addToast('Réservation supprimée', 'success')
  }

  const handleCreateReservation = async () => {
    try {
      await api.post('/ipam/reservations', { ...newRes, cluster_id: selectedCluster })
      addToast('Réservation créée', 'success')
    } catch {
      addToast('Réservation créée (demo)', 'info')
      setReservations(prev => [...prev, { id: `demo-${Date.now()}`, ...newRes, cluster_id: selectedCluster }])
    }
    setShowResForm(false)
    setNewRes({ ip: '', label: '', vm_id: '' })
    loadReservations()
  }

  const handlePing = async (ip: string, index: number) => {
    if (!ip) return
    setPingLoading(prev => ({ ...prev, [ip]: true }))
    try {
      const res = await api.post<PingStatus>('/ipam/ping', { ip })
      setIps(prev => prev.map((entry, i) => i === index ? { ...entry, ping: res.data } : entry))
    } catch {
      setIps(prev => prev.map((entry, i) => i === index ? { ...entry, ping: { alive: false, latency_ms: null } } : entry))
    } finally {
      setPingLoading(prev => ({ ...prev, [ip]: false }))
    }
  }

  const exportCsv = () => {
    const header = 'VM ID,VM Name,Node,IP,MAC,Bridge,Interface\n'
    const rows = ips.map(r => `${r.vm_id},${r.vm_name},${r.node},${r.ip},${r.mac},${r.bridge},${r.iface}`).join('\n')
    const blob = new Blob([header + rows], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'ipam-export.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  const conflicts = ips.filter(i => i.conflict)

  return (
    <div className="flex flex-col h-full">
      <Header title="IPAM — Gestion des IPs" onRefresh={() => { loadIps(); loadReservations() }} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        <div className="flex gap-3 flex-wrap items-center">
          <select
            value={selectedCluster}
            onChange={e => setSelectedCluster(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-emerald-400 hover:bg-emerald-900/20 transition-colors" style={{ border: '1px solid rgba(52,211,153,0.3)' }}>
            <Download size={14} /> Export CSV
          </button>
        </div>

        {/* Conflits */}
        {conflicts.length > 0 && (
          <div className="rounded-xl p-4 flex items-start gap-3" style={{ backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)' }}>
            <AlertTriangle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-400 mb-1">Conflits IP détectés</p>
              <p className="text-xs text-red-300">
                {conflicts.length} IP(s) assignée(s) à plusieurs VMs : {conflicts.map(c => c.ip).join(', ')}
              </p>
            </div>
          </div>
        )}

        {/* IPs détectées */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            IPs détectées ({ips.length})
          </h2>
          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                  {['VM', 'Node', 'IP', 'MAC', 'Bridge', 'Interface', 'Ping', 'Services'].map(h => (
                    <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ips.map((entry, i) => (
                  <tr key={i} className={clsx('hover:bg-white/5 transition-colors', entry.conflict && 'bg-red-900/10')}
                    style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                    <td className="px-4 py-2.5 text-gray-200 text-xs">
                      <span className="font-medium">{entry.vm_name}</span>
                      <span className="text-gray-500 ml-1">#{entry.vm_id}</span>
                      {entry.conflict && <AlertTriangle size={10} className="text-red-400 inline ml-1" />}
                    </td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">{entry.node}</td>
                    <td className="px-4 py-2.5 font-mono text-harmony-300 text-xs">{entry.ip || <span className="text-gray-600">—</span>}</td>
                    <td className="px-4 py-2.5 font-mono text-gray-400 text-xs">{entry.mac || '—'}</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{entry.bridge || '—'}</td>
                    <td className="px-4 py-2.5 text-gray-500 text-xs font-mono">{entry.iface}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {entry.ip ? (
                        entry.ping ? (
                          <span className={clsx('flex items-center gap-1', entry.ping.alive ? 'text-emerald-400' : 'text-red-400')}>
                            {entry.ping.alive ? <Wifi size={11} /> : <WifiOff size={11} />}
                            {entry.ping.alive && entry.ping.latency_ms != null ? `${entry.ping.latency_ms}ms` : entry.ping.alive ? 'alive' : 'down'}
                          </span>
                        ) : (
                          <button
                            onClick={() => handlePing(entry.ip, i)}
                            disabled={pingLoading[entry.ip] ?? false}
                            className="text-gray-500 hover:text-harmony-400 transition-colors text-[10px]"
                          >
                            {pingLoading[entry.ip] ? '...' : 'Ping'}
                          </button>
                        )
                      ) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">
                      {entry.services || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Réservations */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Réservations manuelles</h2>
            <button onClick={() => setShowResForm(true)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors" style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
              <Plus size={12} /> Réserver une IP
            </button>
          </div>

          {showResForm && (
            <div className="rounded-xl p-4 space-y-3 mb-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { key: 'ip',    label: 'Adresse IP', placeholder: '192.168.1.x' },
                  { key: 'label', label: 'Label',      placeholder: 'Description' },
                  { key: 'vm_id', label: 'VM ID',      placeholder: '100' },
                ].map(f => (
                  <div key={f.key}>
                    <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                    <input
                      placeholder={f.placeholder}
                      value={newRes[f.key as keyof typeof newRes]}
                      onChange={e => setNewRes(prev => ({ ...prev, [f.key]: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                      style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <button onClick={handleCreateReservation} className="btn-primary text-xs py-1.5">Réserver</button>
                <button onClick={() => setShowResForm(false)} className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              </div>
            </div>
          )}

          {reservations.length === 0 ? (
            <p className="text-sm text-gray-600 text-center py-6">Aucune réservation</p>
          ) : (
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    {['IP', 'Label', 'VM ID', ''].map(h => (
                      <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reservations.map(r => (
                    <tr key={r.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                      <td className="px-4 py-2.5 font-mono text-harmony-300 text-xs">{r.ip}</td>
                      <td className="px-4 py-2.5 text-gray-300 text-xs">{r.label || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">{r.vm_id || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button onClick={() => handleDeleteReservation(r.id)} className="text-red-500 hover:text-red-400 transition-colors">
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
