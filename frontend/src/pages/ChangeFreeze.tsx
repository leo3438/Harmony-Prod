import { useAppStore } from '../store/appStore'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Ban, Plus, Trash2, AlertTriangle, Lock, Clock } from 'lucide-react'
import { listFreezes, createFreeze, deleteFreeze, getActiveFreeze, type ChangeFreeze as ChangeFreezeItem } from '../api/changeFreeze'

function freezeStatus(freeze: ChangeFreezeItem): 'past' | 'active' | 'future' {
  const now = new Date().toISOString().slice(0, 16)
  if (freeze.end_dt < now) return 'past'
  if (freeze.start_dt <= now && freeze.end_dt >= now) return 'active'
  return 'future'
}

function formatDuration(start: string, end: string): string {
  const s = new Date(start)
  const e = new Date(end)
  const diffMs = e.getTime() - s.getTime()
  const hours = Math.floor(diffMs / 3600000)
  const mins = Math.floor((diffMs % 3600000) / 60000)
  if (hours >= 24) return `${Math.floor(hours / 24)}j ${hours % 24}h`
  return `${hours}h ${mins}m`
}

// The server keeps UTC dates, such as "2026-12-24T17:00"
const toUtc = (local: string) => new Date(local).toISOString().slice(0, 16)
const formatDt = (utc: string) =>
  new Date(utc + 'Z').toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

export default function ChangeFreezeePage() {
  const [freezes, setFreezes] = useState<ChangeFreezeItem[]>([])
  const [activeFreeze, setActiveFreeze] = useState<ChangeFreezeItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState({
    title: '', start_dt: '', end_dt: '', reason: '', severity: 'soft' as 'soft' | 'hard',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const load = async () => {
    setLoading(true)
    try {
      const [all, active] = await Promise.all([listFreezes(), getActiveFreeze()])
      setFreezes(all)
      setActiveFreeze(active)
      setError(null)
    } catch (e) {
      setFreezes([])
      setActiveFreeze(null)
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleCreate = async () => {
    if (!form.title || !form.start_dt || !form.end_dt) return
    setSaving(true)
    try {
      await createFreeze({ ...form, start_dt: toUtc(form.start_dt), end_dt: toUtc(form.end_dt) })
      setShowModal(false)
      setForm({ title: '', start_dt: '', end_dt: '', reason: '', severity: 'soft' })
      load()
    } catch (e) {
      addToast(`Gel non créé : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteFreeze(id)
      load()
    } catch (e) {
      addToast(`Gel non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const statusBadge = (status: ReturnType<typeof freezeStatus>) => {
    if (status === 'active') return <span className="px-2 py-0.5 rounded text-xs bg-red-500/20 text-red-400 font-medium">Actif</span>
    if (status === 'future') return <span className="px-2 py-0.5 rounded text-xs bg-blue-500/20 text-blue-400 font-medium">Futur</span>
    return <span className="px-2 py-0.5 rounded text-xs bg-gray-500/20 text-gray-400 font-medium">Passé</span>
  }

  const severityBadge = (sev: string) => {
    if (sev === 'hard') return <span className="px-2 py-0.5 rounded text-xs bg-red-600/30 text-red-300 font-bold">HARD</span>
    return <span className="px-2 py-0.5 rounded text-xs bg-yellow-500/20 text-yellow-400 font-medium">SOFT</span>
  }

  return (
    <div className="p-6 space-y-6" style={{ backgroundColor: '#0f0f1a', minHeight: '100vh' }}>
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Ban size={22} className="text-red-400" />
            <h1 className="text-xl font-bold text-white">Gels des changements (Change Freeze)</h1>
          </div>
          <p className="text-sm text-gray-500">
            Définissez des périodes pendant lesquelles les actions sur l'infra sont restreintes
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors"
          style={{ backgroundColor: '#7c3aed' }}
        >
          <Plus size={15} /> Nouveau gel
        </button>
      </div>

      <LoadError message={error} />

      {/* Active freeze banner */}
      {activeFreeze && (
        <div
          className="rounded-xl p-4 flex items-start gap-3"
          style={{
            backgroundColor: activeFreeze.severity === 'hard' ? 'rgba(220,38,38,0.12)' : 'rgba(234,179,8,0.12)',
            border: `1px solid ${activeFreeze.severity === 'hard' ? 'rgba(220,38,38,0.4)' : 'rgba(234,179,8,0.4)'}`,
          }}
        >
          <AlertTriangle
            size={20}
            className={activeFreeze.severity === 'hard' ? 'text-red-400 flex-shrink-0' : 'text-yellow-400 flex-shrink-0'}
          />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-white">Gel actif :</span>
              <span className={activeFreeze.severity === 'hard' ? 'text-red-300' : 'text-yellow-300'}>
                "{activeFreeze.title}"
              </span>
              <span className="text-gray-400 text-sm">— jusqu'au {formatDt(activeFreeze.end_dt)}</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-gray-400">Type :</span>
              {severityBadge(activeFreeze.severity)}
              {activeFreeze.severity === 'hard' && (
                <span className="text-xs text-red-400 flex items-center gap-1">
                  <Lock size={11} /> Actions VM bloquées
                </span>
              )}
              {activeFreeze.severity === 'soft' && (
                <span className="text-xs text-yellow-400">Avertissement seulement</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl overflow-hidden" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                {['Titre', 'Début', 'Fin', 'Durée', 'Sévérité', 'Statut', 'Actions'].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: '#1e1e38' }}>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">Chargement...</td>
                </tr>
              ) : freezes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">Aucun gel configuré</td>
                </tr>
              ) : (
                freezes.map(freeze => {
                  const status = freezeStatus(freeze)
                  return (
                    <tr key={freeze.id} className="hover:bg-white/5 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-200">{freeze.title}</div>
                        {freeze.reason && (
                          <div className="text-xs text-gray-500 mt-0.5 truncate max-w-xs">{freeze.reason}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-400 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Clock size={12} className="text-gray-600" />
                          {formatDt(freeze.start_dt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-400 whitespace-nowrap">{formatDt(freeze.end_dt)}</td>
                      <td className="px-4 py-3 text-gray-400 whitespace-nowrap">{formatDuration(freeze.start_dt, freeze.end_dt)}</td>
                      <td className="px-4 py-3">{severityBadge(freeze.severity)}</td>
                      <td className="px-4 py-3">{statusBadge(status)}</td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => handleDelete(freeze.id)}
                          className="p-1.5 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Supprimer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div
            className="w-full max-w-lg rounded-2xl p-6 space-y-5"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            <div className="flex items-center gap-2">
              <Ban size={18} className="text-red-400" />
              <h2 className="text-lg font-semibold text-white">Nouveau gel des changements</h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">Titre *</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  placeholder="ex: Maintenance mensuelle"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-gray-400 mb-1.5">Début *</label>
                  <input
                    type="datetime-local"
                    value={form.start_dt}
                    onChange={e => setForm(f => ({ ...f, start_dt: e.target.value }))}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a', colorScheme: 'dark' }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1.5">Fin *</label>
                  <input
                    type="datetime-local"
                    value={form.end_dt}
                    onChange={e => setForm(f => ({ ...f, end_dt: e.target.value }))}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a', colorScheme: 'dark' }}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">Raison</label>
                <textarea
                  value={form.reason}
                  onChange={e => setForm(f => ({ ...f, reason: e.target.value }))}
                  rows={3}
                  placeholder="Raison du gel..."
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">Sévérité</label>
                <select
                  value={form.severity}
                  onChange={e => setForm(f => ({ ...f, severity: e.target.value as 'soft' | 'hard' }))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                >
                  <option value="soft">SOFT — avertissement seulement</option>
                  <option value="hard">HARD — blocage des actions VM</option>
                </select>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 py-2.5 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                style={{ border: '1px solid #2a2a4a' }}
              >
                Annuler
              </button>
              <button
                onClick={handleCreate}
                disabled={saving || !form.title || !form.start_dt || !form.end_dt}
                className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
                style={{ backgroundColor: '#7c3aed' }}
              >
                {saving ? 'Création...' : 'Créer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
