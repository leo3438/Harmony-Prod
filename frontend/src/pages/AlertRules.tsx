import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import {
  listAlertRules, createAlertRule, updateAlertRule, deleteAlertRule, evaluateAlertRules,
} from '../api/alertRules'
import type { AlertRule, TriggeredAlert } from '../api/alertRules'
import { useAppStore } from '../store/appStore'
import { Bell, Plus, Trash2, Play, AlertTriangle, CheckCircle, Power } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

const METRIC_LABEL: Record<string, string> = { cpu: 'CPU %', memory: 'RAM %', disk: 'Disque %' }
const SCOPE_LABEL: Record<string, string> = { vm: 'VM', node: 'Nœud', cluster: 'Cluster' }

const EMPTY: Partial<AlertRule> = {
  name: '', metric: 'cpu', operator: 'gt', threshold: 90, scope: 'vm', target: '', enabled: true,
}

export default function AlertRules() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [rules, setRules] = useState<AlertRule[]>([])
  const [loading, setLoading] = useState(false)
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState<Partial<AlertRule>>(EMPTY)
  const [triggered, setTriggered] = useState<TriggeredAlert[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)

  const load = () => {
    setLoading(true)
    listAlertRules()
      .then(r => { setRules(r); setError(null) })
      .catch(e => { setRules([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const save = async () => {
    if (!form.name?.trim()) return
    try {
      const r = await createAlertRule(form)
      setRules(prev => [r, ...prev])
      setModal(false); setForm(EMPTY)
      addToast('Règle créée', 'success')
    } catch (e) { addToast(`Règle non créée : ${errorMessage(e)}`, 'error') }
  }

  const toggle = async (rule: AlertRule) => {
    const updated = { ...rule, enabled: !rule.enabled }
    setRules(prev => prev.map(r => r.id === rule.id ? updated : r))
    try {
      await updateAlertRule(rule.id, { enabled: !rule.enabled })
    } catch (e) {
      setRules(prev => prev.map(r => r.id === rule.id ? rule : r))
      addToast(`Règle non modifiée : ${errorMessage(e)}`, 'error')
    }
  }

  const del = async (id: string) => {
    try {
      await deleteAlertRule(id)
      setRules(prev => prev.filter(r => r.id !== id))
      addToast('Règle supprimée', 'info')
    } catch (e) {
      addToast(`Règle non supprimée : ${errorMessage(e)}`, 'error')
    }
  }

  const runEval = async () => {
    setEvaluating(true)
    try {
      const res = await evaluateAlertRules(activeCluster)
      setTriggered(res.triggered)
      if (res.triggered.length === 0) addToast('Aucune alerte déclenchée ✓', 'success')
      else addToast(`${res.triggered.length} alerte(s) déclenchée(s)`, 'warning')
    } catch (e) { addToast(`Évaluation impossible : ${errorMessage(e)}`, 'error'); setTriggered(null) }
    finally { setEvaluating(false) }
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Règles d'alerte" loading={loading} onRefresh={load} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Règles d'alerte</h1>
            <p className="text-sm text-gray-400 mt-0.5">{rules.length} règle{rules.length > 1 ? 's' : ''} · seuils CPU / RAM / disque</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={runEval} disabled={evaluating}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-emerald-400 hover:bg-emerald-900/20 transition-colors disabled:opacity-50"
              style={{ border: '1px solid rgba(16,185,129,0.3)' }}>
              <Play size={14} /> {evaluating ? 'Évaluation…' : 'Évaluer maintenant'}
            </button>
            <button onClick={() => { setForm(EMPTY); setModal(true) }} className="btn-primary flex items-center gap-2">
              <Plus size={15} /> Nouvelle règle
            </button>
          </div>
        </div>

        {/* Résultats d'évaluation */}
        {triggered !== null && (
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-3">
              {triggered.length === 0
                ? <><CheckCircle size={15} className="text-emerald-400" /><span className="text-sm text-emerald-400 font-medium">Aucune alerte déclenchée</span></>
                : <><AlertTriangle size={15} className="text-orange-400" /><span className="text-sm text-orange-400 font-medium">{triggered.length} alerte(s) déclenchée(s)</span></>
              }
            </div>
            <div className="space-y-1.5">
              {triggered.map((t, i) => (
                <div key={i} className="flex items-center justify-between rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: '#1a1a2e' }}>
                  <span className="text-gray-200">{t.rule.name} <span className="text-gray-500">·</span> <span className="text-harmony-300">{t.vm_name}</span></span>
                  <span className="font-mono text-orange-400">{METRIC_LABEL[t.rule.metric]} = {t.current_value} ({t.rule.operator === 'gt' ? '>' : '<'} {t.rule.threshold})</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Liste des règles */}
        <div className="rounded-xl overflow-hidden" style={CARD}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0f0f1a' }}>
                {['État', 'Nom', 'Métrique', 'Condition', 'Portée', 'Cible', ''].map(h => (
                  <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rules.map(rule => (
                <tr key={rule.id} style={{ borderBottom: '1px solid rgba(42,42,74,0.5)' }} className="hover:bg-white/5 transition-colors group">
                  <td className="px-4 py-3">
                    <button onClick={() => toggle(rule)} title={rule.enabled ? 'Désactiver' : 'Activer'}
                      className={rule.enabled ? 'text-emerald-400' : 'text-gray-600'}>
                      <Power size={15} />
                    </button>
                  </td>
                  <td className="px-4 py-3 text-gray-200 font-medium">{rule.name}</td>
                  <td className="px-4 py-3 text-gray-400">{METRIC_LABEL[rule.metric] ?? rule.metric}</td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-300">{rule.operator === 'gt' ? '>' : '<'} {rule.threshold}%</td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2 py-0.5 rounded text-harmony-300" style={{ backgroundColor: '#6366f120' }}>{SCOPE_LABEL[rule.scope] ?? rule.scope}</span>
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs font-mono">{rule.target || 'tous'}</td>
                  <td className="px-4 py-3">
                    <button onClick={() => del(rule.id)} className="text-gray-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rules.length === 0 && !loading && (
            <div className="text-center py-12 text-gray-500">
              <Bell size={32} className="mx-auto mb-3 text-gray-700" />
              <p>Aucune règle d'alerte</p>
            </div>
          )}
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl p-6 space-y-4" style={CARD}>
            <h2 className="text-base font-semibold text-white">Nouvelle règle d'alerte</h2>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Nom</label>
              <input value={form.name ?? ''} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                placeholder="CPU VM critique"
                className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Métrique</label>
                <select value={form.metric} onChange={e => setForm(p => ({ ...p, metric: e.target.value as AlertRule['metric'] }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none" style={INPUT}>
                  <option value="cpu">CPU %</option><option value="memory">RAM %</option><option value="disk">Disque %</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Condition</label>
                <select value={form.operator} onChange={e => setForm(p => ({ ...p, operator: e.target.value as AlertRule['operator'] }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none" style={INPUT}>
                  <option value="gt">Supérieur à (&gt;)</option><option value="lt">Inférieur à (&lt;)</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Seuil (%)</label>
                <input type="number" value={form.threshold ?? 90} onChange={e => setForm(p => ({ ...p, threshold: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Portée</label>
                <select value={form.scope} onChange={e => setForm(p => ({ ...p, scope: e.target.value as AlertRule['scope'] }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none" style={INPUT}>
                  <option value="vm">VM</option><option value="node">Nœud</option><option value="cluster">Cluster entier</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Cible (VMID / nom de nœud, vide = tous)</label>
              <input value={form.target ?? ''} onChange={e => setForm(p => ({ ...p, target: e.target.value }))}
                placeholder="laisser vide pour tout"
                className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={save} className="flex-1 btn-primary">Créer</button>
              <button onClick={() => setModal(false)} className="flex-1 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
