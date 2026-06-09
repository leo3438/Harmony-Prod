import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import {
  Plus, Trash2, X, Save,
  Rocket, Shield, Settings, Wrench, Network, AlertTriangle, HardDrive,
  Calendar
} from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

interface Change {
  id: string
  ts: string
  author: string
  category: string
  severity: string
  vm_name: string
  cluster_id: string
  title: string
  description: string
  status: string
  ticket: string
}

const CATEGORIES = ['config', 'deploy', 'security', 'maintenance', 'network', 'incident', 'backup']
const SEVERITIES  = ['low', 'medium', 'high', 'critical']

const SEV_COLOR: Record<string, { bg: string; text: string }> = {
  critical: { bg: '#ef444422', text: '#ef4444' },
  high:     { bg: '#f9731622', text: '#f97316' },
  medium:   { bg: '#eab30822', text: '#eab308' },
  low:      { bg: '#10b98122', text: '#10b981' },
}

const CAT_ICON: Record<string, React.ReactNode> = {
  deploy:      <Rocket size={14} />,
  security:    <Shield size={14} />,
  config:      <Settings size={14} />,
  maintenance: <Wrench size={14} />,
  network:     <Network size={14} />,
  incident:    <AlertTriangle size={14} />,
  backup:      <HardDrive size={14} />,
}

const CAT_COLOR: Record<string, string> = {
  deploy: '#6366f1', security: '#ef4444', config: '#0891b2',
  maintenance: '#f59e0b', network: '#10b981', incident: '#dc2626', backup: '#8b5cf6',
}

const now = new Date()
const DEMO_CHANGES: Change[] = [
  { id: '1', ts: new Date(now.getTime()-1800000).toISOString(), author: 'Alice', category: 'deploy', severity: 'medium', vm_name: 'web-prod-01', cluster_id: 'pve-prod', title: 'Déploiement nginx 1.26.1', description: 'Mise à jour nginx vers la version 1.26.1 pour corriger CVE-2024-7347', status: 'done', ticket: 'OPS-142' },
  { id: '2', ts: new Date(now.getTime()-7200000).toISOString(), author: 'Bob', category: 'security', severity: 'critical', vm_name: 'db-postgres-01', cluster_id: 'pve-prod', title: 'Patch sécurité PostgreSQL 16.4', description: 'Application du patch critique PostgreSQL CVE-2024-10978', status: 'done', ticket: 'SEC-88' },
  { id: '3', ts: new Date(now.getTime()-86400000).toISOString(), author: 'Charlie', category: 'maintenance', severity: 'low', vm_name: '', cluster_id: 'pve-prod', title: 'Redémarrage planifié pve01', description: 'Redémarrage du nœud pve01 après mise à jour du kernel', status: 'done', ticket: '' },
  { id: '4', ts: new Date(now.getTime()-172800000).toISOString(), author: 'Alice', category: 'config', severity: 'high', vm_name: 'nginx-lb', cluster_id: 'pve-prod', title: 'Modification règles firewall', description: 'Ouverture port 8443 pour le nouveau service d\'API', status: 'done', ticket: 'OPS-138' },
  { id: '5', ts: new Date(now.getTime()-259200000).toISOString(), author: 'Dave', category: 'backup', severity: 'low', vm_name: 'app-staging', cluster_id: 'pve-dev', title: 'Ajout backup quotidien app-staging', description: 'Configuration d\'un backup quotidien à 02h00 avec rétention 7 jours', status: 'done', ticket: '' },
]

const EMPTY_FORM: Partial<Change> = {
  title: '', category: 'config', severity: 'medium', vm_name: '', cluster_id: '',
  description: '', ticket: '', author: '', status: 'done',
}

function startOfDay(d: Date) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
function startOfWeek(d: Date) { const s = startOfDay(d); s.setDate(s.getDate() - s.getDay()); return s }

export default function ChangeLog() {
  const addToast = useAppStore(s => s.addToast)
  const { clusters, selectedCluster } = useAppStore()

  const [changes, setChanges] = useState<Change[]>(DEMO_CHANGES)
  const [loading, setLoading] = useState(false)
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState<Partial<Change>>(EMPTY_FORM)
  const [filterCategory, setFilterCategory] = useState<string>('all')
  const [filterSeverity, setFilterSeverity] = useState<string>('all')

  const load = () => {
    setLoading(true)
    const params: Record<string, string> = {}
    if (selectedCluster) params.cluster_id = selectedCluster
    api.get<Change[]>('/changes', { params })
      .then(r => setChanges(r.data))
      .catch(() => setChanges(DEMO_CHANGES))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [selectedCluster])

  const createChange = async () => {
    try {
      const { data } = await api.post<Change>('/changes', form)
      setChanges(prev => [data, ...prev])
      addToast({ id: Date.now().toString(), message: 'Changement enregistré', type: 'success' })
      setModal(false); setForm(EMPTY_FORM)
    } catch {
      addToast({ id: Date.now().toString(), message: 'Erreur lors de l\'enregistrement', type: 'error' })
    }
  }

  const remove = async (id: string) => {
    try {
      await api.delete(`/changes/${id}`)
      setChanges(prev => prev.filter(c => c.id !== id))
      addToast({ id: Date.now().toString(), message: 'Changement supprimé', type: 'success' })
    } catch {
      addToast({ id: Date.now().toString(), message: 'Erreur suppression', type: 'error' })
    }
  }

  const filtered = changes
    .filter(c => filterCategory === 'all' || c.category === filterCategory)
    .filter(c => filterSeverity === 'all' || c.severity === filterSeverity)
    .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime())

  const today = startOfDay(now).getTime()
  const week  = startOfWeek(now).getTime()
  const countToday    = changes.filter(c => new Date(c.ts).getTime() >= today).length
  const countWeek     = changes.filter(c => new Date(c.ts).getTime() >= week).length
  const countCritical = changes.filter(c => c.severity === 'critical').length

  const setF = (k: keyof Change, v: string) => setForm(f => ({ ...f, [k]: v }))

  return (
    <div className="flex-1 overflow-auto">
      <Header title="Change Log" subtitle="Journal des changements d'infrastructure" />

      <div className="p-6 space-y-6">
        {/* Top bar */}
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div className="flex flex-wrap gap-2 items-center">
            {/* Category filter */}
            <div className="flex gap-1">
              {['all', ...CATEGORIES].map(c => (
                <button key={c} onClick={() => setFilterCategory(c)}
                  className="px-2.5 py-1 rounded-full text-xs font-medium transition-colors capitalize"
                  style={filterCategory === c
                    ? { backgroundColor: CAT_COLOR[c] ?? '#6366f1', color: '#fff' }
                    : { backgroundColor: '#1e1e3a', color: '#94a3b8', border: '1px solid #2a2a4a' }
                  }
                >
                  {c === 'all' ? 'Toutes catégories' : c}
                </button>
              ))}
            </div>
          </div>
          <button onClick={() => { setForm(EMPTY_FORM); setModal(true) }} className="btn-primary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium">
            <Plus size={15} /> Enregistrer un changement
          </button>
        </div>

        {/* Severity filter */}
        <div className="flex gap-2">
          {['all', ...SEVERITIES].map(s => {
            const sc = SEV_COLOR[s]
            return (
              <button key={s} onClick={() => setFilterSeverity(s)}
                className="px-2.5 py-1 rounded-full text-xs font-medium capitalize"
                style={filterSeverity === s
                  ? (sc ? { backgroundColor: sc.bg, color: sc.text, border: `1px solid ${sc.text}` } : { backgroundColor: '#6366f1', color: '#fff' })
                  : { backgroundColor: '#1e1e3a', color: '#94a3b8', border: '1px solid #2a2a4a' }
                }
              >
                {s === 'all' ? 'Toutes sévérités' : s}
              </button>
            )
          })}
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: "Aujourd'hui", count: countToday, color: '#6366f1', icon: <Calendar size={20} /> },
            { label: 'Cette semaine', count: countWeek, color: '#0891b2', icon: <Calendar size={20} /> },
            { label: 'Critiques (total)', count: countCritical, color: '#ef4444', icon: <AlertTriangle size={20} /> },
          ].map(k => (
            <div key={k.label} style={CARD} className="rounded-xl p-4 flex items-center gap-3">
              <span style={{ color: k.color }}>{k.icon}</span>
              <div>
                <p className="text-2xl font-bold text-white">{k.count}</p>
                <p className="text-xs text-gray-400">{k.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Timeline */}
        <div className="relative pl-8">
          {/* Vertical line */}
          <div className="absolute left-3 top-0 bottom-0 w-px" style={{ backgroundColor: '#2a2a4a' }} />

          <div className="space-y-4">
            {filtered.length === 0 && (
              <p className="text-sm text-gray-600 text-center py-8">Aucun changement trouvé</p>
            )}
            {filtered.map(c => {
              const sc = SEV_COLOR[c.severity] ?? { bg: '#6366f122', text: '#6366f1' }
              const catColor = CAT_COLOR[c.category] ?? '#6366f1'
              return (
                <div key={c.id} className="relative">
                  {/* Dot */}
                  <div
                    className="absolute -left-5 w-3 h-3 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: catColor, top: '14px', transform: 'translateX(-50%)' }}
                  />

                  <div style={CARD} className="rounded-xl p-4">
                    <div className="flex flex-wrap items-start gap-2 justify-between">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span style={{ color: catColor }}>{CAT_ICON[c.category]}</span>
                        <span className="font-semibold text-white">{c.title}</span>
                        <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: sc.bg, color: sc.text }}>{c.severity}</span>
                        <span className="px-2 py-0.5 rounded text-xs capitalize" style={{ backgroundColor: catColor + '22', color: catColor }}>{c.category}</span>
                        {c.ticket && (
                          <span className="px-2 py-0.5 rounded text-xs font-mono" style={{ backgroundColor: '#1e1e3a', color: '#818cf8', border: '1px solid #2a2a4a' }}>{c.ticket}</span>
                        )}
                      </div>
                      <button onClick={() => remove(c.id)} className="p-1.5 rounded transition-colors hover:bg-red-500/10 text-gray-600 hover:text-red-400">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    {c.description && (
                      <p className="text-sm text-gray-400 mt-1">{c.description}</p>
                    )}
                    <div className="flex flex-wrap gap-3 mt-2 text-xs text-gray-500">
                      <span>{new Date(c.ts).toLocaleString('fr-FR')}</span>
                      {c.author && <span>· par <span className="text-gray-400">{c.author}</span></span>}
                      {c.vm_name && <span>· <span className="text-gray-400">{c.vm_name}</span></span>}
                      {c.cluster_id && <span>· {c.cluster_id}</span>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <div style={{ ...CARD, width: 540 }} className="rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">Enregistrer un changement</h3>
              <button onClick={() => setModal(false)} className="text-gray-500 hover:text-white"><X size={18} /></button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Titre *</label>
                <input value={form.title} onChange={e => setF('title', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Catégorie</label>
                  <select value={form.category} onChange={e => setF('category', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT}>
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Sévérité</label>
                  <select value={form.severity} onChange={e => setF('severity', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT}>
                    {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">VM / Hôte</label>
                  <input value={form.vm_name} onChange={e => setF('vm_name', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Ticket (optionnel)</label>
                  <input value={form.ticket} onChange={e => setF('ticket', e.target.value)} placeholder="OPS-xxx" className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Auteur</label>
                  <input value={form.author} onChange={e => setF('author', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Cluster</label>
                  <input value={form.cluster_id} onChange={e => setF('cluster_id', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Description</label>
                <textarea rows={3} value={form.description} onChange={e => setF('description', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none resize-none" style={INPUT} />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              <button onClick={createChange} className="btn-primary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium">
                <Save size={14} /> Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
