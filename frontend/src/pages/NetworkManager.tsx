import { tint } from '../theme/colors'
import { useFetch } from '../hooks/useFetch'
import type { Vm } from '../api/types'
import { useClusterChoice, useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Globe, RefreshCw, Wifi, WifiOff } from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import { listNodeNetworks, listVmNetworks } from '../api/networks'
import type { NodeNetworkIface, VmNetIface } from '../api/networks'

const INPUT = { backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }

const TYPE_COLORS: Record<string, string> = {
  bridge:   'var(--acc)',
  eth:      'var(--acc)',
  bond:     'var(--warn)',
  loopback: 'var(--mut)',
  vlan:     'var(--ok)',
}

export default function NetworkManager() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)

  const allClusters = clusters
  const [clusterId, setClusterId] = useClusterChoice()
  const { nodes, node, setNode, nodesError } = useNodeOf(clusterId)

  const [nodeIfaces, setNodeIfaces] = useState<NodeNetworkIface[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loadingNode, setLoadingNode] = useState(false)

  const { data: vmData, error: vmsError } = useFetch<{ vms: Vm[] }>(clusterId ? `/clusters/${clusterId}/vms` : null)
  const clusterVms = vmData?.vms ?? []
  const [chosenVm,   setChosenVm]   = useState(0)
  const vm = clusterVms.find(v => v.vmid === chosenVm) ?? clusterVms[0]
  const [vmIfaces,   setVmIfaces]   = useState<VmNetIface[] | null>(null)
  const [loadingVm,  setLoadingVm]  = useState(false)

  const fetchNodeNet = () => {
    if (!node) return
    setLoadingNode(true)
    listNodeNetworks(clusterId, node)
      .then(i => { setNodeIfaces(i); setError(null) })
      .catch(e => { setNodeIfaces([]); setError(errorMessage(e)) })
      .finally(() => setLoadingNode(false))
  }

  useEffect(() => { fetchNodeNet() }, [clusterId, node]) // eslint-disable-line react-hooks/exhaustive-deps

  // The interfaces shown are always those of the chosen VM
  useEffect(() => { setVmIfaces(null) }, [clusterId, vm?.vmid])

  const fetchVmNet = async () => {
    if (!vm) return
    setLoadingVm(true)
    try {
      setVmIfaces(await listVmNetworks(clusterId, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node))
    } catch (e) {
      setVmIfaces(null)
      addToast(`Réseau de la VM illisible : ${errorMessage(e)}`, 'error')
    } finally {
      setLoadingVm(false)
    }
  }

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <Globe size={20} style={{ color: 'var(--acc)' }} />
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Gestionnaire Réseau</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Selectors */}
        <div className="flex gap-4 flex-wrap">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)}
              className="field">
              {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Nœud</label>
            <select value={node} onChange={e => setNode(e.target.value)}
              className="field">
              {nodes.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <button onClick={fetchNodeNet} className="btn bp">
              <RefreshCw size={14} className={loadingNode ? 'animate-spin' : ''} /> Actualiser
            </button>
          </div>
        </div>

        <LoadError message={nodesError ?? error ?? vmsError} />

        {/* Node interfaces */}
        <section className="space-y-3">
          <h2 className="font-semibold text-white">Interfaces du nœud <span className="text-gray-400 font-mono text-sm">{node}</span></h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b border-[var(--line)]">
                  <th className="pb-2 pr-4">Interface</th>
                  <th className="pb-2 pr-4">Type</th>
                  <th className="pb-2 pr-4">Adresse IP</th>
                  <th className="pb-2 pr-4">Bridge ports</th>
                  <th className="pb-2 pr-4">Statut</th>
                  <th className="pb-2">Autostart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {nodeIfaces.map(iface => (
                  <tr key={iface.iface} className="hover:bg-[var(--hov)] transition-colors">
                    <td className="py-2 pr-4 font-mono text-white font-medium">{iface.iface}</td>
                    <td className="py-2 pr-4">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{
                        backgroundColor: tint((TYPE_COLORS[iface.type] ?? 'var(--mut)'), '22'),
                        color: TYPE_COLORS[iface.type] ?? 'var(--mut)',
                        border: `1px solid ${tint(TYPE_COLORS[iface.type] ?? 'var(--mut)', '44')}`,
                      }}>
                        {iface.type}
                      </span>
                    </td>
                    <td className="py-2 pr-4 font-mono text-gray-300 text-xs">
                      {iface.address ? `${iface.address}${iface.netmask ? ` / ${iface.netmask}` : ''}` : ''}
                    </td>
                    <td className="py-2 pr-4 font-mono text-gray-400 text-xs">{iface.bridge_ports ?? ''}</td>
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
              <label className="block text-xs text-gray-400 mb-1">VM</label>
              <select value={vm?.vmid ?? ''} disabled={loadingVm} onChange={e => setChosenVm(Number(e.target.value))}
                className="field">
                {clusterVms.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid}, {v.name}</option>)}
              </select>
            </div>
            <button onClick={fetchVmNet} disabled={!vm || loadingVm} className="btn bp">
              {loadingVm ? <RefreshCw size={14} className="animate-spin" /> : null}
              Charger
            </button>
          </div>

          {vmIfaces && (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">
                {vmIfaces.length ? 'Interfaces' : 'Aucune interface'} de la VM <span className="font-mono">{vm?.vmid}</span>
              </p>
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
