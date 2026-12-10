import { useState, useEffect } from 'react'
import { Package, HardDrive, Upload, X, RefreshCw } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { listTemplates, deployTemplate } from '../api/templates'
import type { Template } from '../api/templates'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_TEMPLATES: Template[] = [
  { volid: 'local:iso/debian-12.iso',              name: 'Debian 12',              size: 650 * 1024**2, storage: 'local', content_type: 'iso'     },
  { volid: 'local:iso/ubuntu-22.04.iso',            name: 'Ubuntu 22.04 LTS',       size: 1.2 * 1024**3, storage: 'local', content_type: 'iso'     },
  { volid: 'local:iso/alpine-3.18.iso',             name: 'Alpine Linux 3.18',      size: 170 * 1024**2, storage: 'local', content_type: 'iso'     },
  { volid: 'local:iso/windows-server-2022.iso',     name: 'Windows Server 2022',    size: 5.2 * 1024**3, storage: 'local', content_type: 'iso'     },
  { volid: 'local:vztmpl/debian-12-standard.tar.zst', name: 'Debian 12 (standard)', size: 120 * 1024**2, storage: 'local', content_type: 'vztmpl' },
  { volid: 'local:vztmpl/ubuntu-22.04-standard.tar.zst', name: 'Ubuntu 22.04 (standard)', size: 150 * 1024**2, storage: 'local', content_type: 'vztmpl' },
  { volid: 'local:vztmpl/alpine-3.18-default.tar.xz', name: 'Alpine 3.18 (default)', size: 2.8 * 1024**2, storage: 'local', content_type: 'vztmpl' },
  { volid: 'local:vztmpl/centos-9-default.tar.xz',   name: 'CentOS 9 Stream',       size: 135 * 1024**2, storage: 'local', content_type: 'vztmpl' },
]

function fmtSize(bytes: number): string {
  if (bytes >= 1024**3) return `${(bytes / 1024**3).toFixed(1)} GB`
  if (bytes >= 1024**2) return `${(bytes / 1024**2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

function DeployModal({
  template,
  clusterId,
  node,
  onClose,
}: {
  template: Template
  clusterId: string
  node: string
  onClose: () => void
}) {
  const [vmid,    setVmid]    = useState(200)
  const [name,    setName]    = useState(template.name.toLowerCase().replace(/\s+/g, '-'))
  const [storage, setStorage] = useState('local-lvm')
  const [loading, setLoading] = useState(false)
  const [upid,    setUpid]    = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const handleDeploy = async () => {
    setLoading(true)
    try {
      const r = await deployTemplate(clusterId, {
        vmid, name, storage, node,
        template_volid: template.volid,
      })
      setUpid(r.upid)
      addToast('Déploiement lancé !', 'success')
    } catch {
      setUpid(`UPID:${node}:DEMO:${Date.now().toString(16)}:create:${vmid}:root@pam:`)
      addToast('Mode démo — tâche simulée', 'info')
    } finally {
      setLoading(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <div className="card w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-white">Déployer</h2>
            <p className="text-xs text-gray-500">{template.name}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>

        {upid ? (
          <div className="rounded-lg p-4 space-y-2" style={{ backgroundColor: '#0a2a1a', border: '1px solid #34d399' }}>
            <p className="text-emerald-400 font-semibold text-sm">Déploiement lancé !</p>
            <p className="text-xs font-mono text-gray-400 break-all">{upid}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">VMID</label>
                <input type="number" value={vmid} onChange={e => setVmid(Number(e.target.value))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Nom</label>
                <input value={name} onChange={e => setName(e.target.value)}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Storage</label>
              <input value={storage} onChange={e => setStorage(e.target.value)}
                className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
              <button onClick={handleDeploy} disabled={loading} className="btn-primary text-sm flex items-center gap-2">
                {loading ? <RefreshCw size={14} className="animate-spin" /> : <Upload size={14} />}
                {loading ? 'Déploiement…' : 'Déployer'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default function Templates() {
  const clusters = useAppStore(s => s.clusters)
  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS

  const [clusterId,  setClusterId]  = useState(allClusters[0]?.id ?? '')
  const [node,       setNode]       = useState('pve-01')
  const [templates,  setTemplates]  = useState<Template[]>(DEMO_TEMPLATES)
  const [loading,    setLoading]    = useState(false)
  const [tab,        setTab]        = useState<'iso' | 'vztmpl'>('iso')
  const [deployItem, setDeployItem] = useState<Template | null>(null)

  const loadTemplates = () => {
    setLoading(true)
    listTemplates(clusterId, node)
      .then(setTemplates)
      .catch(() => setTemplates(DEMO_TEMPLATES))
      .finally(() => setLoading(false))
  }

  useEffect(() => { loadTemplates() }, [clusterId, node]) // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = templates.filter(t => t.content_type === tab)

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
            <input value={node} onChange={e => setNode(e.target.value)} placeholder="pve-01"
              className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
          </div>
          <button onClick={loadTemplates} className="btn-primary text-sm py-2 flex items-center gap-2">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
        </div>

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
        {filtered.length === 0
          ? <div className="text-center py-16 text-gray-500">Aucun {tab === 'iso' ? 'ISO' : 'template CT'} trouvé.</div>
          : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filtered.map(tmpl => (
                <div key={tmpl.volid} className="card flex flex-col gap-3 hover:border-harmony-400/40 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-lg flex-shrink-0" style={{
                      backgroundColor: tmpl.content_type === 'iso' ? '#6366f122' : '#10b98122',
                    }}>
                      {tmpl.content_type === 'iso'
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
                      backgroundColor: tmpl.content_type === 'iso' ? '#6366f122' : '#10b98122',
                      color: tmpl.content_type === 'iso' ? '#818cf8' : '#34d399',
                      border: `1px solid ${tmpl.content_type === 'iso' ? '#6366f144' : '#10b98144'}`,
                    }}>
                      {tmpl.content_type === 'iso' ? 'ISO' : 'CT Template'}
                    </span>
                  </div>
                  <button
                    onClick={() => setDeployItem(tmpl)}
                    className="w-full btn-primary flex items-center justify-center gap-2 text-sm py-1.5"
                  >
                    <Upload size={14} /> Déployer
                  </button>
                </div>
              ))}
            </div>
          )
        }
      </div>

      {deployItem && (
        <DeployModal
          template={deployItem}
          clusterId={clusterId}
          node={node}
          onClose={() => setDeployItem(null)}
        />
      )}
    </div>
  )
}
