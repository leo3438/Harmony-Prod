import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { listDrPlans, createDrPlan, updateDrPlan, deleteDrPlan, testDrPlan } from '../api/sysadmin'
import type { DrPlan } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'
import { Shield, Plus, Trash2, Edit2, Play, CheckCircle, Clock, AlertTriangle, Save } from 'lucide-react'
import { ExportPdfButton } from '../components/ui/ExportPdfButton'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

const EMPTY: Partial<DrPlan> = {
  name: '', description: '', rto_minutes: 60, rpo_minutes: 30,
  steps: '1. Vérifier les sauvegardes\n2. Préparer l\'environnement cible\n3. Restaurer les données\n4. Vérifier les services\n5. Valider le plan de reprise',
  responsible: '', vm_names: '', priority: 'medium'
}

const PRIORITY_COLOR: Record<string, string> = { critical: '#ef4444', high: '#f97316', medium: '#f59e0b', low: '#10b981' }

export default function DrPlan() {
  const [plans, setPlans] = useState<DrPlan[]>([])
  const [selected, setSelected] = useState<DrPlan | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Partial<DrPlan>>(EMPTY)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const load = () => {
    setLoading(true)
    listDrPlans()
      .then(p => { setPlans(p); setError(null) })
      .catch(e => { setPlans([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const openNew = () => { setForm(EMPTY); setSelected(null); setEditing(true) }
  const openEdit = (p: DrPlan) => { setForm(p); setEditing(true) }

  const save = async () => {
    try {
      if (form.id) {
        const p = await updateDrPlan(form.id, form)
        setPlans(prev => prev.map(x => x.id === p.id ? p : x))
        setSelected(p)
      } else {
        const p = await createDrPlan(form)
        setPlans(prev => [p, ...prev])
        setSelected(p)
      }
      setEditing(false)
      addToast('Plan DR sauvegardé', 'success')
    } catch (e) { addToast(`Plan non sauvegardé : ${errorMessage(e)}`, 'error') }
  }

  const del = async (id: string) => {
    if (!confirm('Supprimer ce plan de reprise ?')) return
    try {
      await deleteDrPlan(id)
      setPlans(prev => prev.filter(p => p.id !== id))
      if (selected?.id === id) setSelected(null)
      addToast('Plan DR supprimé', 'info')
    } catch (e) {
      addToast(`Plan non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const runTest = async (plan: DrPlan) => {
    setTesting(plan.id)
    try {
      const updated = await testDrPlan(plan.id)
      setPlans(prev => prev.map(p => p.id === plan.id ? updated : p))
      setSelected(s => s?.id === plan.id ? updated : s)
      if (updated.test_result === 'pass') addToast(`Plan « ${plan.name} » : sauvegardes à jour`, 'success')
      else addToast(`Plan « ${plan.name} » : des machines ne sont pas couvertes`, 'error')
    } catch (e) {
      addToast(`Contrôle impossible : ${errorMessage(e)}`, 'error')
    } finally { setTesting(null) }
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Plans DR" loading={loading} onRefresh={load} />
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Left panel */}
        <aside className="w-full md:w-72 flex-shrink-0 flex flex-col border-b md:border-b-0 md:border-r" style={{ backgroundColor: '#0d0d18', borderColor: '#2a2a4a' }}>
          <div className="p-3 border-b" style={{ borderColor: '#2a2a4a' }}>
            <button onClick={openNew} className="w-full btn-primary flex items-center justify-center gap-2 text-sm py-2">
              <Plus size={14} /> Nouveau plan DR
            </button>
            <ExportPdfButton endpoint="/sysadmin-report/pdf" filename="rapport_dr.pdf" label="Export PDF" className="w-full justify-center text-xs py-1.5" />
          </div>
          <div className="flex-1 overflow-y-auto py-2 space-y-1 px-2">
            {plans.map(p => (
              <button key={p.id} onClick={() => { setSelected(p); setEditing(false) }}
                className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors ${selected?.id === p.id ? 'bg-harmony-500/20' : 'hover:bg-[#1a1a2e]'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                    style={{ color: PRIORITY_COLOR[p.priority] ?? '#f59e0b', backgroundColor: `${PRIORITY_COLOR[p.priority] ?? '#f59e0b'}20` }}>
                    {p.priority}
                  </span>
                  {p.test_result === 'pass' && <CheckCircle size={10} className="text-emerald-400" />}
                  {p.test_result === 'fail' && <AlertTriangle size={10} className="text-red-400" />}
                </div>
                <p className="text-sm text-gray-200 truncate">{p.name}</p>
                <p className="text-xs text-gray-500 mt-0.5">RTO {p.rto_minutes}min · RPO {p.rpo_minutes}min</p>
              </button>
            ))}
            {plans.length === 0 && <p className="text-center text-xs text-gray-600 py-8">Aucun plan DR</p>}
          </div>
        </aside>

        {/* Right panel */}
        <main className="flex-1 overflow-auto">
          <LoadError message={error} />
          {editing ? (
            <div className="p-6 space-y-4 max-w-3xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">{form.id ? 'Modifier' : 'Nouveau'} plan DR</h2>
                <div className="flex gap-2">
                  <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
                  <button onClick={save} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm btn-primary">
                    <Save size={13} /> Sauvegarder
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Nom du plan</label>
                  <input value={form.name ?? ''} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">RTO (minutes)</label>
                  <input type="number" value={form.rto_minutes ?? 60} onChange={e => setForm(p => ({ ...p, rto_minutes: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">RPO (minutes)</label>
                  <input type="number" value={form.rpo_minutes ?? 30} onChange={e => setForm(p => ({ ...p, rpo_minutes: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Priorité</label>
                  <select value={form.priority ?? 'medium'} onChange={e => setForm(p => ({ ...p, priority: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none" style={INPUT}>
                    {['critical', 'high', 'medium', 'low'].map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Responsable</label>
                  <input value={form.responsible ?? ''} onChange={e => setForm(p => ({ ...p, responsible: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">VMs concernées (séparées par virgule)</label>
                  <input value={form.vm_names ?? ''} onChange={e => setForm(p => ({ ...p, vm_names: e.target.value }))}
                    placeholder="nginx-prod, db-master, api-gateway"
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Description</label>
                  <input value={form.description ?? ''} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Étapes de reprise</label>
                  <textarea rows={12} value={form.steps ?? ''} onChange={e => setForm(p => ({ ...p, steps: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 font-mono outline-none focus:ring-1 focus:ring-harmony-500 resize-none" style={INPUT} />
                </div>
              </div>
            </div>
          ) : selected ? (
            <div className="p-6 max-w-3xl space-y-6">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs px-2 py-0.5 rounded font-medium"
                      style={{ color: PRIORITY_COLOR[selected.priority] ?? '#f59e0b', backgroundColor: `${PRIORITY_COLOR[selected.priority] ?? '#f59e0b'}20` }}>
                      {selected.priority}
                    </span>
                    {selected.test_result === 'pass' && (
                      <span className="flex items-center gap-1 text-xs text-emerald-400 px-1.5 py-0.5 rounded" style={{ backgroundColor: '#10b98120' }}>
                        <CheckCircle size={10} /> Sauvegardes OK
                      </span>
                    )}
                    {selected.test_result === 'fail' && (
                      <span className="flex items-center gap-1 text-xs text-red-400 px-1.5 py-0.5 rounded" style={{ backgroundColor: '#ef444420' }}>
                        <AlertTriangle size={10} /> Contrôle échoué
                      </span>
                    )}
                  </div>
                  <h1 className="text-xl font-bold text-white">{selected.name}</h1>
                  {selected.description && <p className="text-sm text-gray-400 mt-1">{selected.description}</p>}
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => runTest(selected)} disabled={testing === selected.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-emerald-400 hover:bg-emerald-900/20 transition-colors disabled:opacity-50"
                    style={{ border: '1px solid rgba(16,185,129,0.3)' }}>
                    <Play size={11} /> {testing === selected.id ? 'Contrôle…' : 'Contrôler les sauvegardes'}
                  </button>
                  <button onClick={() => openEdit(selected)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                    style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
                    <Edit2 size={12} /> Modifier
                  </button>
                  <button onClick={() => del(selected.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-900/20 transition-colors"
                    style={{ border: '1px solid rgba(248,113,113,0.2)' }}>
                    <Trash2 size={12} /> Supprimer
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="rounded-xl p-4" style={CARD}>
                  <div className="flex items-center gap-2 mb-1"><Clock size={13} className="text-harmony-400" /><span className="text-xs text-gray-400">RTO</span></div>
                  <p className="text-2xl font-bold text-white">{selected.rto_minutes}<span className="text-sm text-gray-500 ml-1">min</span></p>
                </div>
                <div className="rounded-xl p-4" style={CARD}>
                  <div className="flex items-center gap-2 mb-1"><Shield size={13} className="text-harmony-400" /><span className="text-xs text-gray-400">RPO</span></div>
                  <p className="text-2xl font-bold text-white">{selected.rpo_minutes}<span className="text-sm text-gray-500 ml-1">min</span></p>
                </div>
                <div className="rounded-xl p-4" style={CARD}>
                  <div className="flex items-center gap-2 mb-1"><CheckCircle size={13} className="text-gray-400" /><span className="text-xs text-gray-400">Dernier contrôle</span></div>
                  <p className="text-sm font-medium text-white">{selected.last_tested ? new Date(selected.last_tested).toLocaleString('fr-FR') : '—'}</p>
                </div>
              </div>

              {selected.test_details.length > 0 && (
                <div className="rounded-xl p-4 space-y-2" style={CARD}>
                  <p className="text-xs text-gray-400">Résultat du contrôle</p>
                  {selected.test_details.map(d => (
                    <p key={d.vm} className="flex items-center gap-2 text-sm text-gray-200">
                      {d.ok ? <CheckCircle size={13} className="text-emerald-400" /> : <AlertTriangle size={13} className="text-red-400" />}
                      <span className="font-medium">{d.vm}</span>
                      <span className="text-gray-400">{d.message}</span>
                    </p>
                  ))}
                  <p className="text-xs text-gray-500">Ce contrôle ne restaure rien : il ne remplace pas un vrai essai de reprise.</p>
                </div>
              )}

              {selected.vm_names && (
                <div className="rounded-xl p-4" style={CARD}>
                  <p className="text-xs text-gray-400 mb-2">VMs concernées</p>
                  <div className="flex flex-wrap gap-2">
                    {selected.vm_names.split(',').filter(Boolean).map(v => (
                      <span key={v} className="text-xs px-2 py-0.5 rounded text-harmony-300" style={{ backgroundColor: '#6366f120', border: '1px solid #6366f130' }}>
                        {v.trim()}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl p-5" style={CARD}>
                <p className="text-xs text-gray-400 mb-3">Étapes de reprise</p>
                <pre className="text-sm text-gray-300 whitespace-pre-wrap font-mono leading-relaxed">{selected.steps}</pre>
              </div>

              {selected.responsible && (
                <p className="text-xs text-gray-500">Responsable : <span className="text-gray-300">{selected.responsible}</span></p>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <Shield size={48} className="mx-auto mb-4 text-gray-700" />
                <p className="text-gray-400">Sélectionnez un plan DR ou créez-en un nouveau</p>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
