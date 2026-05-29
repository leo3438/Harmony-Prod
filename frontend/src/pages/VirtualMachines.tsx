import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Header } from '../components/layout/Header'
import { VMTable } from '../components/dashboard/VMTable'
import { useAppStore } from '../store/appStore'
import { getClusterVms } from '../api/clusters'
import type { Vm } from '../api/types'
import { Search, Plus } from 'lucide-react'
import { bulkAction } from '../api/bulkOps'

const DEMO_VMS: Vm[] = [
  { vmid: 100, name: 'nginx-prod',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.12, maxcpu: 4,  mem: 512e6,  maxmem: 2e9,   disk: 10e9, maxdisk: 50e9,  uptime: 86400*3  },
  { vmid: 101, name: 'postgres-db',   type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.45, maxcpu: 8,  mem: 4e9,    maxmem: 16e9,  disk: 80e9, maxdisk: 200e9, uptime: 86400*14 },
  { vmid: 102, name: 'k8s-master',    type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod', cpu: 0.22, maxcpu: 4,  mem: 2e9,    maxmem: 8e9,   disk: 30e9, maxdisk: 100e9, uptime: 86400*7  },
  { vmid: 103, name: 'k8s-worker-01', type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod', cpu: 0.67, maxcpu: 16, mem: 12e9,   maxmem: 32e9,  disk: 50e9, maxdisk: 200e9, uptime: 86400*7  },
  { vmid: 200, name: 'nginx-ct',      type: 'lxc',  status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.05, maxcpu: 2,  mem: 256e6,  maxmem: 512e6, disk: 5e9,  maxdisk: 20e9,  uptime: 86400*2  },
  { vmid: 201, name: 'backup-agent',  type: 'lxc',  status: 'stopped', node: 'pve03', cluster_id: 'pve-prod', cpu: 0,    maxcpu: 1,  mem: 0,      maxmem: 512e6, disk: 2e9,  maxdisk: 10e9,  uptime: 0        },
  { vmid: 300, name: 'dev-ubuntu',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-dev',  cpu: 0.08, maxcpu: 2,  mem: 1e9,    maxmem: 4e9,   disk: 20e9, maxdisk: 80e9,  uptime: 3600     },
  { vmid: 301, name: 'test-ct',       type: 'lxc',  status: 'stopped', node: 'pve01', cluster_id: 'pve-dev',  cpu: 0,    maxcpu: 2,  mem: 0,      maxmem: 1e9,   disk: 5e9,  maxdisk: 30e9,  uptime: 0        },
]

const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

export default function VirtualMachines() {
  const navigate = useNavigate()
  const { clusters, selectedCluster } = useAppStore()
  const [vms, setVms]               = useState<Vm[]>(DEMO_VMS)
  const [loading, setLoading]       = useState(false)
  const [search, setSearch]         = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'qemu' | 'lxc'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all')
  const [selectedVmids, setSelectedVmids] = useState<Set<number>>(new Set())
  const [snapModal, setSnapModal]   = useState(false)
  const [snapName, setSnapName]     = useState('')
  const addToast = useAppStore(s => s.addToast)

  const activeCluster = selectedCluster ?? clusters[0]?.id

  useEffect(() => {
    if (!activeCluster) return
    setLoading(true)
    getClusterVms(activeCluster)
      .then(d => setVms(d.length ? d : DEMO_VMS))
      .catch(() => setVms(DEMO_VMS))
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

  const handleBulkAction = async (action: 'start' | 'stop' | 'snapshot') => {
    if (action === 'snapshot') { setSnapModal(true); return }
    const bulkVms = filtered
      .filter(v => selectedVmids.has(v.vmid))
      .map(v => ({ vmid: v.vmid, node: v.node, type: v.type as 'qemu' | 'lxc' }))
    if (!bulkVms.length) return
    try {
      await bulkAction(activeCluster ?? '', { action, vms: bulkVms })
      addToast(`Action "${action}" lancée sur ${bulkVms.length} VMs`, 'success')
    } catch {
      addToast(`Action "${action}" lancée (démo) sur ${bulkVms.length} VMs`, 'info')
    }
    setSelectedVmids(new Set())
  }

  const handleBulkSnapshot = async () => {
    const bulkVms = filtered
      .filter(v => selectedVmids.has(v.vmid))
      .map(v => ({ vmid: v.vmid, node: v.node, type: v.type as 'qemu' | 'lxc' }))
    if (!bulkVms.length || !snapName.trim()) return
    try {
      await bulkAction(activeCluster ?? '', { action: 'snapshot', vms: bulkVms, snap_name: snapName })
      addToast(`Snapshot "${snapName}" lancé sur ${bulkVms.length} VMs`, 'success')
    } catch {
      addToast(`Snapshot "${snapName}" lancé (démo)`, 'info')
    }
    setSnapModal(false)
    setSnapName('')
    setSelectedVmids(new Set())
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
          <button
            className="btn-primary flex items-center gap-2"
            onClick={() => navigate('/provision')}
          >
            <Plus size={16} /> Nouvelle VM
          </button>
        </div>

        {/* Filtres */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Rechercher…"
              className="pl-9 pr-3 py-2 text-gray-200 text-sm rounded-lg focus:outline-none focus:ring-1 focus:ring-armony-500 w-52"
              style={INPUT_STYLE}
            />
          </div>
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value as 'all' | 'qemu' | 'lxc')}
            className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-armony-500"
            style={INPUT_STYLE}
          >
            <option value="all">Tous types</option>
            <option value="qemu">VM seulement</option>
            <option value="lxc">LXC seulement</option>
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | 'running' | 'stopped')}
            className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-armony-500"
            style={INPUT_STYLE}
          >
            <option value="all">Tous statuts</option>
            <option value="running">Running</option>
            <option value="stopped">Stopped</option>
          </select>
        </div>

        {/* Bulk actions bar */}
        {selectedVmids.size > 0 && (
          <div className="flex items-center gap-3 p-3 rounded-lg" style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            <span className="text-sm text-armony-400">
              {selectedVmids.size} VM{selectedVmids.size > 1 ? 's' : ''} sélectionnée{selectedVmids.size > 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={() => handleBulkAction('start')}
                className="px-3 py-1.5 rounded-lg text-sm font-medium text-emerald-400 hover:bg-emerald-900/20 transition-colors"
                style={{ border: '1px solid rgba(52,211,153,0.2)' }}
              >
                Start All
              </button>
              <button
                onClick={() => handleBulkAction('stop')}
                className="px-3 py-1.5 rounded-lg text-sm font-medium text-red-400 hover:bg-red-900/20 transition-colors"
                style={{ border: '1px solid rgba(248,113,113,0.2)' }}
              >
                Stop All
              </button>
              <button
                onClick={() => handleBulkAction('snapshot')}
                className="px-3 py-1.5 rounded-lg text-sm font-medium text-armony-400 hover:bg-armony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                Snapshot All
              </button>
            </div>
            <button
              onClick={() => setSelectedVmids(new Set())}
              className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
            >
              Désélectionner
            </button>
          </div>
        )}

        <VMTable vms={filtered} loading={loading} />
      </div>

      {/* Snapshot Modal (bulk) */}
      {snapModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="card w-full max-w-sm space-y-4">
            <h2 className="text-base font-semibold text-white">Snapshot groupé</h2>
            <p className="text-sm text-gray-400">
              {selectedVmids.size} VM{selectedVmids.size > 1 ? 's' : ''} sélectionnée{selectedVmids.size > 1 ? 's' : ''}
            </p>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Nom du snapshot</label>
              <input
                value={snapName}
                onChange={e => setSnapName(e.target.value)}
                placeholder="snap-20250115"
                className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-armony-500"
              />
            </div>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setSnapModal(false)}
                className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={handleBulkSnapshot}
                disabled={!snapName.trim()}
                className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-armony-500 hover:bg-armony-600 transition-colors disabled:opacity-50"
              >
                Créer snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
