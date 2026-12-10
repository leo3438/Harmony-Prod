import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Play, Square, RotateCw, Power, X,
  CheckCircle2, XCircle, Loader2, Zap
} from 'lucide-react'
import type { Vm } from '../../api/types'
import { vmAction } from '../../api/actions'
import type { VmAction } from '../../api/actions'
import clsx from 'clsx'

// ── Types ─────────────────────────────────────────────────────────────────────

interface ActionDef {
  action: VmAction
  icon: React.ReactNode
  label: string
  className: string
  onlyWhen?: ('running' | 'stopped' | 'paused' | 'suspended')[]
}

const BATCH_ACTIONS: ActionDef[] = [
  { action: 'start',    icon: <Play    size={13} />, label: 'Démarrer',     className: 'text-emerald-400 hover:bg-emerald-900/30 border-emerald-800/50', onlyWhen: ['stopped'] },
  { action: 'reboot',   icon: <RotateCw size={13}/>, label: 'Redémarrer',   className: 'text-yellow-400  hover:bg-yellow-900/30  border-yellow-800/50',  onlyWhen: ['running'] },
  { action: 'shutdown', icon: <Power   size={13} />, label: 'Arrêt propre', className: 'text-orange-400  hover:bg-orange-900/30  border-orange-800/50',  onlyWhen: ['running'] },
  { action: 'stop',     icon: <Square  size={13} />, label: 'Forcer arrêt', className: 'text-red-400     hover:bg-red-900/30     border-red-800/50' },
]

export type BatchResult = {
  vm: Vm
  status: 'pending' | 'success' | 'error'
  message?: string
}

// ── Modal résultats ────────────────────────────────────────────────────────────

function ResultsModal({
  action, results, onClose,
}: {
  action: VmAction
  results: BatchResult[]
  onClose: () => void
}) {
  const done    = results.filter(r => r.status !== 'pending').length
  const success = results.filter(r => r.status === 'success').length
  const errors  = results.filter(r => r.status === 'error').length
  const running = results.some(r => r.status === 'pending')

  const ACTION_LABEL: Record<VmAction, string> = {
    start: 'Démarrage', stop: 'Arrêt forcé', reboot: 'Redémarrage',
    shutdown: 'Arrêt propre', suspend: 'Suspension', resume: 'Reprise',
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-40"
           style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(2px)' }}
           onClick={!running ? onClose : undefined} />

      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl shadow-2xl"
             style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4"
               style={{ borderBottom: '1px solid #2a2a4a' }}>
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-harmony-400" />
              <h2 className="text-sm font-semibold text-white">
                {ACTION_LABEL[action]} en masse
              </h2>
            </div>
            {!running && (
              <button onClick={onClose} className="text-gray-500 hover:text-gray-300">
                <X size={18} />
              </button>
            )}
          </div>

          {/* Progress */}
          {running && (
            <div className="px-5 pt-4">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1.5">
                <span>{done} / {results.length}</span>
                <span>{Math.round((done / results.length) * 100)}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
                <div className="h-1.5 rounded-full bg-harmony-500 transition-all duration-300"
                     style={{ width: `${(done / results.length) * 100}%` }} />
              </div>
            </div>
          )}

          {/* Liste */}
          <div className="px-5 py-4 space-y-1.5 max-h-72 overflow-y-auto">
            {results.map(r => (
              <div key={r.vm.vmid}
                   className="flex items-center gap-3 px-3 py-2 rounded-lg"
                   style={{ backgroundColor: '#1a1a2e' }}>
                <div className="flex-shrink-0">
                  {r.status === 'pending' && <Loader2 size={13} className="animate-spin text-harmony-400" />}
                  {r.status === 'success' && <CheckCircle2 size={13} className="text-emerald-400" />}
                  {r.status === 'error'   && <XCircle      size={13} className="text-red-400" />}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-white font-medium">{r.vm.name}</span>
                  <span className="text-xs text-gray-500 ml-1 font-mono">#{r.vm.vmid}</span>
                  {r.message && (
                    <p className="text-[11px] text-red-400 truncate mt-0.5">{r.message}</p>
                  )}
                </div>
                <span className="text-[11px] text-gray-600 flex-shrink-0">{r.vm.node}</span>
              </div>
            ))}
          </div>

          {/* Footer */}
          {!running && (
            <div className="px-5 pb-4 flex items-center justify-between">
              <p className="text-xs text-gray-500">
                {success > 0 && <span className="text-emerald-400">{success} succès</span>}
                {success > 0 && errors > 0 && ' · '}
                {errors > 0  && <span className="text-red-400">{errors} erreur{errors > 1 ? 's' : ''}</span>}
              </p>
              <button onClick={onClose} className="btn-primary text-xs px-4 py-1.5">
                Fermer
              </button>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}

// ── Barre flottante ────────────────────────────────────────────────────────────

interface Props {
  selectedVms: Vm[]
  onClear: () => void
  onRefresh?: () => void
}

export function BatchActionBar({ selectedVms, onClear, onRefresh }: Props) {
  const [results,       setResults]       = useState<BatchResult[] | null>(null)
  const [activeAction,  setActiveAction]  = useState<VmAction | null>(null)

  if (selectedVms.length === 0) return null

  // Calculer les actions disponibles selon les statuts sélectionnés
  const statuses = new Set(selectedVms.map(v => v.status))
  const allStopped  = [...statuses].every(s => s === 'stopped')
  const allRunning  = [...statuses].every(s => s === 'running')
  const hasRunning  = statuses.has('running')
  const hasStopped  = statuses.has('stopped')

  const availableActions = BATCH_ACTIONS.filter(a => {
    if (!a.onlyWhen) return true
    if (allStopped && a.onlyWhen.includes('stopped')) return true
    if (allRunning  && a.onlyWhen.includes('running')) return true
    if (!allStopped && !allRunning) return true  // mixte → tout afficher
    return false
  })

  const handleAction = async (action: VmAction) => {
    setActiveAction(action)
    const initial: BatchResult[] = selectedVms.map(vm => ({
      vm, status: 'pending',
    }))
    setResults(initial)

    // Exécuter en parallèle
    await Promise.allSettled(
      selectedVms.map(async (vm, idx) => {
        try {
          await vmAction(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node, action)
          setResults(prev => prev
            ? prev.map((r, i) => i === idx ? { ...r, status: 'success' } : r)
            : prev
          )
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erreur'
          setResults(prev => prev
            ? prev.map((r, i) => i === idx ? { ...r, status: 'error', message: msg } : r)
            : prev
          )
        }
      })
    )

    // Refresh global après ~2s
    setTimeout(() => onRefresh?.(), 2000)
  }

  const handleClose = () => {
    setResults(null)
    setActiveAction(null)
    onClear()
  }

  return (
    <>
      {/* Barre flottante */}
      {createPortal(
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl"
          style={{
            backgroundColor: '#16162a',
            border: '1px solid #3a3a5a',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}
        >
          {/* Sélection */}
          <div className="flex items-center gap-2 pr-3" style={{ borderRight: '1px solid #2a2a4a' }}>
            <div className="w-5 h-5 rounded bg-harmony-600 flex items-center justify-center">
              <span className="text-[10px] font-bold text-white">{selectedVms.length}</span>
            </div>
            <span className="text-xs text-gray-300 whitespace-nowrap">
              VM{selectedVms.length > 1 ? 's' : ''} sélectionnée{selectedVms.length > 1 ? 's' : ''}
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1.5">
            {availableActions.map(a => (
              <button
                key={a.action}
                onClick={() => handleAction(a.action)}
                title={a.label}
                className={clsx(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
                  a.className
                )}
              >
                {a.icon}
                <span className="hidden sm:inline">{a.label}</span>
              </button>
            ))}
          </div>

          {/* Désélectionner */}
          <button
            onClick={onClear}
            title="Désélectionner tout"
            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-[#2a2a4a] transition-colors"
          >
            <X size={14} />
          </button>
        </div>,
        document.body
      )}

      {/* Modal résultats */}
      {results && activeAction && (
        <ResultsModal
          action={activeAction}
          results={results}
          onClose={handleClose}
        />
      )}
    </>
  )
}
