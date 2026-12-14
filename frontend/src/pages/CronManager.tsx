import { useState } from 'react'
import { Server, RefreshCw, Loader2, CalendarClock, Plus, Pencil, Trash2, Check, X } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useNodeOf } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'
import api from '../api/client'
import { errorMessage } from '../api/errors'

// ── Types ─────────────────────────────────────────────────────────────────────

interface CronEntry {
  id: string
  node: string
  user: string
  schedule: string
  command: string
  /** false: a line of /etc/crontab, shown but not changed here */
  editable?: boolean
}

const inputCls = 'bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-2 py-1.5 text-xs text-gray-200 font-mono focus:outline-none focus:border-harmony-500'
const cronUrl = (cluster: string, c: CronEntry) =>
  `/crons/${cluster}/${encodeURIComponent(c.node)}/${encodeURIComponent(c.user)}/${c.id}`

function AddForm({ cluster, nodes, onDone }: { cluster: string; nodes: string[]; onDone: () => void }) {
  const addToast = useAppStore(s => s.addToast)
  const [node, setNode] = useState(nodes[0] ?? '')
  const [user, setUser] = useState('root')
  const [schedule, setSchedule] = useState('0 3 * * *')
  const [command, setCommand] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await api.post(`/crons/${cluster}/${encodeURIComponent(node)}`, { user, schedule, command })
      addToast('Tâche ajoutée', 'success')
      onDone()
    } catch (e) {
      addToast(`Tâche non ajoutée : ${errorMessage(e)}`, 'error')
    } finally { setSaving(false) }
  }
  return (
    <div className="card border border-[#2a2a4a] space-y-3">
      <h2 className="text-sm font-semibold text-white">Nouvelle tâche</h2>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <label className="text-xs text-gray-400">Nœud
          <select value={node} onChange={e => setNode(e.target.value)} className={inputCls + ' w-full mt-1'}>
            {nodes.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-400">Compte
          <input value={user} onChange={e => setUser(e.target.value)} className={inputCls + ' w-full mt-1'} />
        </label>
        <label className="text-xs text-gray-400 sm:col-span-2">Horaire (minute heure jour mois jour-semaine, ou @daily…)
          <input value={schedule} onChange={e => setSchedule(e.target.value)} className={inputCls + ' w-full mt-1'} />
        </label>
        <label className="text-xs text-gray-400 sm:col-span-4">Commande
          <input value={command} onChange={e => setCommand(e.target.value)} className={inputCls + ' w-full mt-1'} placeholder="/usr/local/bin/mon-script" />
        </label>
      </div>
      <div className="flex gap-2">
        <button onClick={save} disabled={saving || !node || !command.trim()} className="btn-primary text-sm px-3 py-1.5 flex items-center gap-1.5 disabled:opacity-50">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Ajouter
        </button>
        <button onClick={onDone} className="text-sm text-gray-400 hover:text-gray-200 px-3">Annuler</button>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function CronManager() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? ''
  const nodes = ['all', ...useNodeOf(cluster).nodes]
  const [selectedNode, setSelectedNode] = useState('all')
  const { data, error, loading, reload } = useFetch<CronEntry[]>(
    cluster ? `/crons/${cluster}${selectedNode === 'all' ? '' : `?node=${encodeURIComponent(selectedNode)}`}` : null)
  const crons = data ?? []
  const addToast = useAppStore(s => s.addToast)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ id: string; schedule: string; command: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (done: string, failed: string, call: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await call()
      addToast(done, 'success')
      setEditing(null)
      setDeleting(null)
      reload()
    } catch (e) {
      addToast(`${failed} : ${errorMessage(e)}`, 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <CalendarClock size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Tâches planifiées (cron)</h1>
            <p className="text-xs text-gray-400">{crons.length} tâche(s) planifiée(s) sur les nœuds</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setAdding(true)} disabled={nodes.length < 2} className="btn-primary text-sm px-3 py-2 flex items-center gap-1.5">
            <Plus size={14} /> Nouvelle tâche
          </button>
          <button onClick={reload} className="px-3 py-2 rounded-lg bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a] transition-colors flex items-center gap-2 text-sm" disabled={loading}>
            {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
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

      {adding && <AddForm cluster={cluster} nodes={nodes.filter(n => n !== 'all')}
                          onDone={() => { setAdding(false); reload() }} />}

      <LoadError message={error} />

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Horaire</th>
                <th className="text-left px-4 py-3">Commande</th>
                <th className="text-left px-4 py-3">Utilisateur</th>
                <th className="text-left px-4 py-3">Nœud</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {crons.map(cron => (
                <tr key={cron.id} className="border-b border-[#2a2a4a]/50 transition-colors hover:bg-white/[0.02]">
                  {editing?.id === cron.id ? (<>
                    <td className="px-4 py-2.5">
                      <input aria-label="Horaire" value={editing.schedule} onChange={e => setEditing({ ...editing, schedule: e.target.value })} className={inputCls + ' w-36'} />
                    </td>
                    <td className="px-4 py-2.5">
                      <input aria-label="Commande" value={editing.command} onChange={e => setEditing({ ...editing, command: e.target.value })} className={inputCls + ' w-full'} />
                    </td>
                  </>) : (<>
                    <td className="px-4 py-2.5">
                      <span className="font-mono text-xs text-harmony-300 bg-harmony-500/10 px-2 py-1 rounded whitespace-nowrap">
                        {cron.schedule}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-300 break-all">{cron.command}</td>
                  </>)}
                  <td className="px-4 py-2.5 text-xs text-gray-300">{cron.user}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{cron.node}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {cron.editable === false ? (
                      <span className="text-[10px] text-gray-500" title="Ligne de /etc/crontab">/etc/crontab</span>
                    ) : editing?.id === cron.id ? (<>
                      <button title="Enregistrer" disabled={busy} onClick={() => act('Tâche modifiée', 'Tâche non modifiée', () => api.put(cronUrl(cluster, cron), { schedule: editing.schedule, command: editing.command }))}
                              className="p-1 text-emerald-400 hover:text-emerald-300"><Check size={14} /></button>
                      <button title="Annuler" onClick={() => setEditing(null)} className="p-1 text-gray-500 hover:text-gray-300"><X size={14} /></button>
                    </>) : deleting === cron.id ? (<>
                      <span className="text-xs text-gray-400 mr-1">Supprimer ?</span>
                      <button disabled={busy} onClick={() => act('Tâche supprimée', 'Tâche non supprimée', () => api.delete(cronUrl(cluster, cron)))}
                              className="text-xs text-red-400 hover:text-red-300 px-1">Oui</button>
                      <button onClick={() => setDeleting(null)} className="text-xs text-gray-400 hover:text-gray-200 px-1">Non</button>
                    </>) : (<>
                      <button title="Modifier" onClick={() => { setDeleting(null); setEditing({ id: cron.id, schedule: cron.schedule, command: cron.command }) }}
                              className="p-1 text-gray-500 hover:text-gray-200"><Pencil size={13} /></button>
                      <button title="Supprimer" onClick={() => { setEditing(null); setDeleting(cron.id) }}
                              className="p-1 text-gray-500 hover:text-red-400"><Trash2 size={13} /></button>
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {crons.length === 0 && !error && !loading && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucune tâche planifiée.</div>
        )}
      </div>
    </div>
  )
}
