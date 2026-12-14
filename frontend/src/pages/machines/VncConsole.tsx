import { useState } from 'react'
import { MonitorPlay } from '../../components/ui/icon'
import type { Vm } from '../../api/types'
import { LoadError } from '../../components/ui/LoadError'
import { consoleUrl } from '../../components/vm/VncScreen'
import { useFetch } from '../../hooks/useFetch'
import { useClusterChoice } from '../../hooks/useNodeChoice'
import { useAppStore } from '../../store/appStore'
import { Header } from '../../components/layout/Header'

const FIELD = 'field w-full'

export default function VncConsole() {
  const clusters = useAppStore(s => s.clusters)
  const [clusterId, setClusterId] = useClusterChoice()
  const [chosen, setChosen] = useState(0)
  const { data, error } = useFetch<{ vms: Vm[] }>(clusterId ? `/clusters/${clusterId}/vms` : null)
  // A stopped VM has no screen
  const vms = (data?.vms ?? []).filter(v => v.status === 'running' && (v.type === 'qemu' || v.type === 'lxc'))
  const vm = vms.find(v => v.vmid === chosen) ?? vms[0]

  return (
    <div className="flex flex-col h-full">
      <Header title="Console VNC" subtitle="L'écran des VM et conteneurs, dans un nouvel onglet" clusterPicker={false} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
      <LoadError message={error} />
      <div className="max-w-lg card space-y-4">
        <label className="block text-xs text-gray-500">Cluster
          <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={FIELD}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block text-xs text-gray-500">VM
          <select value={vm?.vmid ?? ''} onChange={e => setChosen(Number(e.target.value))} className={FIELD}>
            {vms.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid}, {v.name} ({v.node})</option>)}
          </select>
        </label>
        {vm ? (
          <a href={consoleUrl({ clusterId, vmType: vm.type, vmid: vm.vmid, node: vm.node })} target="_blank" rel="noopener noreferrer"
            className="btn bp justify-center">
            <MonitorPlay size={16} /> Ouvrir la console
          </a>
        ) : data && <p className="text-sm text-gray-500">Aucune VM démarrée sur ce cluster.</p>}
      </div>
      </div>
    </div>
  )
}
