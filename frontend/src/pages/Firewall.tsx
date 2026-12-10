import { useState, useEffect } from 'react'
import { Shield, RefreshCw, Loader2, ChevronRight, Server, Monitor } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listClusterRules, listVmRules, getVmFwOptions } from '../api/firewall'
import type { FirewallRule } from '../api/firewall'
import { getClusterVms } from '../api/clusters'
import type { Vm } from '../api/types'
import { FirewallDrawer } from '../components/vm/FirewallDrawer'
import clsx from 'clsx'

const ACTION_COLOR: Record<string, string> = {
  ACCEPT: 'text-emerald-400 bg-emerald-900/20',
  DROP:   'text-red-400    bg-red-900/20',
  REJECT: 'text-orange-400 bg-orange-900/20',
}
const TYPE_COLOR: Record<string, string> = {
  in:      'text-blue-400',
  out:     'text-purple-400',
  forward: 'text-yellow-400',
}

// ── Demo ──────────────────────────────────────────────────────────────────────

const DEMO_RULES: FirewallRule[] = [
  { pos: 0, type: 'in',  action: 'ACCEPT', enable: 1, proto: 'tcp', dport: '22',  comment: 'SSH admin' },
  { pos: 1, type: 'in',  action: 'ACCEPT', enable: 1, proto: 'tcp', dport: '80,443', comment: 'HTTP/HTTPS' },
  { pos: 2, type: 'in',  action: 'DROP',   enable: 1, comment: 'Bloquer tout le reste' },
  { pos: 3, type: 'out', action: 'ACCEPT', enable: 1, comment: 'Autoriser sortant' },
]

export default function Firewall() {
  const clusters = useAppStore(s => s.clusters)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [vms,     setVms]     = useState<Vm[]>([])
  const [clusterRules, setClusterRules] = useState<FirewallRule[]>([])
  const [loading, setLoading] = useState(false)
  const [fwVm,    setFwVm]    = useState<Vm | null>(null)

  // Charger VMs + règles cluster
  const load = async (cid: string) => {
    if (!cid) return
    setLoading(true)
    try {
      const [vmList, crules] = await Promise.all([
        getClusterVms(cid).catch(() => []),
        listClusterRules(cid).catch(() => DEMO_RULES),
      ])
      setVms(vmList as Vm[])
      setClusterRules(crules.length ? crules : DEMO_RULES)
    } catch {
      setClusterRules(DEMO_RULES)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { setClusterId(clusters[0]?.id ?? '') }, [clusters])
  useEffect(() => { if (clusterId) load(clusterId) }, [clusterId])

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">

      {/* Titre */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-500/20 flex items-center justify-center">
            <Shield size={18} className="text-red-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Firewall</h1>
            <p className="text-sm text-gray-500">Règles de pare-feu par VM / cluster</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                  className="text-sm text-gray-300 rounded-lg px-3 py-1.5 focus:outline-none"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={() => load(clusterId)} disabled={loading}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-gray-200"
                  style={{ border: '1px solid #2a2a4a', backgroundColor: '#1a1a2e' }}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
        </div>
      </div>

      {/* Règles cluster */}
      <div className="card">
        <div className="flex items-center gap-2 mb-4">
          <Server size={14} className="text-gray-500" />
          <h2 className="text-sm font-semibold text-white">Règles cluster</h2>
          <span className="ml-auto text-xs text-gray-600">{clusterRules.length} règle(s)</span>
        </div>
        {clusterRules.length === 0 ? (
          <p className="text-sm text-gray-600 py-4 text-center">Aucune règle cluster</p>
        ) : (
          <div className="overflow-x-auto">
            <RulesTable rules={clusterRules} />
          </div>
        )}
      </div>

      {/* Règles par VM */}
      <div className="card">
        <div className="flex items-center gap-2 mb-4">
          <Monitor size={14} className="text-gray-500" />
          <h2 className="text-sm font-semibold text-white">Règles par VM / LXC</h2>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Cliquez sur une VM pour voir et gérer ses règles de firewall.
        </p>
        {loading ? (
          <div className="flex items-center gap-2 justify-center py-8 text-gray-600 text-sm">
            <Loader2 size={14} className="animate-spin" /> Chargement VMs…
          </div>
        ) : (
          <div className="space-y-1">
            {(vms.length ? vms : DEMO_VMS).slice(0, 20).map(vm => (
              <VmFwRow key={`${vm.cluster_id}-${vm.vmid}`}
                       vm={vm}
                       clusterId={clusterId}
                       onOpen={() => setFwVm(vm)} />
            ))}
          </div>
        )}
      </div>

      {fwVm && <FirewallDrawer vm={fwVm} onClose={() => setFwVm(null)} />}
    </div>
  )
}

// ── Table règles ──────────────────────────────────────────────────────────────

function RulesTable({ rules }: { rules: FirewallRule[] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-gray-600" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <th className="pb-2 font-medium">Dir.</th>
          <th className="pb-2 font-medium">Action</th>
          <th className="pb-2 font-medium">Proto</th>
          <th className="pb-2 font-medium">Source</th>
          <th className="pb-2 font-medium">Dest.</th>
          <th className="pb-2 font-medium">Port</th>
          <th className="pb-2 font-medium">Commentaire</th>
          <th className="pb-2 font-medium">État</th>
        </tr>
      </thead>
      <tbody>
        {rules.map(r => (
          <tr key={r.pos} className={clsx('border-b border-[#2a2a4a]/40', !r.enable && 'opacity-40')}>
            <td className={clsx('py-1.5 font-mono font-bold', TYPE_COLOR[r.type] ?? 'text-gray-400')}>
              {r.type.toUpperCase()}
            </td>
            <td className="py-1.5">
              <span className={clsx('px-1.5 py-0.5 rounded font-mono', ACTION_COLOR[r.action] ?? '')}>
                {r.action}
              </span>
            </td>
            <td className="py-1.5 text-gray-400 font-mono">{r.proto || '*'}</td>
            <td className="py-1.5 text-gray-400 font-mono">{r.source || '*'}</td>
            <td className="py-1.5 text-gray-400 font-mono">{r.dest   || '*'}</td>
            <td className="py-1.5 text-gray-400 font-mono">{r.dport  || '*'}</td>
            <td className="py-1.5 text-gray-500">{r.comment || '—'}</td>
            <td className="py-1.5">
              <span className={clsx('text-[10px] px-1.5 py-0.5 rounded',
                r.enable ? 'text-emerald-400 bg-emerald-900/20' : 'text-gray-500 bg-gray-800/40')}>
                {r.enable ? 'ON' : 'OFF'}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ── Row VM avec indicateur firewall ──────────────────────────────────────────

function VmFwRow({ vm, clusterId, onOpen }: { vm: Vm; clusterId: string; onOpen: () => void }) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [rules,   setRules]   = useState<number>(0)

  useEffect(() => {
    Promise.all([
      getVmFwOptions(clusterId, vm.type, vm.vmid, vm.node).catch(() => null),
      listVmRules(clusterId, vm.type, vm.vmid, vm.node).catch(() => []),
    ]).then(([opts, rl]) => {
      setEnabled(opts ? Boolean(opts.enable) : false)
      setRules((rl as FirewallRule[]).length)
    })
  }, [vm.vmid, clusterId])

  return (
    <button
      onClick={onOpen}
      className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-[#1a1a2e]/60 transition-colors group"
    >
      <div className={clsx(
        'w-1.5 h-1.5 rounded-full flex-shrink-0',
        vm.status === 'running' ? 'bg-emerald-400' : 'bg-gray-600'
      )} />
      <span className="text-sm text-gray-300 font-medium flex-1 truncate">{vm.name}</span>
      <span className="text-xs font-mono text-gray-600">#{vm.vmid}</span>
      <span className={clsx(
        'text-xs font-mono px-1.5 py-0.5 rounded',
        vm.type === 'qemu' ? 'bg-blue-900/40 text-blue-400' : 'bg-harmony-900/40 text-harmony-400'
      )}>
        {vm.type === 'qemu' ? 'VM' : 'LXC'}
      </span>
      {enabled !== null && (
        <span className={clsx(
          'text-[10px] px-1.5 py-0.5 rounded font-medium',
          enabled ? 'text-emerald-400 bg-emerald-900/20' : 'text-gray-500 bg-gray-800/30'
        )}>
          {enabled ? `FW ON · ${rules} règle(s)` : 'FW OFF'}
        </span>
      )}
      <ChevronRight size={14} className="text-gray-600 group-hover:text-gray-400 flex-shrink-0" />
    </button>
  )
}

// ── Demo VMs ──────────────────────────────────────────────────────────────────

const DEMO_VMS: Vm[] = [
  { vmid: 100, name: 'nginx-prod',  type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'demo', cpu: 0.1, maxcpu: 2, mem: 1e9,  maxmem: 4e9,  disk: 10e9, maxdisk: 50e9,  uptime: 86400 },
  { vmid: 101, name: 'db-server',   type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'demo', cpu: 0.4, maxcpu: 8, mem: 8e9,  maxmem: 16e9, disk: 80e9, maxdisk: 200e9, uptime: 86400 },
  { vmid: 200, name: 'proxy-nginx', type: 'lxc',  status: 'running', node: 'pve01', cluster_id: 'demo', cpu: 0.0, maxcpu: 1, mem: 200e6, maxmem: 512e6, disk: 2e9, maxdisk: 10e9,  uptime: 3600 },
]
