import { errorMessage } from '../../api/errors'
import { LoadError } from '../../components/ui/LoadError'
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Shield, Loader2, Plus, Trash2, ChevronDown, ChevronUp,
  ShieldCheck, ShieldOff, AlertTriangle
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import {
  listVmRules, createVmRule, deleteVmRule,
  getVmFwOptions, updateVmFwOptions
} from '../../api/firewall'
import type { FirewallRule, FirewallOptions } from '../../api/firewall'
import type { Vm } from '../../api/types'
import clsx from 'clsx'

const ACTION_COLOR: Record<string, string> = {
  ACCEPT: 'text-emerald-400 bg-emerald-900/20',
  DROP:   'text-red-400 bg-red-900/20',
  REJECT: 'text-orange-400 bg-orange-900/20',
}
const TYPE_COLOR: Record<string, string> = {
  in:      'text-blue-400',
  out:     'text-purple-400',
  forward: 'text-yellow-400',
}

const EMPTY_RULE = {
  type:    'in'    as const,
  action:  'ACCEPT'as const,
  enable:  1,
  proto:   '',
  dport:   '',
  source:  '',
  dest:    '',
  comment: '',
}

interface Props {
  vm: Vm
  onClose: () => void
}

export function FirewallDrawer({ vm, onClose }: Props) {
  const addToast = useAppStore(s => s.addToast)

  const [rules,   setRules]   = useState<FirewallRule[]>([])
  const [options, setOptions] = useState<FirewallOptions>({ enable: 0 })
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [deleting, setDeleting] = useState<number | null>(null)
  const [togglingFw, setTogglingFw] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newRule, setNewRule] = useState<{
    type: 'in' | 'out'
    action: 'ACCEPT' | 'DROP' | 'REJECT'
    enable: number
    proto: string
    dport: string
    source: string
    dest: string
    comment: string
  }>({ ...EMPTY_RULE })

  const reload = () => {
    setLoading(true)
    Promise.all([
      listVmRules(vm.cluster_id, vm.type, vm.vmid, vm.node),
      getVmFwOptions(vm.cluster_id, vm.type, vm.vmid, vm.node),
    ]).then(([r, o]) => {
      setRules(r as FirewallRule[])
      setOptions(o as FirewallOptions)
      setError(null)
    }).catch(e => setError(errorMessage(e))).finally(() => setLoading(false))
  }

  useEffect(reload, [vm.vmid])

  const toggleFirewall = async () => {
    setTogglingFw(true)
    try {
      await updateVmFwOptions(vm.cluster_id, vm.type, vm.vmid, {
        node:   vm.node,
        enable: options.enable ? 0 : 1,
      })
      setOptions(o => ({ ...o, enable: o.enable ? 0 : 1 }))
      addToast(`Firewall ${options.enable ? 'désactivé' : 'activé'}`, 'success')
    } catch (e: unknown) {
      addToast(errorMessage(e), 'error')
    } finally {
      setTogglingFw(false)
    }
  }

  const handleDelete = async (pos: number) => {
    setDeleting(pos)
    try {
      await deleteVmRule(vm.cluster_id, vm.type, vm.vmid, pos, vm.node)
      addToast('Règle supprimée', 'success')
      reload()
    } catch (e: unknown) {
      addToast(errorMessage(e), 'error')
    } finally {
      setDeleting(null)
    }
  }

  const handleCreate = async () => {
    try {
      const rule: Record<string, unknown> = {
        node:   vm.node,
        type:   newRule.type,
        action: newRule.action,
        enable: 1,
      }
      if (newRule.proto)   rule.proto   = newRule.proto
      if (newRule.dport)   rule.dport   = newRule.dport
      if (newRule.source)  rule.source  = newRule.source
      if (newRule.dest)    rule.dest    = newRule.dest
      if (newRule.comment) rule.comment = newRule.comment

      await createVmRule(vm.cluster_id, vm.type, vm.vmid, rule as Parameters<typeof createVmRule>[3])
      addToast('Règle créée', 'success')
      setShowAdd(false)
      setNewRule({ ...EMPTY_RULE })
      reload()
    } catch (e: unknown) {
      addToast(errorMessage(e), 'error')
    }
  }

  const sel = 'w-full text-gray-200 text-sm rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500'
  const inp = 'w-full text-gray-200 text-sm rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500'
  const sty = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  return createPortal(
    <>
      <div className="fixed inset-0 z-40"
           style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
           onClick={onClose} />
      <div className="fixed right-0 top-0 h-full z-50 flex flex-col"
           style={{ width: '520px', backgroundColor: '#0f0f1a', borderLeft: '1px solid #2a2a4a' }}>

        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <div className="flex items-center gap-2">
              <Shield size={16} className="text-harmony-400" />
              <h2 className="font-semibold text-white text-sm">Firewall</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {vm.name} · #{vm.vmid} · {vm.node}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 p-1 rounded">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">

          {loading ? (
            <div className="flex items-center gap-2 text-gray-500 py-8 justify-center text-sm">
              <Loader2 size={16} className="animate-spin" /> Chargement…
            </div>
          ) : error ? <LoadError message={error} /> : (
            <>
              {/* Toggle firewall */}
              <div className="flex items-center justify-between p-3.5 rounded-xl"
                   style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="flex items-center gap-2.5">
                  {options.enable
                    ? <ShieldCheck size={16} className="text-emerald-400" />
                    : <ShieldOff   size={16} className="text-gray-500" />
                  }
                  <div>
                    <p className="text-sm font-medium text-white">
                      Firewall {options.enable ? 'activé' : 'désactivé'}
                    </p>
                    <p className="text-xs text-gray-500">
                      {options.enable
                        ? `Politique : in=${options.policy_in ?? 'DROP'} / out=${options.policy_out ?? 'ACCEPT'}`
                        : 'Tout le trafic est autorisé'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={toggleFirewall}
                  disabled={togglingFw}
                  className={clsx(
                    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                    options.enable
                      ? 'bg-red-900/30 text-red-400 hover:bg-red-900/50'
                      : 'bg-emerald-900/30 text-emerald-400 hover:bg-emerald-900/50'
                  )}
                >
                  {togglingFw
                    ? <Loader2 size={12} className="animate-spin" />
                    : options.enable ? 'Désactiver' : 'Activer'
                  }
                </button>
              </div>

              {/* Avertissement si firewall désactivé */}
              {!options.enable && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs"
                     style={{ backgroundColor: '#2a1a0a', border: '1px solid #78350f' }}>
                  <AlertTriangle size={12} className="text-yellow-500 flex-shrink-0" />
                  <p className="text-yellow-600">
                    Le firewall est désactivé — les règles existent mais ne sont pas appliquées.
                  </p>
                </div>
              )}

              {/* Bouton ajouter */}
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Règles ({rules.length})
                </p>
                <button
                  onClick={() => setShowAdd(a => !a)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                >
                  {showAdd ? <ChevronUp size={12} /> : <Plus size={12} />}
                  {showAdd ? 'Annuler' : 'Ajouter règle'}
                </button>
              </div>

              {/* Formulaire ajout */}
              {showAdd && (
                <div className="rounded-xl p-4 space-y-3"
                     style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Direction</p>
                      <select value={newRule.type}
                              onChange={e => setNewRule(r => ({ ...r, type: e.target.value as 'in'|'out' }))}
                              className={sel} style={sty}>
                        <option value="in">Entrante (in)</option>
                        <option value="out">Sortante (out)</option>
                      </select>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Action</p>
                      <select value={newRule.action}
                              onChange={e => setNewRule(r => ({ ...r, action: e.target.value as 'ACCEPT'|'DROP'|'REJECT' }))}
                              className={sel} style={sty}>
                        <option value="ACCEPT">ACCEPT</option>
                        <option value="DROP">DROP</option>
                        <option value="REJECT">REJECT</option>
                      </select>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Protocole</p>
                      <select value={newRule.proto}
                              onChange={e => setNewRule(r => ({ ...r, proto: e.target.value }))}
                              className={sel} style={sty}>
                        <option value="">Tous</option>
                        <option value="tcp">TCP</option>
                        <option value="udp">UDP</option>
                        <option value="icmp">ICMP</option>
                      </select>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Port dest.</p>
                      <input value={newRule.dport}
                             onChange={e => setNewRule(r => ({ ...r, dport: e.target.value }))}
                             placeholder="80, 443, 8000-9000"
                             className={inp} style={sty} />
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Source</p>
                      <input value={newRule.source}
                             onChange={e => setNewRule(r => ({ ...r, source: e.target.value }))}
                             placeholder="192.168.0.0/24"
                             className={inp} style={sty} />
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Destination</p>
                      <input value={newRule.dest}
                             onChange={e => setNewRule(r => ({ ...r, dest: e.target.value }))}
                             placeholder="IP ou réseau"
                             className={inp} style={sty} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Commentaire</p>
                    <input value={newRule.comment}
                           onChange={e => setNewRule(r => ({ ...r, comment: e.target.value }))}
                           placeholder="ex: autoriser HTTP"
                           className={inp} style={sty} />
                  </div>
                  <button onClick={handleCreate}
                          className="btn-primary w-full flex items-center justify-center gap-2 py-2 text-sm">
                    <Plus size={13} /> Créer la règle
                  </button>
                </div>
              )}

              {/* Table des règles */}
              {rules.length === 0 ? (
                <p className="text-center text-gray-600 py-6 text-sm">Aucune règle de firewall</p>
              ) : (
                <div className="space-y-1.5">
                  {rules.map(r => (
                    <div key={r.pos}
                         className={clsx(
                           'flex items-center gap-3 px-3 py-2.5 rounded-lg',
                           !r.enable && 'opacity-40'
                         )}
                         style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>

                      <span className={clsx('text-xs font-mono font-bold', TYPE_COLOR[r.type] ?? 'text-gray-400')}>
                        {r.type.toUpperCase()}
                      </span>

                      <span className={clsx('text-[11px] px-1.5 py-0.5 rounded font-mono', ACTION_COLOR[r.action] ?? '')}>
                        {r.action}
                      </span>

                      <div className="flex-1 min-w-0 text-xs text-gray-400 truncate">
                        {r.proto && <span className="mr-1.5 text-gray-500">{r.proto.toUpperCase()}</span>}
                        {r.source && <span>src:{r.source} </span>}
                        {r.dest   && <span>→{r.dest} </span>}
                        {r.dport  && <span>:{r.dport}</span>}
                        {r.comment && <span className="text-gray-600 ml-1">— {r.comment}</span>}
                        {!r.proto && !r.source && !r.dest && !r.dport && (
                          <span className="text-gray-600">Tout le trafic</span>
                        )}
                      </div>

                      <button
                        onClick={() => handleDelete(r.pos)}
                        disabled={deleting === r.pos}
                        className="p-1 rounded text-gray-600 hover:text-red-400 hover:bg-red-900/20 transition-colors flex-shrink-0"
                        title="Supprimer"
                      >
                        {deleting === r.pos
                          ? <Loader2 size={12} className="animate-spin" />
                          : <Trash2 size={12} />
                        }
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
