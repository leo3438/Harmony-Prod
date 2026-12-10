import { useState, useEffect } from 'react'
import { Globe, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { listNodeNetworks, listVmNetworks } from '../api/networks'
import type { NodeNetworkIface, VmNetIface } from '../api/networks'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_NODE_IFACES: NodeNetworkIface[] = [
  { iface: 'vmbr0', type: 'bridge', active: true,  autostart: true,  address: '192.168.1.10', netmask: '255.255.255.0', bridge_ports: 'eno1' },
  { iface: 'vmbr1', type: 'bridge', active: true,  autostart: true,  address: '10.0.0.1',     netmask: '255.255.0.0',   bridge_ports: 'eno2' },
  { iface: 'eno1',  type: 'eth',    active: true,  autostart: true  },
  { iface: 'eno2',  type: 'eth',    active: true,  autostart: true  },
  { iface: 'lo',    type: 'loopback', active: true, autostart: true, address: '127.0.0.1', netmask: '255.0.0.0' },
]

const DEMO_VM_IFACES: VmNetIface[] = [
  { key: 'net0', bridge: 'vmbr0', model: 'virtio', mac: 'BC:24:11:AA:BB:CC', raw: 'virtio=BC:24:11:AA:BB:CC,bridge=vmbr0' },
  { key: 'net1', bridge: 'vmbr1', model: 'e1000',  mac: 'BC:24:11:DD:EE:FF', raw: 'e1000=BC:24:11:DD:EE:FF,bridge=vmbr1'  },
]

const TYPE_COLORS: Record<string, string> = {
  bridge:   '#6366f1',
  eth:      '#3b82f6',
  bond:     '#f59e0b',
  loopback: '#6b7280',
  vlan:     '#10b981',
}

export default function NetworkManager() {
  const clusters = useAppStore(s => s.clusters)
  const vmsMap   = useAppStore(s => s.vms)

  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS
  const [clusterId, setClusterId] = useState(allClusters[0]?.id ?? '')
  const [node, setNode]           = useState('pve-01')

  const [nodeIfaces, setNodeIfaces] = useState<NodeNetworkIface[]>(DEMO_NODE_IFACES)
  const [loadingNode, setLoadingNode] = useState(false)

  const [vmInput,    setVmInput]    = useState('')
  const [vmType,     setVmType]     = useState<'qemu' | 'lxc'>('qemu')
  const [vmId,       setVmId]       = useState<number | null>(null)
  const [vmIfaces,   setVmIfaces]   = useState<VmNetIface[] | null>(null)
  const [loadingVm,  setLoadingVm]  = useState(false)

  const fetchNodeNet = () => {
    setLoadingNode(true)
    listNodeNetworks(clusterId, node)
      .then(setNodeIfaces)
      .catch(() => setNodeIfaces(DEMO_NODE_IFACES))
      .finally(() => setLoadingNode(false))
  }

  useEffect(() => { fetchNodeNet() }, [clusterId, node]) // eslint-disable-line react-hooks/exhaustive-deps

  const fetchVmNet = () => {
    const id = parseInt(vmInput, 10)
    if (isNaN(id)) return
    setVmId(id)
    setLoadingVm(true)
    listVmNetworks(clusterId, vmType, id, node)
      .then(setVmIfaces)
      .catch(() => setVmIfaces(DEMO_VM_IFACES))
      .finally(() => setLoadingVm(false))
  }

  // All VMs across selected cluster for name hint
  const clusterVms = vmsMap[clusterId] ?? []

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <Globe size={20} style={{ color: '#818cf8' }} />
        <h1 className="text-lg font-semibold text-white">Gestionnaire Réseau</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6 max-w-5xl">
        {/* Selectors */}
        <div className="flex gap-4 flex-wrap">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)}
              className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
              {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Nœud</label>
            <input value={node} onChange={e => setNode(e.target.value)} placeholder="pve-01"
              className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
          </div>
          <div className="flex items-end">
            <button onClick={fetchNodeNet} className="btn-primary flex items-center gap-2 text-sm py-2">
              <RefreshCw size={14} className={loadingNode ? 'animate-spin' : ''} /> Actualiser
            </button>
          </div>
        </div>

        {/* Node interfaces */}
        <section className="card space-y-3">
          <h2 className="font-semibold text-white">Interfaces du nœud <span className="text-gray-400 font-mono text-sm">{node}</span></h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b border-[#2a2a4a]">
                  <th className="pb-2 pr-4">Interface</th>
                  <th className="pb-2 pr-4">Type</th>
                  <th className="pb-2 pr-4">Adresse IP</th>
                  <th className="pb-2 pr-4">Bridge ports</th>
                  <th className="pb-2 pr-4">Statut</th>
                  <th className="pb-2">Autostart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a2a4a]">
                {nodeIfaces.map(iface => (
                  <tr key={iface.iface} className="hover:bg-[#1a1a2e] transition-colors">
                    <td className="py-2 pr-4 font-mono text-white font-medium">{iface.iface}</td>
                    <td className="py-2 pr-4">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{
                        backgroundColor: (TYPE_COLORS[iface.type] ?? '#6b7280') + '22',
                        color: TYPE_COLORS[iface.type] ?? '#9ca3af',
                        border: `1px solid ${TYPE_COLORS[iface.type] ?? '#6b7280'}44`,
                      }}>
                        {iface.type}
                      </span>
                    </td>
                    <td className="py-2 pr-4 font-mono text-gray-300 text-xs">
                      {iface.address ? `${iface.address}${iface.netmask ? ` / ${iface.netmask}` : ''}` : '—'}
                    </td>
                    <td className="py-2 pr-4 font-mono text-gray-400 text-xs">{iface.bridge_ports ?? '—'}</td>
                    <td className="py-2 pr-4">
                      {iface.active
                        ? <span className="flex items-center gap-1 text-emerald-400 text-xs"><Wifi size={12} /> actif</span>
                        : <span className="flex items-center gap-1 text-red-400 text-xs"><WifiOff size={12} /> inactif</span>
                      }
                    </td>
                    <td className="py-2 text-xs text-gray-400">{iface.autostart ? 'oui' : 'non'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* VM Network */}
        <section className="card space-y-4">
          <h2 className="font-semibold text-white">Réseau d'une VM / CT</h2>
          <div className="flex gap-3 flex-wrap items-end">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Type</label>
              <select value={vmType} onChange={e => setVmType(e.target.value as 'qemu' | 'lxc')}
                className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
                <option value="qemu">VM (QEMU)</option>
                <option value="lxc">Container (LXC)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">VMID ou nom</label>
              <input
                value={vmInput}
                onChange={e => setVmInput(e.target.value)}
                placeholder="100"
                list="vm-list"
                className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none w-40" style={INPUT}
              />
              <datalist id="vm-list">
                {clusterVms.map(v => <option key={v.vmid} value={String(v.vmid)}>{v.name}</option>)}
              </datalist>
            </div>
            <button onClick={fetchVmNet} className="btn-primary text-sm py-2 flex items-center gap-2">
              {loadingVm ? <RefreshCw size={14} className="animate-spin" /> : null}
              Charger
            </button>
          </div>

          {vmIfaces && (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">Interfaces de la VM <span className="font-mono">{vmId}</span></p>
              {vmIfaces.map(iface => (
                <div key={iface.key} className="rounded-lg px-4 py-3" style={INPUT}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-harmony-400 font-bold text-sm">{iface.key}</span>
                      <span className="text-xs text-gray-400">{iface.model}</span>
                      <span className="text-xs font-mono text-gray-300">{iface.mac}</span>
                    </div>
                    <span className="text-xs text-blue-400 font-mono">{iface.bridge}</span>
                  </div>
                  <p className="text-xs text-gray-600 font-mono mt-1">{iface.raw}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
