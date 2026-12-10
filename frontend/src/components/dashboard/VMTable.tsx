import { useState } from 'react'
import type { Vm } from '../../api/types'
import { fmtBytes, fmtCpu, fmtUptime } from '../../utils/format'
import { Play, Square, RotateCw, Power, Moon, Loader2, Camera, HardDrive, ChevronRight, ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import { vmAction, getVmStatus } from '../../api/actions'
import type { VmAction } from '../../api/actions'
import { SnapshotDrawer } from '../vm/SnapshotDrawer'
import { BackupDrawer } from '../vm/BackupDrawer'
import { BatchActionBar } from './BatchActionBar'
import { HealthScoreBadge } from './HealthScoreBadge'
import clsx from 'clsx'

function calcVmScore(vm: Vm): number {
  let score = 100
  if (vm.status !== 'running') return 70
  const cpu = vm.cpu ?? 0
  const memRatio = vm.maxmem ? (vm.mem ?? 0) / vm.maxmem : 0
  if (cpu > 0.95) score -= 35
  else if (cpu > 0.85) score -= 20
  if (memRatio > 0.90) score -= 20
  return Math.max(0, score)
}

interface Props {
  vms: Vm[]
  loading?: boolean
  onRefresh?: () => void
}

const STATUS_BADGE: Record<string, string> = {
  running:   'badge-running',
  stopped:   'badge-stopped',
  paused:    'badge-paused',
  suspended: 'badge-paused',
}

interface ActionDef {
  action: VmAction
  icon: React.ReactNode
  label: string
  className: string
  onlyQemu?: boolean
}

const ACTIONS_BY_STATUS: Record<string, ActionDef[]> = {
  running: [
    { action: 'shutdown', icon: <Power size={13} />,    label: 'Arrêt propre', className: 'text-orange-400 hover:text-orange-300 hover:bg-orange-900/20' },
    { action: 'stop',     icon: <Square size={13} />,   label: 'Forcer arrêt', className: 'text-red-400 hover:text-red-300 hover:bg-red-900/20' },
    { action: 'reboot',   icon: <RotateCw size={13} />, label: 'Redémarrer',   className: 'text-yellow-400 hover:text-yellow-300 hover:bg-yellow-900/20' },
    { action: 'suspend',  icon: <Moon size={13} />,     label: 'Suspendre',    className: 'text-blue-400 hover:text-blue-300 hover:bg-blue-900/20', onlyQemu: true },
  ],
  stopped: [
    { action: 'start', icon: <Play size={13} />, label: 'Démarrer', className: 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-900/20' },
  ],
  paused: [
    { action: 'resume', icon: <Play size={13} />,   label: 'Reprendre',    className: 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-900/20', onlyQemu: true },
    { action: 'stop',   icon: <Square size={13} />, label: 'Forcer arrêt', className: 'text-red-400 hover:text-red-300 hover:bg-red-900/20' },
  ],
  suspended: [
    { action: 'resume', icon: <Play size={13} />,   label: 'Reprendre',    className: 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-900/20', onlyQemu: true },
    { action: 'stop',   icon: <Square size={13} />, label: 'Forcer arrêt', className: 'text-red-400 hover:text-red-300 hover:bg-red-900/20' },
  ],
}

function VmTypeBadge({ type }: { type: string }) {
  const cfg: Record<string, { label: string; cls: string }> = {
    qemu:   { label: 'VM',        cls: 'bg-blue-900/50 text-blue-300' },
    lxc:    { label: 'LXC',       cls: 'bg-harmony-900/50 text-harmony-300' },
    docker: { label: 'Container', cls: 'bg-cyan-900/50 text-cyan-300' },
    ec2:    { label: 'EC2',       cls: 'bg-orange-900/50 text-orange-300' },
    vmware: { label: 'VM',        cls: 'bg-sky-900/50 text-sky-300' },
    hyperv: { label: 'VM',        cls: 'bg-blue-900/50 text-blue-300' },
  }
  const c = cfg[type] ?? { label: type.toUpperCase(), cls: 'bg-gray-900/50 text-gray-300' }
  return (
    <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${c.cls}`}>{c.label}</span>
  )
}

export function VMTable({ vms, loading, onRefresh }: Props) {
  const navigate = useNavigate()
  const addToast = useAppStore(s => s.addToast)
  const [loadingKey,    setLoadingKey]    = useState<string | null>(null)
  const [snapshotVm,    setSnapshotVm]    = useState<Vm | null>(null)
  const [backupVm,      setBackupVm]      = useState<Vm | null>(null)
  const [statusOverride, setStatusOverride] = useState<Record<string, string>>({})

  // ── Sélection multi ──────────────────────────────────────────────────────────
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const vmKey = (vm: Vm) => `${vm.cluster_id}-${vm.vmid}`

  const toggleSelect = (key: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  const allSelected  = vms.length > 0 && vms.every(v => selected.has(vmKey(v)))
  const someSelected = vms.some(v => selected.has(vmKey(v)))

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelected(new Set())
    } else {
      setSelected(new Set(vms.map(vmKey)))
    }
  }

  const selectedVmsList = vms.filter(v => selected.has(vmKey(v)))

  const toDetail = (vm: Vm) => `/vms/${vm.cluster_id}/${vm.type}/${vm.vmid}?node=${vm.node}`

  // ── Action individuelle ───────────────────────────────────────────────────────

  const handleAction = async (vm: Vm, action: VmAction) => {
    const key = vmKey(vm)
    setLoadingKey(key)
    const actionLabels: Record<VmAction, string> = {
      start: 'démarrage', stop: 'arrêt forcé', reboot: 'redémarrage',
      shutdown: 'arrêt propre', suspend: 'suspension', resume: 'reprise',
    }
    try {
      await vmAction(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node, action)
      addToast(`${vm.name} — ${actionLabels[action]} lancé`, 'success')

      const nextStatus: Partial<Record<VmAction, string>> = {
        start: 'running', stop: 'stopped', shutdown: 'stopped',
        reboot: 'running', suspend: 'suspended', resume: 'running',
      }
      if (nextStatus[action]) {
        setStatusOverride(s => ({ ...s, [key]: nextStatus[action]! }))
      }

      setTimeout(async () => {
        try {
          const s = await getVmStatus(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node)
          setStatusOverride(o => ({ ...o, [key]: s.status }))
        } catch { /* ignore */ }
        onRefresh?.()
      }, 2000)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue'
      addToast(`${vm.name} — échec : ${msg}`, 'error')
    } finally {
      setLoadingKey(null)
    }
  }

  // ── Skeleton loading ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="card">
        <div className="animate-pulse space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-8 rounded" style={{ backgroundColor: '#1a1a2e' }} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="card overflow-x-auto">
        {/* Hint sélection */}
        {someSelected && (
          <p className="text-xs text-harmony-400 mb-3 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-harmony-400 inline-block" />
            {selected.size} VM{selected.size > 1 ? 's' : ''} sélectionnée{selected.size > 1 ? 's' : ''} — utilisez la barre en bas pour agir
          </p>
        )}

        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <th className="pb-2 pr-3 w-6">
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={el => { if (el) el.indeterminate = someSelected && !allSelected }}
                  onChange={toggleSelectAll}
                  className="accent-harmony-500 cursor-pointer"
                  title="Tout sélectionner"
                />
              </th>
              <th className="pb-2 font-medium">VMID</th>
              <th className="pb-2 font-medium">Nom</th>
              <th className="pb-2 font-medium hidden sm:table-cell">Type</th>
              <th className="pb-2 font-medium hidden sm:table-cell">Noeud</th>
              <th className="pb-2 font-medium">Statut</th>
              <th className="pb-2 font-medium hidden sm:table-cell">CPU</th>
              <th className="pb-2 font-medium hidden sm:table-cell">RAM</th>
              <th className="pb-2 font-medium hidden sm:table-cell">Uptime</th>
              <th className="pb-2 font-medium hidden sm:table-cell">Santé</th>
              <th className="pb-2 font-medium text-right pr-1">Actions</th>
            </tr>
          </thead>
          <tbody>
            {vms.map(vm => {
              const key           = vmKey(vm)
              const isLoading     = loadingKey === key
              const isSelected    = selected.has(key)
              const currentStatus = statusOverride[key] ?? vm.status
              const actions       = (ACTIONS_BY_STATUS[currentStatus] ?? []).filter(
                a => !a.onlyQemu || vm.type === 'qemu'
              )

              return (
                <tr
                  key={key}
                  className={clsx(
                    'table-row-hover transition-colors',
                    isSelected
                      ? 'bg-harmony-900/20'
                      : ''
                  )}
                  style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}
                >
                  {/* Checkbox */}
                  <td className="py-2 pr-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(key)}
                      className="accent-harmony-500 cursor-pointer"
                      onClick={e => e.stopPropagation()}
                    />
                  </td>

                  <td className="py-2 font-mono text-gray-400">{vm.vmid}</td>

                  {/* Nom cliquable */}
                  <td className="py-2.5 font-medium">
                    <button
                      onClick={() => navigate(toDetail(vm))}
                      className="text-white hover:text-harmony-400 transition-colors flex items-center gap-1.5 group"
                    >
                      {vm.name}
                      <ExternalLink size={11} className="opacity-0 group-hover:opacity-60 transition-opacity" />
                    </button>
                  </td>

                  <td className="py-2 hidden sm:table-cell">
                    <VmTypeBadge type={vm.type} />
                  </td>
                  <td className="py-2 text-gray-400 text-xs font-mono hidden sm:table-cell">{vm.node}</td>
                  <td className="py-2">
                    <span className={STATUS_BADGE[currentStatus] ?? 'badge-stopped'}>
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      {currentStatus}
                    </span>
                  </td>
                  <td className="py-2 text-gray-300 hidden sm:table-cell">{fmtCpu(vm.cpu)}</td>
                  <td className="py-2 text-gray-300 hidden sm:table-cell">{fmtBytes(vm.mem)} / {fmtBytes(vm.maxmem)}</td>
                  <td className="py-2 text-gray-400 hidden sm:table-cell">{fmtUptime(vm.uptime)}</td>
                  <td className="py-2 hidden sm:table-cell">
                    <HealthScoreBadge score={calcVmScore(vm)} size="sm" />
                  </td>

                  {/* Boutons actions — max 5 */}
                  <td className="py-2">
                    <div className="flex items-center justify-end gap-0.5">
                      {isLoading ? (
                        <Loader2 size={14} className="animate-spin text-harmony-400 mx-2" />
                      ) : (
                        actions.map(a => (
                          <button
                            key={a.action}
                            onClick={() => handleAction(vm, a.action)}
                            title={a.label}
                            disabled={isLoading}
                            className={clsx('p-1 rounded transition-colors', a.className)}
                          >
                            {a.icon}
                          </button>
                        ))
                      )}

                      {/* Snapshot */}
                      <button
                        onClick={() => setSnapshotVm(vm)}
                        title="Snapshots"
                        disabled={isLoading}
                        className="p-1 rounded text-gray-500 hover:text-harmony-400 hover:bg-[#1a1a2e] transition-colors"
                      >
                        <Camera size={13} />
                      </button>

                      {/* Backup */}
                      <button
                        onClick={() => setBackupVm(vm)}
                        title="Backups"
                        disabled={isLoading}
                        className="p-1 rounded text-gray-500 hover:text-harmony-400 hover:bg-[#1a1a2e] transition-colors"
                      >
                        <HardDrive size={13} />
                      </button>

                      {/* Lien vers page détail */}
                      <button
                        onClick={() => navigate(toDetail(vm))}
                        title="Voir détails"
                        className="p-1 rounded text-gray-600 hover:text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {vms.length === 0 && (
          <p className="text-center text-gray-500 py-6 text-sm">Aucune VM / LXC trouvée</p>
        )}
      </div>

      {/* Drawers */}
      {snapshotVm && (
        <SnapshotDrawer vm={snapshotVm} onClose={() => setSnapshotVm(null)} />
      )}
      {backupVm && (
        <BackupDrawer vm={backupVm} onClose={() => setBackupVm(null)} />
      )}

      {/* Barre d'action groupée */}
      <BatchActionBar
        selectedVms={selectedVmsList}
        onClear={() => setSelected(new Set())}
        onRefresh={onRefresh}
      />
    </>
  )
}
