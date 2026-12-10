import type { Vm } from '../api/types'
import { useFetch } from '../hooks/useFetch'
import { useClusterChoice, useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Zap, CheckCircle2, AlertTriangle } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { checkMigration, startMigration } from '../api/liveMigration'

export default function LiveMigration() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useClusterChoice()
  const { data, error: vmsError } = useFetch<{ vms: Vm[] }>(clusterId ? `/clusters/${clusterId}/vms` : null)
  const vms = data?.vms ?? []
  const [vmid, setVmid] = useState(0)
  const selectedVm = vms.find(v => v.vmid === vmid) ?? vms[0]
  const { nodes, nodesError } = useNodeOf(clusterId)
  const targets = nodes.filter(n => n !== selectedVm?.node)
  const [target, setTarget] = useState('')
  const targetNode = targets.includes(target) ? target : targets[0] ?? ''
  const ready = !!selectedVm && !!targetNode
  const [online, setOnline] = useState(true)
  const [storageTarget, setStorageTarget] = useState('')
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<any>(null)
  const [migrating, setMigrating] = useState(false)
  const [lastUpid, setLastUpid] = useState('')

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  // A verdict only holds for the VM and the target it was asked for
  useEffect(() => { setCheckResult(null); setLastUpid('') }, [selectedVm?.vmid, targetNode])

  const handleCheck = async () => {
    if (!ready) return
    setChecking(true)
    setCheckResult(null)
    try {
      const r: any = await checkMigration(clusterId, selectedVm.type, selectedVm.vmid, selectedVm.node, targetNode)
      const raw = r.raw ?? {}
      const blocked = raw.not_allowed_nodes?.[targetNode]
      setCheckResult({
        allowed: r.allowed && !blocked,
        not_allowed_reasons: blocked ? [JSON.stringify(blocked)] : raw.error ? [raw.error] : [],
        local_disks: (raw.local_disks ?? []).map((d: any) => d.volid ?? String(d)),
        local_resources: raw.local_resources ?? [],
      })
    } catch (e) {
      addToast(`Vérification impossible : ${errorMessage(e)}`, 'error')
    } finally {
      setChecking(false)
    }
  }

  const handleMigrate = async () => {
    if (!ready) return
    setMigrating(true)
    setLastUpid('')
    try {
      const r = await startMigration(clusterId, selectedVm.type, selectedVm.vmid, {
        node: selectedVm.node,
        target: targetNode,
        online,
        storage: storageTarget || undefined,
      })
      setLastUpid(r.upid)
      addToast(`Migration lancée — UPID: ${r.upid}`, 'success')
    } catch (e) {
      addToast(`Migration non lancée : ${errorMessage(e)}`, 'error')
    } finally {
      setMigrating(false)
    }
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Migration Live</h1>
          <p className="text-sm text-gray-400 mt-1">Migrez vos VMs entre nœuds sans interruption</p>
        </div>
      </div>

      <LoadError message={vmsError ?? nodesError} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Config */}
        <div className="card space-y-4">
          <h2 className="text-sm font-semibold text-white">Configuration</h2>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls + ' w-full'}>
              {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">VM source</label>
            <select
              value={selectedVm?.vmid ?? ''}
              onChange={e => setVmid(parseInt(e.target.value))}
              className={selectCls + ' w-full'}
            >
              {vms.map(v => (
                <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name} ({v.type}) @ {v.node}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Nœud destination</label>
            <select value={targetNode} onChange={e => setTarget(e.target.value)} className={selectCls + ' w-full'}>
              {targets.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Stockage destination (optionnel)</label>
            <input
              value={storageTarget}
              onChange={e => setStorageTarget(e.target.value)}
              placeholder="ex: local-lvm"
              className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"
            />
          </div>

          <label className="flex items-center gap-3 cursor-pointer">
            <div
              onClick={() => setOnline(v => !v)}
              className={`relative w-10 h-5 rounded-full transition-colors ${online ? 'bg-harmony-500' : 'bg-gray-700'}`}
            >
              <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${online ? 'translate-x-5' : ''}`} />
            </div>
            <span className="text-sm text-gray-300">Migration à chaud (online)</span>
          </label>

          <div className="flex gap-3">
            <button onClick={handleCheck} disabled={checking || !ready}
              className="flex-1 px-4 py-2 rounded-lg text-sm text-gray-300 border border-[#2a2a4a] hover:bg-white/5 transition-colors disabled:opacity-50">
              {checking ? 'Vérification…' : 'Vérifier'}
            </button>
            <button onClick={handleMigrate} disabled={migrating || !ready}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
              <Zap size={14} />
              {migrating ? 'Migration…' : 'Migrer'}
            </button>
          </div>

          {lastUpid && (
            <div className="p-3 rounded-lg bg-emerald-900/20 border border-emerald-800/50">
              <p className="text-xs text-emerald-400">Migration lancée</p>
              <p className="text-xs text-gray-400 font-mono mt-1 break-all">{lastUpid}</p>
            </div>
          )}
        </div>

        {/* Check result */}
        <div className="card space-y-3">
          <h2 className="text-sm font-semibold text-white">Résultat de vérification</h2>
          {!checkResult ? (
            <p className="text-sm text-gray-500">Cliquez sur "Vérifier" pour contrôler les préconditions</p>
          ) : (
            <div className="space-y-3">
              <div className={`flex items-center gap-2 p-3 rounded-lg ${checkResult.allowed !== false ? 'bg-emerald-900/20 border border-emerald-800/50' : 'bg-red-900/20 border border-red-800/50'}`}>
                {checkResult.allowed !== false
                  ? <CheckCircle2 size={16} className="text-emerald-400 flex-shrink-0" />
                  : <AlertTriangle size={16} className="text-red-400 flex-shrink-0" />
                }
                <span className={`text-sm ${checkResult.allowed !== false ? 'text-emerald-400' : 'text-red-400'}`}>
                  {checkResult.allowed !== false ? 'Migration autorisée' : 'Migration bloquée'}
                </span>
              </div>

              {checkResult.not_allowed_reasons?.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-gray-500 font-medium">Raisons de blocage :</p>
                  {checkResult.not_allowed_reasons.map((r: string, i: number) => (
                    <p key={i} className="text-xs text-red-400 font-mono">{r}</p>
                  ))}
                </div>
              )}

              {checkResult.local_disks?.length > 0 && (
                <div>
                  <p className="text-xs text-gray-500 font-medium">Disques locaux :</p>
                  <p className="text-xs text-yellow-400">{checkResult.local_disks.join(', ')}</p>
                </div>
              )}

              {checkResult.local_resources?.length > 0 && (
                <div>
                  <p className="text-xs text-gray-500 font-medium">Ressources locales :</p>
                  <p className="text-xs text-yellow-400">{checkResult.local_resources.join(', ')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
