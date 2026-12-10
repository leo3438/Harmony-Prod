import { useState, useEffect, useCallback } from 'react'
import {
  Clock, Plus, Pencil, Trash2, Play, Server,
  RefreshCw, Loader2, X, CheckSquare, Square,
  CalendarClock
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import api from '../api/client'

// ── Types ─────────────────────────────────────────────────────────────────────

interface CronEntry {
  id: string
  node: string
  user: string
  schedule: string
  command: string
  desc: string
  last_run: string | null
  next_run: string | null
  enabled: boolean
}

type PartialCron = Partial<CronEntry>

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_CRONS: CronEntry[] = [
  { id: '1', node: 'pve01', user: 'root',    schedule: '0 2 * * *',    command: '/usr/local/bin/backup.sh',            desc: 'Sauvegarde nuit',         last_run: '2024-03-14 02:00', next_run: '2024-03-15 02:00', enabled: true  },
  { id: '2', node: 'pve01', user: 'root',    schedule: '*/5 * * * *',  command: '/usr/local/bin/healthcheck.sh',       desc: 'Health check 5 min',      last_run: '2024-03-14 18:55', next_run: '2024-03-14 19:00', enabled: true  },
  { id: '3', node: 'pve01', user: 'deploy',  schedule: '0 8 * * 1-5',  command: '/app/scripts/report.py --daily',     desc: 'Rapport journalier',      last_run: '2024-03-14 08:00', next_run: '2024-03-15 08:00', enabled: true  },
  { id: '4', node: 'pve02', user: 'root',    schedule: '30 3 * * 0',   command: '/usr/local/bin/cleanup.sh --old 30', desc: 'Nettoyage hebdo',         last_run: '2024-03-10 03:30', next_run: '2024-03-17 03:30', enabled: true  },
  { id: '5', node: 'pve02', user: 'postgres',schedule: '0 4 1 * *',    command: 'vacuumdb -a -z',                     desc: 'Vacuum PostgreSQL mensuel',last_run: '2024-03-01 04:00', next_run: '2024-04-01 04:00', enabled: false },
  { id: '6', node: 'pve01', user: 'root',    schedule: '0 0 * * *',    command: 'fail2ban-client status | mail -s',   desc: 'Rapport fail2ban',        last_run: '2024-03-14 00:00', next_run: '2024-03-15 00:00', enabled: false },
]

const CRON_HINTS = [
  { expr: '*/5 * * * *',   label: 'toutes les 5 min' },
  { expr: '0 * * * *',     label: 'chaque heure' },
  { expr: '0 0 * * *',     label: 'chaque jour à minuit' },
  { expr: '0 8 * * 1-5',   label: 'lun-ven à 8h' },
  { expr: '0 3 * * 0',     label: 'dim. à 3h' },
  { expr: '0 4 1 * *',     label: '1er du mois à 4h' },
]

const EMPTY_FORM: PartialCron = {
  node: 'pve01', user: 'root', schedule: '0 2 * * *',
  command: '', desc: '', enabled: true,
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function CronManager() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? 'pve-prod'

  const realNodes = useClusterNodes(cluster)
  const nodes = ['all', ...(realNodes.length ? realNodes : ['pve01', 'pve02'])]

  const [crons, setCrons]           = useState<CronEntry[]>(DEMO_CRONS)
  const [loading, setLoading]       = useState(false)
  const [selectedNode, setSelectedNode] = useState<string>('all')
  const [modal, setModal]           = useState(false)
  const [form, setForm]             = useState<PartialCron>(EMPTY_FORM)
  const [editId, setEditId]         = useState<string | null>(null)
  const [actioning, setActioning]   = useState<string | null>(null)

  const fetchCrons = useCallback(async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (selectedNode !== 'all') params.node = selectedNode
      const { data } = await api.get<CronEntry[]>(`/crons/${cluster}`, { params })
      setCrons(data)
    } catch {
      setCrons(DEMO_CRONS)
    } finally {
      setLoading(false)
    }
  }, [cluster, selectedNode])

  useEffect(() => { fetchCrons() }, [fetchCrons])

  async function saveCron() {
    if (!form.command || !form.schedule) {
      addToast('Commande et schedule requis', 'error')
      return
    }
    try {
      if (editId) {
        await api.put(`/crons/${cluster}/${editId}`, form)
        addToast('Cron mis à jour', 'success')
      } else {
        await api.post(`/crons/${cluster}`, form)
        addToast('Cron créé', 'success')
      }
      setModal(false)
      setForm(EMPTY_FORM)
      setEditId(null)
      fetchCrons()
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    }
  }

  async function deleteCron(id: string) {
    setActioning(`del-${id}`)
    try {
      await api.delete(`/crons/${cluster}/${id}`)
      addToast('Cron supprimé', 'success')
      setCrons(c => c.filter(x => x.id !== id))
    } catch {
      addToast('Erreur lors de la suppression', 'error')
    } finally {
      setActioning(null)
    }
  }

  async function runNow(id: string) {
    setActioning(`run-${id}`)
    try {
      await api.post(`/crons/${cluster}/${id}/run`)
      addToast('Cron lancé manuellement', 'success')
    } catch {
      addToast('Erreur lors du lancement', 'error')
    } finally {
      setActioning(null)
    }
  }

  async function toggleEnabled(cron: CronEntry) {
    try {
      await api.put(`/crons/${cluster}/${cron.id}`, { ...cron, enabled: !cron.enabled })
      setCrons(c => c.map(x => x.id === cron.id ? { ...x, enabled: !x.enabled } : x))
    } catch {
      addToast('Erreur lors de la modification', 'error')
    }
  }

  function openEdit(cron: CronEntry) {
    setForm({ ...cron })
    setEditId(cron.id)
    setModal(true)
  }

  function openCreate() {
    setForm(EMPTY_FORM)
    setEditId(null)
    setModal(true)
  }

  const filtered = crons.filter(c => selectedNode === 'all' || c.node === selectedNode)
  const total    = crons.length
  const enabled  = crons.filter(c => c.enabled).length
  const disabled = crons.filter(c => !c.enabled).length

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <CalendarClock size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Cron Manager</h1>
            <p className="text-xs text-gray-400">{cluster}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={fetchCrons} className="px-3 py-2 rounded-lg bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a] transition-colors flex items-center gap-2 text-sm" disabled={loading}>
            {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </button>
          <button onClick={openCreate} className="btn-primary flex items-center gap-2">
            <Plus size={15} />Nouveau cron
          </button>
        </div>
      </div>

      {/* Node filter */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setSelectedNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedNode === n ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            {n !== 'all' && <Server size={13} />}
            {n === 'all' ? 'Tous les nœuds' : n}
          </button>
        ))}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-white">{total}</div>
          <div className="text-xs text-gray-400 mt-1">Total crons</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-green-400">{enabled}</div>
          <div className="text-xs text-gray-400 mt-1">Activés</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-gray-400">{disabled}</div>
          <div className="text-xs text-gray-400 mt-1">Désactivés</div>
        </div>
      </div>

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Schedule</th>
                <th className="text-left px-4 py-3">Description</th>
                <th className="text-left px-4 py-3">Commande</th>
                <th className="text-left px-4 py-3">User / Nœud</th>
                <th className="text-left px-4 py-3">Dernier run</th>
                <th className="text-left px-4 py-3">Prochain run</th>
                <th className="text-center px-4 py-3">Actif</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(cron => (
                <tr key={cron.id} className={`border-b border-[#2a2a4a]/50 transition-colors hover:bg-white/[0.02] ${!cron.enabled ? 'opacity-60' : ''}`}>
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-xs text-harmony-300 bg-harmony-500/10 px-2 py-1 rounded">
                      {cron.schedule}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-white text-xs">{cron.desc || <span className="text-gray-600">—</span>}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-300 max-w-[180px] truncate" title={cron.command}>{cron.command}</td>
                  <td className="px-4 py-2.5">
                    <div className="text-xs text-gray-300">{cron.user}</div>
                    <div className="text-xs text-gray-500">{cron.node}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{cron.last_run ?? '—'}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{cron.next_run ?? '—'}</td>
                  <td className="px-4 py-2.5 text-center">
                    <button onClick={() => toggleEnabled(cron)} className="text-gray-400 hover:text-harmony-400 transition-colors">
                      {cron.enabled ? <CheckSquare size={15} className="text-harmony-400" /> : <Square size={15} />}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1 justify-end">
                      <button
                        onClick={() => runNow(cron.id)}
                        disabled={!!actioning}
                        title="Exécuter maintenant"
                        className="w-7 h-7 rounded bg-green-900/40 hover:bg-green-800/60 text-green-300 flex items-center justify-center transition-colors disabled:opacity-40"
                      >
                        {actioning === `run-${cron.id}` ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                      </button>
                      <button
                        onClick={() => openEdit(cron)}
                        title="Modifier"
                        className="w-7 h-7 rounded bg-[#2a2a4a] hover:bg-[#3a3a5a] text-gray-300 flex items-center justify-center transition-colors"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        onClick={() => deleteCron(cron.id)}
                        disabled={!!actioning}
                        title="Supprimer"
                        className="w-7 h-7 rounded bg-red-900/40 hover:bg-red-800/60 text-red-300 flex items-center justify-center transition-colors disabled:opacity-40"
                      >
                        {actioning === `del-${cron.id}` ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun cron pour ce filtre.</div>
        )}
      </div>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[#16162a] border border-[#2a2a4a] rounded-xl p-6 w-[520px] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <Clock size={17} className="text-harmony-400" />
                <h2 className="text-base font-bold text-white">{editId ? 'Modifier le cron' : 'Nouveau cron'}</h2>
              </div>
              <button onClick={() => setModal(false)} className="text-gray-500 hover:text-white transition-colors"><X size={18} /></button>
            </div>

            <div className="space-y-4">
              {/* Schedule */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Schedule (cron expression)</label>
                <div className="flex flex-wrap gap-1 mb-2">
                  {CRON_HINTS.map(h => (
                    <button
                      key={h.expr}
                      type="button"
                      onClick={() => setForm(f => ({ ...f, schedule: h.expr }))}
                      className="text-[10px] px-2 py-0.5 rounded bg-[#2a2a4a] hover:bg-harmony-500/30 text-gray-300 hover:text-harmony-300 transition-colors font-mono"
                    >
                      {h.expr} <span className="text-gray-500 font-sans">= {h.label}</span>
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={form.schedule ?? ''}
                  onChange={e => setForm(f => ({ ...f, schedule: e.target.value }))}
                  placeholder="*/5 * * * *"
                  className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white font-mono placeholder:text-gray-600 focus:outline-none focus:border-harmony-500"
                />
              </div>

              {/* Command */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Commande</label>
                <input
                  type="text"
                  value={form.command ?? ''}
                  onChange={e => setForm(f => ({ ...f, command: e.target.value }))}
                  placeholder="/usr/local/bin/script.sh"
                  className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white font-mono placeholder:text-gray-600 focus:outline-none focus:border-harmony-500"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Description</label>
                <input
                  type="text"
                  value={form.desc ?? ''}
                  onChange={e => setForm(f => ({ ...f, desc: e.target.value }))}
                  placeholder="Description courte…"
                  className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-harmony-500"
                />
              </div>

              {/* User + Node */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Utilisateur</label>
                  <input
                    type="text"
                    value={form.user ?? ''}
                    onChange={e => setForm(f => ({ ...f, user: e.target.value }))}
                    placeholder="root"
                    className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-harmony-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Nœud</label>
                  <select
                    value={form.node ?? 'pve01'}
                    onChange={e => setForm(f => ({ ...f, node: e.target.value }))}
                    className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-harmony-500"
                  >
                    <option value="pve01">pve01</option>
                    <option value="pve02">pve02</option>
                  </select>
                </div>
              </div>

              {/* Enabled */}
              <label className="flex items-center gap-3 cursor-pointer">
                <div
                  onClick={() => setForm(f => ({ ...f, enabled: !f.enabled }))}
                  className={`w-10 h-5 rounded-full transition-colors relative ${form.enabled ? 'bg-harmony-500' : 'bg-[#2a2a4a]'}`}
                >
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${form.enabled ? 'left-5' : 'left-0.5'}`} />
                </div>
                <span className="text-sm text-gray-300">Activé</span>
              </label>
            </div>

            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setModal(false)} className="px-4 py-2 rounded-lg bg-[#2a2a4a] text-gray-300 text-sm hover:bg-[#3a3a5a] transition-colors">
                Annuler
              </button>
              <button onClick={saveCron} className="btn-primary flex items-center gap-2">
                {editId ? <><Pencil size={14} />Mettre à jour</> : <><Plus size={14} />Créer</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
