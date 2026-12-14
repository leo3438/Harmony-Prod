import { useEffect, useState } from 'react'
import { Header } from '../../components/layout/Header'
import { getPatchStatus, scanNode } from '../../api/nodes/sysadmin'
import type { NodePatchStatus, PatchPackage } from '../../api/nodes/sysadmin'
import { useAppStore } from '../../store/appStore'
import { errorMessage } from '../../api/errors'
import { LoadError } from '../../components/ui/LoadError'
import { Shield, RefreshCw, AlertTriangle, CheckCircle, Loader2 } from '../../components/ui/icon'
import { Swap } from '../../components/ui/Swap'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }

export default function PatchManager() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [nodes, setNodes] = useState<NodePatchStatus[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scanning, setScanning] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const load = () => {
    if (!activeCluster) return
    setLoading(true)
    getPatchStatus(activeCluster)
      .then(d => { setNodes(d.nodes); setError(null) })
      .catch(e => { setNodes([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [activeCluster])

  const handleScan = async (node: string) => {
    if (!activeCluster) return
    setScanning(node)
    try {
      await scanNode(activeCluster, node)
      addToast(`Relevé apt lancé sur ${node}`, 'success')
      setTimeout(load, 10_000)
    } catch (e) {
      addToast(`Relevé sur ${node} : ${errorMessage(e)}`, 'error')
    } finally {
      setScanning(null)
    }
  }

  const unread = nodes.filter(n => n.error).length
  const totalUpdates = nodes.reduce((s, n) => s + n.packages.length, 0)

  return (
    <div className="flex flex-col h-full">
      <Header title="Patch Manager" loading={loading} onRefresh={load} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Patch Manager</h1>
            <p className="text-sm text-gray-400 mt-0.5">État des mises à jour par nœud</p>
          </div>
        </div>

        <LoadError message={error} />

        <div className="grid grid-cols-3 gap-4">
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><AlertTriangle size={14} className="text-red-400" /><span className="text-xs text-gray-400">Nœuds illisibles</span></div>
            <p className="text-2xl font-bold text-red-400">{unread}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><Shield size={14} className="text-yellow-400" /><span className="text-xs text-gray-400">Total mises à jour</span></div>
            <p className="text-2xl font-bold text-yellow-400">{totalUpdates}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><CheckCircle size={14} className="text-emerald-400" /><span className="text-xs text-gray-400">Nœuds à jour</span></div>
            <p className="text-2xl font-bold text-emerald-400">{nodes.filter(n => !n.error && n.packages.length === 0).length}</p>
          </div>
        </div>

        <div className="space-y-4">
          {nodes.map(node => (
            <div key={node.node} className="rounded-xl overflow-hidden" style={CARD}>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="flex items-center gap-3">
                  <Shield size={16} className={node.error ? 'text-red-400' : node.packages.length ? 'text-yellow-400' : 'text-emerald-400'} />
                  <span className="font-semibold text-white">{node.node}</span>
                  <span className="text-xs text-gray-500">{node.error ? 'état inconnu' : `${node.packages.length} mise${node.packages.length > 1 ? 's' : ''} à jour`}</span>
                </div>
                <button onClick={() => handleScan(node.node)} disabled={scanning === node.node}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors disabled:opacity-50"
                  style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
                  <Swap>{scanning === node.node ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}</Swap>
                  Scanner
                </button>
              </div>
              {node.error ? (
                <div className="p-4"><LoadError message={node.error} /></div>
              ) : node.packages.length === 0 ? (
                <div className="flex items-center gap-2 px-4 py-3 text-emerald-400 text-sm">
                  <CheckCircle size={14} /> Nœud à jour
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg)' }}>
                      {['Paquet', 'Version actuelle', 'Disponible', 'Origine'].map(h => (
                        <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {node.packages.map((pkg: PatchPackage) => (
                      <tr key={pkg.package} style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 50%, transparent)' }}
                        className="hover:bg-white/5 transition-colors">
                        <td className="px-4 py-2 text-gray-200 font-mono text-xs">{pkg.package}</td>
                        <td className="px-4 py-2 text-gray-400 font-mono text-xs">{pkg.current}</td>
                        <td className="px-4 py-2 text-emerald-400 font-mono text-xs">{pkg.available}</td>
                        <td className="px-4 py-2 text-gray-400 text-xs">{pkg.origin}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
