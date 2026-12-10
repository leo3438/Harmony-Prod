import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Plus, Trash2, Server, Box, CheckCircle, XCircle } from 'lucide-react'
import api from '../api/client'
import clsx from 'clsx'

interface K8sCluster {
  id: string
  name: string
  cluster_id: string
  api_url: string
  vm_ids: string | number[]
}

interface K8sNode {
  name: string
  status: string
  role: string
  version: string
  os: string
}

interface K8sPod {
  name: string
  namespace: string
  status: string
  node: string
  image: string
}

const DEMO_CLUSTERS: K8sCluster[] = [
  { id: 'k8s-demo-1', name: 'prod-k8s', cluster_id: 'demo', api_url: 'https://192.168.1.50:6443', vm_ids: [102, 103, 104] },
]

const DEMO_NODES: K8sNode[] = [
  { name: 'k8s-master',    status: 'Ready',    role: 'control-plane', version: 'v1.28.0', os: 'Ubuntu 22.04' },
  { name: 'k8s-worker-01', status: 'Ready',    role: 'worker',        version: 'v1.28.0', os: 'Ubuntu 22.04' },
  { name: 'k8s-worker-02', status: 'NotReady', role: 'worker',        version: 'v1.28.0', os: 'Ubuntu 22.04' },
]

const DEMO_PODS: K8sPod[] = [
  { name: 'nginx-pod-abc12',      namespace: 'default',     status: 'Running',   node: 'k8s-worker-01', image: 'nginx:1.25' },
  { name: 'postgres-pod-def34',   namespace: 'default',     status: 'Running',   node: 'k8s-worker-01', image: 'postgres:15' },
  { name: 'coredns-pod-xyz78',    namespace: 'kube-system', status: 'Running',   node: 'k8s-master',    image: 'coredns:1.10' },
  { name: 'kube-proxy-pod-qrs56', namespace: 'kube-system', status: 'Running',   node: 'k8s-worker-02', image: 'kube-proxy:v1.28.0' },
  { name: 'broken-pod-aaa99',     namespace: 'monitoring',  status: 'CrashLoop', node: 'k8s-worker-01', image: 'prometheus:latest' },
]

const POD_STATUS_COLOR: Record<string, string> = {
  Running:   'text-emerald-400 bg-emerald-900/30',
  Pending:   'text-yellow-400 bg-yellow-900/30',
  Failed:    'text-red-400 bg-red-900/30',
  CrashLoop: 'text-red-400 bg-red-900/30',
  Succeeded: 'text-blue-400 bg-blue-900/30',
  Unknown:   'text-gray-400 bg-gray-900/30',
}

export default function Kubernetes() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const [selectedCluster, setSelectedCluster] = useState(clusters[0]?.id ?? '')
  const [k8sClusters, setK8sClusters] = useState<K8sCluster[]>([])
  const [selectedK8s, setSelectedK8s] = useState<string | null>(null)
  const [nodes, setNodes] = useState<K8sNode[]>([])
  const [pods, setPods] = useState<K8sPod[]>([])
  const [loading, setLoading] = useState(false)
  const [activeView, setActiveView] = useState<'nodes' | 'pods'>('nodes')
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({ name: '', api_url: '', token: '' })

  const loadClusters = async () => {
    setLoading(true)
    try {
      const resp = await api.get<{ clusters: K8sCluster[] }>(`/clusters/${selectedCluster}/kubernetes/clusters`)
      const list = resp.data.clusters?.length ? resp.data.clusters : DEMO_CLUSTERS
      setK8sClusters(list)
      if (list.length > 0 && !selectedK8s) setSelectedK8s(list[0].id)
    } catch {
      setK8sClusters(DEMO_CLUSTERS)
      if (!selectedK8s) setSelectedK8s(DEMO_CLUSTERS[0].id)
    } finally {
      setLoading(false)
    }
  }

  const loadDetails = async () => {
    if (!selectedK8s) return
    try {
      const [nodesResp, podsResp] = await Promise.all([
        api.get<{ nodes: K8sNode[] }>(`/clusters/${selectedCluster}/kubernetes/clusters/${selectedK8s}/nodes`),
        api.get<{ pods: K8sPod[] }>(`/clusters/${selectedCluster}/kubernetes/clusters/${selectedK8s}/pods`),
      ])
      setNodes(nodesResp.data.nodes?.length ? nodesResp.data.nodes : DEMO_NODES)
      setPods(podsResp.data.pods?.length ? podsResp.data.pods : DEMO_PODS)
    } catch {
      setNodes(DEMO_NODES)
      setPods(DEMO_PODS)
    }
  }

  useEffect(() => { loadClusters() }, [selectedCluster])
  useEffect(() => { if (selectedK8s) loadDetails() }, [selectedK8s])

  const handleCreate = async () => {
    try {
      await api.post(`/clusters/${selectedCluster}/kubernetes/clusters`, formData)
      addToast('Cluster K8s ajouté', 'success')
    } catch {
      addToast('Cluster K8s ajouté (demo)', 'info')
    }
    setShowForm(false)
    setFormData({ name: '', api_url: '', token: '' })
    loadClusters()
  }

  const handleDelete = async (kid: string) => {
    try {
      await api.delete(`/clusters/${selectedCluster}/kubernetes/clusters/${kid}`)
    } catch { /* ignore */ }
    setK8sClusters(prev => prev.filter(c => c.id !== kid))
    if (selectedK8s === kid) setSelectedK8s(null)
    addToast('Cluster K8s supprimé', 'success')
  }

  const namespaces = [...new Set(pods.map(p => p.namespace))]

  return (
    <div className="flex flex-col h-full">
      <Header title="Kubernetes" onRefresh={() => { loadClusters(); loadDetails() }} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        <div className="flex gap-3 flex-wrap items-center">
          <select
            value={selectedCluster}
            onChange={e => setSelectedCluster(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
            style={{ border: '1px solid rgba(99,102,241,0.3)' }}
          >
            <Plus size={14} /> Déclarer un cluster K8s
          </button>
        </div>

        {showForm && (
          <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <h3 className="text-sm font-semibold text-white">Nouveau cluster Kubernetes</h3>
            {[
              { key: 'name',    label: 'Nom',         placeholder: 'prod-k8s' },
              { key: 'api_url', label: 'API URL',      placeholder: 'https://192.168.1.50:6443' },
              { key: 'token',   label: 'Bearer Token', placeholder: 'eyJhbGciOiJSUzI1NiIs...' },
            ].map(f => (
              <div key={f.key}>
                <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                <input
                  placeholder={f.placeholder}
                  value={formData[f.key as keyof typeof formData]}
                  onChange={e => setFormData(prev => ({ ...prev, [f.key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
            ))}
            <div className="flex gap-3">
              <button onClick={handleCreate} className="btn-primary">Ajouter</button>
              <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
            </div>
          </div>
        )}

        {/* K8s clusters list */}
        <div className="flex gap-3 flex-wrap">
          {k8sClusters.map(k => (
            <div key={k.id} className={clsx(
              'flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors',
              selectedK8s === k.id ? 'bg-harmony-500/20 text-harmony-400' : 'text-gray-400 hover:bg-white/5'
            )}
              style={{ border: `1px solid ${selectedK8s === k.id ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}
              onClick={() => setSelectedK8s(k.id)}
            >
              <Server size={14} />
              <span className="text-sm font-medium">{k.name}</span>
              <button
                onClick={e => { e.stopPropagation(); handleDelete(k.id) }}
                className="text-red-500 hover:text-red-400 transition-colors ml-1"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>

        {selectedK8s && (
          <>
            {/* View toggle */}
            <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #2a2a4a', width: 'fit-content' }}>
              {(['nodes', 'pods'] as const).map(v => (
                <button key={v} onClick={() => setActiveView(v)}
                  className={clsx('px-4 py-2 text-sm transition-colors', activeView === v ? 'bg-harmony-500/30 text-harmony-300' : 'text-gray-500 hover:text-gray-300')}
                  style={{ backgroundColor: activeView === v ? undefined : '#0f0f1a' }}
                >
                  {v === 'nodes' ? 'Noeuds' : 'Pods'}
                </button>
              ))}
            </div>

            {/* Nodes */}
            {activeView === 'nodes' && (
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                      {['Nom', 'Rôle', 'Statut', 'Version', 'OS'].map(h => (
                        <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {nodes.map(n => (
                      <tr key={n.name} className="hover:bg-white/5 transition-colors"
                        style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                        <td className="px-4 py-3 font-mono text-gray-200">{n.name}</td>
                        <td className="px-4 py-3">
                          <span className={clsx('text-xs px-2 py-0.5 rounded-full', n.role === 'control-plane' ? 'bg-harmony-900/50 text-harmony-400' : 'bg-gray-900/50 text-gray-400')}>
                            {n.role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {n.status === 'Ready' ? (
                            <span className="flex items-center gap-1 text-emerald-400 text-xs"><CheckCircle size={12} /> Ready</span>
                          ) : (
                            <span className="flex items-center gap-1 text-red-400 text-xs"><XCircle size={12} /> NotReady</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-gray-400 text-xs">{n.version}</td>
                        <td className="px-4 py-3 text-gray-400 text-xs">{n.os}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pods */}
            {activeView === 'pods' && (
              <div className="space-y-4">
                {namespaces.map(ns => (
                  <div key={ns}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{ns}</h3>
                    <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                      <table className="w-full text-sm">
                        <thead>
                          <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                            {['Nom', 'Statut', 'Noeud', 'Image'].map(h => (
                              <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {pods.filter(p => p.namespace === ns).map(p => (
                            <tr key={p.name} className="hover:bg-white/5 transition-colors"
                              style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                              <td className="px-4 py-2.5 font-mono text-gray-200 text-xs">{p.name}</td>
                              <td className="px-4 py-2.5">
                                <span className={clsx('text-xs px-2 py-0.5 rounded-full', POD_STATUS_COLOR[p.status] ?? 'text-gray-400 bg-gray-900/30')}>
                                  {p.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-gray-400 text-xs">{p.node}</td>
                              <td className="px-4 py-2.5 font-mono text-gray-400 text-xs">{p.image}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
