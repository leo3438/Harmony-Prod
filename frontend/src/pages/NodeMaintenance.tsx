import { useFetch } from '../hooks/useFetch'
import type { Vm } from '../api/types'
import { useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useRef } from 'react'
import { Wrench, Play, Square, Loader2, CheckCircle, XCircle, Clock, ChevronRight } from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import {
  getMaintenanceStatus, startMaintenance, getMaintenanceProgress,
  endMaintenance, listMaintenanceSessions,
} from '../api/maintenance'
import type { MaintenanceSession, VmMigration } from '../api/maintenance'
import clsx from 'clsx'

function MigrationStatus({ status }: { status: string }) {
  if (status === 'migrated') return <span className="text-emerald-400 flex items-center gap-1"><CheckCircle size={12} /> Migré</span>
  if (status === 'error') return <span className="text-red-400 flex items-center gap-1"><XCircle size={12} /> Erreur</span>
  if (status === 'migrating') return <span className="text-blue-400 flex items-center gap-1 animate-pulse"><Loader2 size={12} className="animate-spin" /> Migration…</span>
  return <span className="text-gray-400 flex items-center gap-1"><Clock size={12} /> En attente</span>
}

export default function NodeMaintenance() {
  const addToast = useAppStore(s => s.addToast)
  const clusters = useAppStore(s => s.clusters)

  const [selectedCluster, setSelectedCluster] = useState('')
  const [selectedNode, setSelectedNode] = useState('')
  const { nodes: availableNodes, nodesError } = useNodeOf(selectedCluster)

  const [activeMaint, setActiveMaint] = useState<MaintenanceSession | null>(null)
  const [sessions, setSessions] = useState<MaintenanceSession[]>([])
  const [error, setError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [showStartModal, setShowStartModal] = useState(false)
  const [startForm, setStartForm] = useState({ reason: '', target_nodes: [] as string[] })
  const [starting, setStarting] = useState(false)

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const loadStatus = async () => {
    if (!selectedCluster || !selectedNode) return
    try {
      const s = await getMaintenanceStatus(selectedCluster, selectedNode)
      setActiveMaint(s)
      setError(null)
      if (s && s.status !== 'done' && s.status !== 'cancelled') {
        startPolling(s.id)
      }
    } catch (e) {
      setActiveMaint(null)
      setError(errorMessage(e))
    }
  }

  const loadHistory = async () => {
    if (!selectedCluster) return
    try {
      setSessions(await listMaintenanceSessions(selectedCluster))
      setHistoryError(null)
    } catch (e) {
      setSessions([])
      setHistoryError(errorMessage(e))
    }
  }

  useEffect(() => {
    if (selectedCluster && selectedNode) { loadStatus(); loadHistory() }
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [selectedCluster, selectedNode])

  const startPolling = (sessionId: string) => {
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(async () => {
      if (!selectedCluster || !selectedNode) return
      try {
        const s = await getMaintenanceProgress(selectedCluster, selectedNode, sessionId)
        setActiveMaint(s)
        if (s.status === 'done' || s.status === 'cancelled') {
          if (pollRef.current) clearInterval(pollRef.current)
          loadHistory()
        }
      } catch { /* ignore */ }
    }, 2000)
  }

  const handleStart = async () => {
    if (!selectedCluster || !selectedNode) return
    setStarting(true)
    try {
      const { session_id } = await startMaintenance(selectedCluster, selectedNode, startForm)
      addToast('Maintenance démarrée', 'success')
      setShowStartModal(false)
      loadStatus()
      startPolling(session_id)
    } catch (e) {
      addToast(`Maintenance non démarrée : ${errorMessage(e)}`, 'error')
    } finally {
      setStarting(false)
    }
  }

  const handleEnd = async () => {
    if (!activeMaint) return
    try {
      await endMaintenance(selectedCluster, selectedNode, activeMaint.id)
      addToast('Maintenance terminée', 'success')
      setActiveMaint(null)
      if (pollRef.current) clearInterval(pollRef.current)
      loadHistory()
    } catch (e) {
      addToast(`Maintenance non terminée : ${errorMessage(e)}`, 'error')
    }
  }

  const migratedCount = activeMaint?.vm_migrations.filter(m => m.status === 'migrated').length ?? 0
  const totalCount = activeMaint?.vm_migrations.length ?? 0
  const progress = totalCount > 0 ? Math.round((migratedCount / totalCount) * 100) : 0

  const otherNodes = availableNodes.filter(n => n !== selectedNode)

  // Same spread as the server: one target node after the other
  const { data: vmData, error: vmsError } = useFetch<{ vms: Vm[] }>(
    showStartModal ? `/clusters/${selectedCluster}/vms` : null)
  const nodeVms = (vmData?.vms ?? []).filter(v => v.node === selectedNode)

  const inputCls = 'field w-full'

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full bg-[var(--bg)]">
      <div className="flex-shrink-0 px-6 py-5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="flex items-center gap-3">
          <Wrench size={20} className="text-orange-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Mode maintenance nœud</h1>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Sélecteurs */}
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Sélection</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Cluster</label>
              <select className={inputCls} value={selectedCluster} onChange={e => { setSelectedCluster(e.target.value); setSelectedNode('') }}>
                <option value="">-- Sélectionner --</option>
                {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Nœud</label>
              <select className={inputCls} value={selectedNode} onChange={e => setSelectedNode(e.target.value)}>
                <option value="">-- Sélectionner --</option>
                {availableNodes.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
        </div>

        <LoadError message={nodesError ?? error ?? historyError} />

        {selectedNode && !error && (
          <>
            {/* Status card */}
            <div className="rounded-xl p-5" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-semibold text-white">{selectedNode}</h2>
                  {activeMaint && activeMaint.status !== 'done' ? (
                    <span className="text-xs px-2 py-0.5 rounded-full text-red-300 bg-red-900/30">En maintenance</span>
                  ) : (
                    <span className="text-xs px-2 py-0.5 rounded-full text-emerald-300 bg-emerald-900/30">Opérationnel</span>
                  )}
                </div>
                <div className="flex gap-2">
                  {(!activeMaint || activeMaint.status === 'done') && (
                    <button
                      onClick={() => setShowStartModal(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-orange-400 hover:bg-orange-900/20 transition-colors"
                      style={{ border: '1px solid color-mix(in srgb, var(--warn) 30%, transparent)' }}
                    >
                      <Play size={13} /> Démarrer maintenance
                    </button>
                  )}
                  {activeMaint && activeMaint.status !== 'done' && activeMaint.status === 'active' && (
                    <button
                      onClick={handleEnd}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-emerald-400 hover:bg-emerald-900/20 transition-colors"
                      style={{ border: '1px solid color-mix(in srgb, var(--ok) 30%, transparent)' }}
                    >
                      <Square size={13} /> Terminer maintenance
                    </button>
                  )}
                </div>
              </div>

              {/* Progress live */}
              {activeMaint && activeMaint.status !== 'done' && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-400">Progression</span>
                    <span className="text-white font-medium">{migratedCount}/{totalCount} VMs</span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-800 overflow-hidden">
                    <div className="h-full rounded-full bg-harmony-500 transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <div className="space-y-2 mt-3">
                    {activeMaint.vm_migrations.map(m => (
                      <div key={m.vmid} className="flex items-center gap-3 text-xs">
                        <span className="text-gray-400 font-mono w-12">VM {m.vmid}</span>
                        <span className="text-gray-500">{m.from_node}</span>
                        <ChevronRight size={11} className="text-gray-600" />
                        <span className="text-gray-300">{m.to_node}</span>
                        <div className="ml-auto"><MigrationStatus status={m.status} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Historique */}
            <div>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Historique des sessions</h2>
              {sessions.length === 0 ? (
                <p className="text-sm text-gray-600 text-center py-8">Aucune session enregistrée</p>
              ) : (
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                        {['Date', 'Nœud', 'Raison', 'VMs', 'Durée', 'Statut'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sessions.map(s => {
                        const dur = s.started_at && s.ended_at
                          ? Math.round((new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()) / 60000) + 'min'
                          : ''
                        return (
                          <tr key={s.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
                            <td className="px-4 py-2 text-gray-400">{s.created_at ? new Date(s.created_at).toLocaleDateString('fr-FR') : ''}</td>
                            <td className="px-4 py-2 text-gray-200 font-mono">{s.node}</td>
                            <td className="px-4 py-2 text-gray-400 truncate max-w-[120px]">{s.reason || ''}</td>
                            <td className="px-4 py-2 text-gray-300">{s.vm_migrations.length}</td>
                            <td className="px-4 py-2 text-gray-400">{dur}</td>
                            <td className="px-4 py-2">
                              <span className={clsx('px-1.5 py-0.5 rounded-full text-[10px]',
                                s.status === 'done' ? 'text-emerald-300 bg-emerald-900/30' :
                                s.status === 'active' ? 'text-orange-300 bg-orange-900/30' :
                                'text-gray-400 bg-gray-800/60'
                              )}>{s.status}</span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Start maintenance modal */}
      {showStartModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
            <h2 className="text-base font-semibold text-white">Mettre {selectedNode} en maintenance</h2>

            <div>
              <label className="text-xs text-gray-400 block mb-1">Raison de la maintenance</label>
              <textarea
                className={inputCls + ' h-20 resize-none'}
                value={startForm.reason}
                onChange={e => setStartForm(p => ({ ...p, reason: e.target.value }))}
                placeholder="Ex: Mise à jour firmware, remplacement RAM..."
              />
            </div>

            <div>
              <label className="text-xs text-gray-400 block mb-2">Nœuds cibles pour migration</label>
              <div className="space-y-2">
                {otherNodes.map(n => (
                  <label key={n} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={startForm.target_nodes.includes(n)}
                      onChange={e => setStartForm(p => ({
                        ...p,
                        target_nodes: e.target.checked ? [...p.target_nodes, n] : p.target_nodes.filter(x => x !== n)
                      }))}
                      className="w-3.5 h-3.5 accent-harmony-500"
                    />
                    <span className="text-sm text-gray-300 font-mono">{n}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Preview VMs */}
            <div className="rounded-lg p-3 space-y-1 text-xs max-h-48 overflow-auto" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
              <p className="text-gray-500 mb-2">VMs qui seront migrées (preview) :</p>
              <LoadError message={vmsError} />
              {!vmsError && nodeVms.length === 0 && <p className="text-gray-400">Aucune VM sur ce nœud</p>}
              {nodeVms.map((vm, i) => (
                <div key={vm.vmid} className="flex items-center gap-2 text-gray-400">
                  <span className="font-mono">VM {vm.vmid} {vm.name}</span>
                  <ChevronRight size={11} />
                  <span className="text-gray-200">{startForm.target_nodes[i % startForm.target_nodes.length] ?? '?'}</span>
                </div>
              ))}
            </div>

            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowStartModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid var(--line)' }}>Annuler</button>
              <button onClick={handleStart} disabled={starting || startForm.target_nodes.length === 0} className="btn bp">
                {starting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                Lancer la migration
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
