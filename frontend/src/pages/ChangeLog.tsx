import { tint } from '../theme/colors'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import {
  Plus, Trash2, X, Save,
  Rocket, Shield, Settings, Wrench, Network, AlertTriangle, HardDrive,
  Calendar
} from '../components/ui/icon'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT = { backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }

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
  critical: { bg: 'color-mix(in srgb, var(--err) 13%, transparent)', text: 'var(--err)' },
  high:     { bg: 'color-mix(in srgb, var(--warn) 13%, transparent)', text: 'var(--warn)' },
  medium:   { bg: 'color-mix(in srgb, var(--warn) 13%, transparent)', text: 'var(--warn)' },
  low:      { bg: 'color-mix(in srgb, var(--ok) 13%, transparent)', text: 'var(--ok)' },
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
  deploy: 'var(--acc)', security: 'var(--err)', config: 'var(--acc)',
  maintenance: 'var(--warn)', network: 'var(--ok)', incident: 'var(--err)', backup: 'var(--acc)',
}

const EMPTY_FORM: Partial<Change> = {
  title: '', category: 'config', severity: 'medium', vm_name: '', cluster_id: '',
  description: '', ticket: '', author: '', status: 'done',
}

const now = new Date()

function startOfDay(d: Date) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
function startOfWeek(d: Date) { const s = startOfDay(d); s.setDate(s.getDate() - s.getDay()); return s }

export default function ChangeLog() {
  const addToast = useAppStore(s => s.addToast)
  const { clusters, selectedCluster } = useAppStore()

  const [changes, setChanges] = useState<Change[]>([])
  const [error, setError] = useState<string | null>(null)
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
      .then(r => { setChanges(r.data); setError(null) })
      .catch(e => { setChanges([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [selectedCluster])

  const createChange = async () => {
    try {
      const { data } = await api.post<Change>('/changes', form)
      setChanges(prev => [data, ...prev])
      addToast('Changement enregistré', 'success')
      setModal(false); setForm(EMPTY_FORM)
    } catch (e) {
      addToast(`Changement non enregistré : ${errorMessage(e)}`, 'error')
    }
  }

  const remove = async (id: string, title: string) => {
    if (!confirm(`Supprimer « ${title} » du journal ?`)) return
    try {
      await api.delete(`/changes/${id}`)
      setChanges(prev => prev.filter(c => c.id !== id))
      addToast('Changement supprimé', 'success')
    } catch (e) {
      addToast(`Changement non supprimé : ${errorMessage(e)}`, 'error')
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

      <div className="px-4 md:px-6 pt-4 pb-16 space-y-6">
        <LoadError message={error} />
        {/* Top bar */}
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div className="flex flex-wrap gap-2 items-center">
            {/* Category filter */}
            <div className="flex gap-1">
              {['all', ...CATEGORIES].map(c => (
                <button key={c} onClick={() => setFilterCategory(c)}
                  className="px-2.5 py-1 rounded-full text-xs font-medium transition-colors capitalize"
                  style={filterCategory === c
                    ? { backgroundColor: CAT_COLOR[c] ?? 'var(--acc)', color: '#fff' }
                    : { backgroundColor: 'var(--side)', color: 'var(--mut)', border: '1px solid var(--line)' }
                  }
                >
                  {c === 'all' ? 'Toutes catégories' : c}
                </button>
              ))}
            </div>
          </div>
          <button onClick={() => { setForm({ ...EMPTY_FORM, cluster_id: selectedCluster ?? '' }); setModal(true) }} className="btn bp">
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
                  ? (sc ? { backgroundColor: sc.bg, color: sc.text, border: `1px solid ${sc.text}` } : { backgroundColor: 'var(--acc)', color: '#fff' })
                  : { backgroundColor: 'var(--side)', color: 'var(--mut)', border: '1px solid var(--line)' }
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
            { label: "Aujourd'hui", count: countToday, color: 'var(--acc)', icon: <Calendar size={20} /> },
            { label: 'Cette semaine', count: countWeek, color: 'var(--acc)', icon: <Calendar size={20} /> },
            { label: 'Critiques (total)', count: countCritical, color: 'var(--err)', icon: <AlertTriangle size={20} /> },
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
          <div className="absolute left-3 top-0 bottom-0 w-px" style={{ backgroundColor: 'var(--line)' }} />

          <div className="space-y-4">
            {filtered.length === 0 && (
              <p className="text-sm text-gray-600 text-center py-8">Aucun changement trouvé</p>
            )}
            {filtered.map(c => {
              const sc = SEV_COLOR[c.severity] ?? { bg: 'color-mix(in srgb, var(--acc) 13%, transparent)', text: 'var(--acc)' }
              const catColor = CAT_COLOR[c.category] ?? 'var(--acc)'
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
                        <span className="px-2 py-0.5 rounded text-xs capitalize" style={{ backgroundColor: tint(catColor, '22'), color: catColor }}>{c.category}</span>
                        {c.ticket && (
                          <span className="px-2 py-0.5 rounded text-xs font-mono" style={{ backgroundColor: 'var(--side)', color: 'var(--acc)', border: '1px solid var(--line)' }}>{c.ticket}</span>
                        )}
                      </div>
                      <button title={`Supprimer ${c.title}`} onClick={() => remove(c.id, c.title)} className="p-1.5 rounded transition-colors hover:bg-red-500/10 text-gray-600 hover:text-red-400">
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
                      {c.cluster_id && <span>· {clusters.find(k => k.id === c.cluster_id)?.name ?? c.cluster_id}</span>}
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
                <input value={form.title} onChange={e => setF('title', e.target.value)} className="field w-full" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Catégorie</label>
                  <select value={form.category} onChange={e => setF('category', e.target.value)} className="field w-full">
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Sévérité</label>
                  <select value={form.severity} onChange={e => setF('severity', e.target.value)} className="field w-full">
                    {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">VM / Hôte</label>
                  <input value={form.vm_name} onChange={e => setF('vm_name', e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Ticket (optionnel)</label>
                  <input value={form.ticket} onChange={e => setF('ticket', e.target.value)} placeholder="OPS-xxx" className="field w-full" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Auteur</label>
                  <input placeholder="Vous" value={form.author} onChange={e => setF('author', e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Cluster</label>
                  <select value={form.cluster_id} onChange={e => setF('cluster_id', e.target.value)} className="field w-full">
                    <option value="">Tous</option>
                    {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Description</label>
                <textarea rows={3} value={form.description} onChange={e => setF('description', e.target.value)} className="field-area w-full resize-none" />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400" style={{ border: '1px solid var(--line)' }}>Annuler</button>
              <button onClick={createChange} className="btn bp">
                <Save size={14} /> Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
