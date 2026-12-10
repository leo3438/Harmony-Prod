import { useClusterChoice, useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { useFetch } from '../hooks/useFetch'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Package, HardDrive, Upload, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import type { ProvisionResources } from '../api/provision'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

function fmtSize(bytes: number): string {
  if (bytes >= 1024**3) return `${(bytes / 1024**3).toFixed(1)} GB`
  if (bytes >= 1024**2) return `${(bytes / 1024**2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

export default function Templates() {
  const clusters = useAppStore(s => s.clusters)
  const allClusters = clusters

  const [clusterId,  setClusterId]  = useClusterChoice()
  const { nodes, node, setNode, nodesError } = useNodeOf(clusterId)
  const { data, error, loading, reload } = useFetch<ProvisionResources>(
    node ? `/clusters/${clusterId}/provision/resources?node=${encodeURIComponent(node)}` : null)
  const [tab, setTab] = useState<'iso' | 'vztmpl'>('iso')
  const navigate = useNavigate()

  const isIso = tab === 'iso'
  const images = (isIso ? data?.isos : data?.templates) ?? []
  const problem = nodesError ?? error ?? (data?.errors.join(' ; ') || null)

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <Package size={20} style={{ color: '#818cf8' }} />
        <h1 className="text-lg font-semibold text-white">Templates & ISOs</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-5">
        {/* Filters */}
        <div className="flex gap-3 flex-wrap items-end">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)}
              className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
              {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Nœud</label>
            <select value={node} onChange={e => setNode(e.target.value)}
              className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
              {nodes.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <button onClick={reload} className="btn-primary text-sm py-2 flex items-center gap-2">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
        </div>

        <LoadError message={problem} />

        {/* Tabs */}
        <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ backgroundColor: '#1a1a2e' }}>
          {(['iso', 'vztmpl'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="px-4 py-1.5 rounded-md text-sm transition-colors"
              style={{
                backgroundColor: tab === t ? '#6366f1' : 'transparent',
                color: tab === t ? '#fff' : '#9ca3af',
              }}
            >
              {t === 'iso' ? 'Images ISO' : 'Templates CT'}
            </button>
          ))}
        </div>

        {/* Grid */}
        {images.length === 0
          ? data && !problem && <div className="text-center py-16 text-gray-500">Aucun {tab === 'iso' ? 'ISO' : 'template CT'} trouvé.</div>
          : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {images.map(tmpl => (
                <div key={tmpl.volid} className="card flex flex-col gap-3 hover:border-harmony-400/40 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-lg flex-shrink-0" style={{
                      backgroundColor: isIso ? '#6366f122' : '#10b98122',
                    }}>
                      {isIso
                        ? <HardDrive size={20} style={{ color: '#818cf8' }} />
                        : <Package size={20} style={{ color: '#34d399' }} />
                      }
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{tmpl.name}</p>
                      <p className="text-xs text-gray-500 truncate">{tmpl.storage}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-400">{fmtSize(tmpl.size)}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{
                      backgroundColor: isIso ? '#6366f122' : '#10b98122',
                      color: isIso ? '#818cf8' : '#34d399',
                      border: `1px solid ${isIso ? '#6366f144' : '#10b98144'}`,
                    }}>
                      {isIso ? 'ISO' : 'CT Template'}
                    </span>
                  </div>
                  <button
                    onClick={() => navigate('/create-vm', { state: { clusterId, node, type: isIso ? 'qemu' : 'lxc', image: tmpl.volid } })}
                    className="w-full btn-primary flex items-center justify-center gap-2 text-sm py-1.5"
                  >
                    <Upload size={14} /> {isIso ? 'Créer une VM' : 'Créer un conteneur'}
                  </button>
                </div>
              ))}
            </div>
          )
        }
      </div>
    </div>
  )
}
