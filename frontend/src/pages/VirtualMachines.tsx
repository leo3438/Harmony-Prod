import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Header } from '../components/layout/Header'
import { VMTable } from '../components/dashboard/VMTable'
import { useAppStore } from '../store/appStore'
import { getClusterVms } from '../api/clusters'
import type { Vm } from '../api/types'
import { Search, Plus, Download } from 'lucide-react'
// Actions groupées : gérées par VMTable + BatchActionBar (sélection intégrée)

const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

export default function VirtualMachines() {
  const navigate = useNavigate()
  const { clusters, selectedCluster, addToast } = useAppStore()
  const [vms, setVms]               = useState<Vm[]>([])
  const [loading, setLoading]       = useState(false)
  const [search, setSearch]         = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'qemu' | 'lxc'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all')

  const activeCluster = selectedCluster ?? clusters[0]?.id

  useEffect(() => {
    if (!activeCluster) return
    setLoading(true)
    getClusterVms(activeCluster)
      .then(setVms)
      .catch(() => { setVms([]); addToast('Impossible de charger les VM', 'error') })
      .finally(() => setLoading(false))
  }, [activeCluster])

  const filtered = vms.filter(v => {
    if (selectedCluster && v.cluster_id !== selectedCluster) return false
    if (typeFilter !== 'all' && v.type !== typeFilter) return false
    if (statusFilter !== 'all' && v.status !== statusFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return v.name.toLowerCase().includes(q) || String(v.vmid).includes(q) || v.node.includes(q)
    }
    return true
  })

  const runningCount = filtered.filter(v => v.status === 'running').length

  const exportCsv = () => {
    const header = ['VMID', 'Nom', 'Type', 'Statut', 'Nœud', 'Cluster', 'CPU%', 'RAM (Mo)', 'RAM max (Mo)', 'Disk (Go)', 'Disk max (Go)', 'Uptime (h)']
    const rows = filtered.map(v => [
      v.vmid,
      v.name,
      v.type,
      v.status,
      v.node,
      v.cluster_id,
      v.maxcpu ? Math.round(v.cpu * v.maxcpu * 100) : '',
      Math.round(v.mem / 1e6),
      Math.round(v.maxmem / 1e6),
      v.disk ? Math.round(v.disk / 1e9) : '',
      v.maxdisk ? Math.round(v.maxdisk / 1e9) : '',
      Math.round((v.uptime ?? 0) / 3600),
    ])
    const csv = [header, ...rows].map(r => r.join(';')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `inventaire-vms-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="VMs & Containers" loading={loading} onRefresh={() => {}} />

      <div className="flex-1 overflow-auto p-6 space-y-4">

        {/* Header avec compteur */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">VMs &amp; Containers</h1>
            <p className="text-sm text-gray-400 mt-0.5">
              {filtered.length} machines · {runningCount} actives
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={exportCsv}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-300 hover:text-white transition-colors"
              style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
              title="Exporter en CSV"
            >
              <Download size={15} /> CSV
            </button>
            <button
              className="btn-primary flex items-center gap-2"
              onClick={() => navigate('/provision')}
            >
              <Plus size={16} /> Nouvelle VM
            </button>
          </div>
        </div>

        {/* Filtres */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Rechercher…"
              className="pl-9 pr-3 py-2 text-gray-200 text-sm rounded-lg focus:outline-none focus:ring-1 focus:ring-harmony-500 w-52"
              style={INPUT_STYLE}
            />
          </div>
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value as 'all' | 'qemu' | 'lxc')}
            className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={INPUT_STYLE}
          >
            <option value="all">Tous types</option>
            <option value="qemu">VM seulement</option>
            <option value="lxc">LXC seulement</option>
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | 'running' | 'stopped')}
            className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={INPUT_STYLE}
          >
            <option value="all">Tous statuts</option>
            <option value="running">Running</option>
            <option value="stopped">Stopped</option>
          </select>
        </div>

        {/* Sélection multi + actions groupées : gérées dans VMTable (checkboxes + BatchActionBar) */}
        <VMTable vms={filtered} loading={loading} />
      </div>
    </div>
  )
}
