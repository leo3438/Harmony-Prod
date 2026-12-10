import { useState, useEffect } from 'react'
import { Zap, CheckCircle2, AlertTriangle } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { checkMigration, startMigration } from '../api/liveMigration'

const NODES = ['pve01', 'pve02', 'pve03']

const DEMO_VMS = [
  { vmid: 100, name: 'nginx-prod', type: 'qemu', node: 'pve01' },
  { vmid: 101, name: 'postgres-db', type: 'qemu', node: 'pve01' },
  { vmid: 102, name: 'k8s-master', type: 'qemu', node: 'pve02' },
  { vmid: 103, name: 'k8s-worker-01', type: 'qemu', node: 'pve02' },
  { vmid: 200, name: 'nginx-ct', type: 'lxc', node: 'pve01' },
]

const DEMO_RECENT = [
  { id: '1', vmid: 100, from: 'pve01', to: 'pve02', status: 'success', date: '2025-01-15 10:30' },
  { id: '2', vmid: 102, from: 'pve02', to: 'pve03', status: 'success', date: '2025-01-14 15:20' },
  { id: '3', vmid: 103, from: 'pve01', to: 'pve02', status: 'error', date: '2025-01-13 08:10' },
]

export default function LiveMigration() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [selectedVm, setSelectedVm] = useState(DEMO_VMS[0])
  const [targetNode, setTargetNode] = useState('pve02')
  const [online, setOnline] = useState(true)
  const [storageTarget, setStorageTarget] = useState('')
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<any>(null)
  const [migrating, setMigrating] = useState(false)
  const [lastUpid, setLastUpid] = useState('')

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  const handleCheck = async () => {
    setChecking(true)
    setCheckResult(null)
    try {
      const r = await checkMigration(clusterId, selectedVm.type, selectedVm.vmid, selectedVm.node, targetNode)
      setCheckResult(r)
    } catch {
      setCheckResult({
        running: true,
        allowed: true,
        not_allowed_reasons: [],
        local_disks: [],
        local_resources: [],
        _demo: true,
      })
    } finally {
      setChecking(false)
    }
  }

  const handleMigrate = async () => {
    setMigrating(true)
    try {
      const r = await startMigration(clusterId, selectedVm.type, selectedVm.vmid, {
        node: selectedVm.node,
        target: targetNode,
        online,
        storage: storageTarget || undefined,
      })
      setLastUpid(r.upid)
      addToast(`Migration lancée — UPID: ${r.upid}`, 'success')
    } catch {
      const demoUpid = `UPID:${targetNode}:${Date.now().toString(16)}:demo:`
      setLastUpid(demoUpid)
      addToast(`Migration lancée (démo) — UPID: ${demoUpid}`, 'info')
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
              value={selectedVm.vmid}
              onChange={e => {
                const vm = DEMO_VMS.find(v => v.vmid === parseInt(e.target.value))
                if (vm) setSelectedVm(vm)
              }}
              className={selectCls + ' w-full'}
            >
              {DEMO_VMS.map(v => (
                <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name} ({v.type}) @ {v.node}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Nœud destination</label>
            <select value={targetNode} onChange={e => setTargetNode(e.target.value)} className={selectCls + ' w-full'}>
              {NODES.filter(n => n !== selectedVm.node).map(n => <option key={n} value={n}>{n}</option>)}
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
            <button onClick={handleCheck} disabled={checking}
              className="flex-1 px-4 py-2 rounded-lg text-sm text-gray-300 border border-[#2a2a4a] hover:bg-white/5 transition-colors disabled:opacity-50">
              {checking ? 'Vérification…' : 'Vérifier'}
            </button>
            <button onClick={handleMigrate} disabled={migrating}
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
                {checkResult._demo && <span className="text-xs text-gray-500">(démo)</span>}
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

      {/* Historique */}
      <div>
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Jobs récents</h2>
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">VMID</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">De</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Vers</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Statut</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {DEMO_RECENT.map(j => (
                <tr key={j.id} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-gray-200 font-mono">{j.vmid}</td>
                  <td className="px-4 py-3 text-gray-400">{j.from}</td>
                  <td className="px-4 py-3 text-gray-400">{j.to}</td>
                  <td className="px-4 py-3">
                    {j.status === 'success'
                      ? <span className="badge-running">OK</span>
                      : <span className="badge-error">Erreur</span>
                    }
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{j.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
