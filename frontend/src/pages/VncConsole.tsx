import { useState } from 'react'
import { MonitorPlay } from 'lucide-react'
import type { Vm } from '../api/types'
import { LoadError } from '../components/ui/LoadError'
import { consoleUrl } from '../components/vm/VncScreen'
import { useFetch } from '../hooks/useFetch'
import { useClusterChoice } from '../hooks/useNodeChoice'
import { useAppStore } from '../store/appStore'

const FIELD = 'w-full bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-500'

export default function VncConsole() {
  const clusters = useAppStore(s => s.clusters)
  const [clusterId, setClusterId] = useClusterChoice()
  const [chosen, setChosen] = useState(0)
  const { data, error } = useFetch<{ vms: Vm[] }>(clusterId ? `/clusters/${clusterId}/vms` : null)
  // A stopped VM has no screen
  const vms = (data?.vms ?? []).filter(v => v.status === 'running' && (v.type === 'qemu' || v.type === 'lxc'))
  const vm = vms.find(v => v.vmid === chosen) ?? vms[0]

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Console VNC</h1>
        <p className="text-sm text-gray-400 mt-1">L'écran des VM et conteneurs, dans un nouvel onglet</p>
      </div>
      <LoadError message={error} />
      <div className="max-w-lg card space-y-4">
        <label className="block text-xs text-gray-500">Cluster
          <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={FIELD}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block text-xs text-gray-500">VM
          <select value={vm?.vmid ?? ''} onChange={e => setChosen(Number(e.target.value))} className={FIELD}>
            {vms.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name} ({v.node})</option>)}
          </select>
        </label>
        {vm ? (
          <a href={consoleUrl({ clusterId, vmType: vm.type, vmid: vm.vmid, node: vm.node })} target="_blank" rel="noopener noreferrer"
            className="btn-primary flex items-center justify-center gap-2">
            <MonitorPlay size={16} /> Ouvrir la console
          </a>
        ) : data && <p className="text-sm text-gray-500">Aucune VM démarrée sur ce cluster.</p>}
      </div>
    </div>
  )
}
