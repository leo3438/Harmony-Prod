import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, X, Plus, Minus, Loader2, Play } from 'lucide-react'
import type { Vm } from '../../api/types'
import { useAppStore } from '../../store/appStore'
import api from '../../api/client'

interface CloneJob {
  index: number
  name: string
  vmid: string
  status: 'pending' | 'running' | 'done' | 'error'
  error?: string
}

interface Props {
  vm: Vm
  onClose: () => void
  onDone?: () => void
}

export function BulkCloneDrawer({ vm, onClose, onDone }: Props) {
  const addToast = useAppStore(s => s.addToast)

  const [count,       setCount]       = useState(2)
  const [namePrefix,  setNamePrefix]  = useState(`${vm.name}-clone`)
  const [startVmid,   setStartVmid]   = useState(String(vm.vmid + 100))
  const [targetNode,  setTargetNode]  = useState(vm.node)
  const [fullClone,   setFullClone]   = useState(false)
  const [pool,        setPool]        = useState('')
  const [jobs,        setJobs]        = useState<CloneJob[]>([])
  const [running,     setRunning]     = useState(false)

  const buildJobs = (): CloneJob[] => {
    return Array.from({ length: count }, (_, i) => ({
      index: i,
      name:  `${namePrefix}-${i + 1}`,
      vmid:  String(parseInt(startVmid) + i),
      status: 'pending',
    }))
  }

  const updateJob = (index: number, patch: Partial<CloneJob>) => {
    setJobs(prev => prev.map(j => j.index === index ? { ...j, ...patch } : j))
  }

  const handleRun = async () => {
    const built = buildJobs()
    setJobs(built)
    setRunning(true)

    for (const job of built) {
      updateJob(job.index, { status: 'running' })
      try {
        await api.post(`/clusters/${vm.cluster_id}/vms/${vm.type}/${vm.vmid}/clone`, {
          node:      vm.node,
          newid:     parseInt(job.vmid),
          name:      job.name,
          target:    targetNode || vm.node,
          full:      fullClone,
          pool:      pool.trim() || undefined,
        })
        updateJob(job.index, { status: 'done' })
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Erreur'
        updateJob(job.index, { status: 'error', error: msg })
      }
    }

    setRunning(false)
    const errors = built.filter(j => j.status === 'error').length
    if (errors === 0) {
      addToast(`${count} clone${count > 1 ? 's' : ''} créé${count > 1 ? 's' : ''} avec succès`, 'success')
      onDone?.()
    } else {
      addToast(`${count - errors} réussi(s), ${errors} échec(s)`, 'warning')
    }
  }

  const inputCls = "w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  const allDone = jobs.length > 0 && jobs.every(j => j.status === 'done' || j.status === 'error')

  const content = (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={!running ? onClose : undefined} />
      <div className="w-96 flex flex-col h-full overflow-hidden"
           style={{ backgroundColor: '#0d0d18', borderLeft: '1px solid #2a2a4a' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div className="flex items-center gap-2">
            <Copy size={16} className="text-harmony-400" />
            <span className="font-semibold text-white text-sm">Clone en masse</span>
            <span className="text-gray-500 text-xs">— {vm.name} #{vm.vmid}</span>
          </div>
          <button onClick={onClose} disabled={running} className="text-gray-500 hover:text-gray-300 disabled:opacity-40">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {jobs.length === 0 ? (
            <>
              {/* Config */}
              <div className="space-y-3">
                {/* Nombre */}
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Nombre de clones</label>
                  <div className="flex items-center gap-3">
                    <button onClick={() => setCount(c => Math.max(1, c - 1))}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200"
                            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
                      <Minus size={13} />
                    </button>
                    <span className="text-white font-semibold text-lg w-8 text-center">{count}</span>
                    <button onClick={() => setCount(c => Math.min(20, c + 1))}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200"
                            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
                      <Plus size={13} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-gray-400 mb-1">Préfixe des noms</label>
                  <input value={namePrefix} onChange={e => setNamePrefix(e.target.value)}
                         className={inputCls} style={inputStyle} />
                  <p className="text-[10px] text-gray-600 mt-0.5">
                    → {namePrefix}-1, {namePrefix}-2…
                  </p>
                </div>

                <div>
                  <label className="block text-xs text-gray-400 mb-1">Premier VMID</label>
                  <input type="number" value={startVmid}
                         onChange={e => setStartVmid(e.target.value)}
                         className={inputCls} style={inputStyle} />
                  <p className="text-[10px] text-gray-600 mt-0.5">
                    → VMID {startVmid}…{parseInt(startVmid) + count - 1}
                  </p>
                </div>

                <div>
                  <label className="block text-xs text-gray-400 mb-1">Nœud cible</label>
                  <input value={targetNode} onChange={e => setTargetNode(e.target.value)}
                         className={inputCls} style={inputStyle} />
                </div>

                <div>
                  <label className="block text-xs text-gray-400 mb-1">Pool <span className="text-gray-600">(optionnel)</span></label>
                  <input value={pool} onChange={e => setPool(e.target.value)}
                         placeholder="ex: Development"
                         className={inputCls} style={inputStyle} />
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={fullClone}
                         onChange={e => setFullClone(e.target.checked)}
                         className="accent-harmony-500 w-4 h-4" />
                  <span className="text-sm text-gray-300">Clone complet (linked si non coché)</span>
                </label>
              </div>

              {/* Preview */}
              <div className="rounded-lg p-3 space-y-1"
                   style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-xs text-gray-500 mb-2">Aperçu des VMs créées :</p>
                {Array.from({ length: Math.min(count, 5) }, (_, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="text-gray-300 font-mono">{namePrefix}-{i + 1}</span>
                    <span className="text-gray-500 font-mono">#{parseInt(startVmid) + i}</span>
                  </div>
                ))}
                {count > 5 && (
                  <p className="text-xs text-gray-600">… et {count - 5} de plus</p>
                )}
              </div>
            </>
          ) : (
            /* Progress */
            <div className="space-y-2">
              <p className="text-xs text-gray-400 mb-3">
                {running ? 'Clonage en cours…' : allDone ? 'Terminé' : ''}
              </p>
              {jobs.map(job => (
                <div key={job.index}
                     className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm"
                     style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <div className="w-4 flex-shrink-0">
                    {job.status === 'pending' && <span className="text-gray-600 text-xs">○</span>}
                    {job.status === 'running' && <Loader2 size={14} className="animate-spin text-harmony-400" />}
                    {job.status === 'done'    && <span className="text-emerald-400 text-xs">✓</span>}
                    {job.status === 'error'   && <span className="text-red-400 text-xs">✗</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-gray-300">{job.name}</span>
                    <span className="text-gray-500 text-xs ml-2 font-mono">#{job.vmid}</span>
                  </div>
                  {job.error && (
                    <span className="text-red-400 text-xs truncate max-w-24" title={job.error}>
                      {job.error}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 flex gap-2" style={{ borderTop: '1px solid #2a2a4a' }}>
          {jobs.length === 0 ? (
            <>
              <button
                onClick={handleRun}
                disabled={!namePrefix || !startVmid || count < 1}
                className="btn-primary flex-1 flex items-center justify-center gap-2 py-2 text-sm"
              >
                <Play size={13} />
                Lancer {count} clone{count > 1 ? 's' : ''}
              </button>
              <button onClick={onClose}
                      className="px-4 py-2 text-sm text-gray-400 hover:text-gray-200 rounded-lg transition-colors"
                      style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
                Annuler
              </button>
            </>
          ) : (
            <button
              onClick={onClose}
              disabled={running}
              className="btn-primary flex-1 flex items-center justify-center gap-2 py-2 text-sm disabled:opacity-50"
            >
              {running ? <Loader2 size={13} className="animate-spin" /> : 'Fermer'}
            </button>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
