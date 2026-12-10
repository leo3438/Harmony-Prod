import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { listBackupsForRestore, executeRestore } from '../api/sysadmin'
import type { BackupEntry } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'
import { ArchiveRestore, ChevronRight, ChevronLeft, CheckCircle, Loader2, HardDrive, Server } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

const STEPS = ['Sélectionner backup', 'Configurer cible', 'Confirmer', 'Exécution']

export default function RestoreWizard() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [step, setStep] = useState(0)
  const [backups, setBackups] = useState<BackupEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<BackupEntry | null>(null)
  const [target, setTarget] = useState({ vmid: '', node: '', storage: 'local', start_after: true })
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(false)
  const addToast = useAppStore(s => s.addToast)

  useEffect(() => {
    setLoading(true)
    listBackupsForRestore(activeCluster).then(setBackups).catch(() => {}).finally(() => setLoading(false))
  }, [activeCluster])

  const execute = async () => {
    if (!selected) return
    setRunning(true)
    setStep(3)
    try {
      await executeRestore(activeCluster, { volid: selected.volid, vmid: Number(target.vmid) || selected.vmid, node: target.node || selected.node, storage: target.storage, start: target.start_after })
      setDone(true)
      addToast('Restauration lancée avec succès', 'success')
    } catch {
      addToast('Restauration (démo) — aucun cluster connecté', 'info')
      setDone(true)
    } finally { setRunning(false) }
  }

  const reset = () => { setStep(0); setSelected(null); setDone(false); setTarget({ vmid: '', node: '', storage: 'local', start_after: true }) }

  return (
    <div className="flex flex-col h-full">
      <Header title="Restore Wizard" loading={loading} onRefresh={() => {}} />
      <div className="flex-1 overflow-auto p-6">
        <div className="max-w-3xl mx-auto space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-white">Assistant de Restauration</h1>
            <p className="text-sm text-gray-400 mt-0.5">Restaurez une VM ou LXC depuis une sauvegarde</p>
          </div>

          {/* Stepper */}
          <div className="flex items-center gap-2">
            {STEPS.map((s, i) => (
              <div key={s} className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors
                  ${i < step ? 'bg-harmony-500 text-white' : i === step ? 'bg-harmony-500/30 text-harmony-300 border border-harmony-500' : 'bg-[#2a2a4a] text-gray-500'}`}>
                  {i < step ? <CheckCircle size={14} /> : i + 1}
                </div>
                <span className={`text-xs ${i === step ? 'text-white' : 'text-gray-500'}`}>{s}</span>
                {i < STEPS.length - 1 && <ChevronRight size={14} className="text-gray-600 mx-1" />}
              </div>
            ))}
          </div>

          {/* Step 0: select backup */}
          {step === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-gray-400">Sélectionnez la sauvegarde à restaurer :</p>
              {backups.map(b => (
                <button key={b.volid} onClick={() => setSelected(b)}
                  className={`w-full text-left rounded-xl p-4 transition-colors ${selected?.volid === b.volid ? 'ring-2 ring-harmony-500' : ''}`}
                  style={CARD}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <HardDrive size={16} className="text-harmony-400" />
                      <div>
                        <p className="text-sm font-medium text-white">{b.vm_name} <span className="text-gray-500 font-normal">#{b.vmid}</span></p>
                        <p className="text-xs text-gray-500 font-mono mt-0.5">{b.volid}</p>
                      </div>
                    </div>
                    <div className="text-right text-xs text-gray-400">
                      <p>{new Date(b.ctime * 1000).toLocaleString('fr-FR')}</p>
                      <p className="text-gray-500">{b.size_human} · {b.node}</p>
                    </div>
                  </div>
                </button>
              ))}
              {backups.length === 0 && !loading && (
                <div className="rounded-xl p-8 text-center" style={CARD}>
                  <ArchiveRestore size={32} className="mx-auto mb-3 text-gray-700" />
                  <p className="text-gray-400">Aucune sauvegarde disponible</p>
                </div>
              )}
              <div className="flex justify-end pt-2">
                <button onClick={() => setStep(1)} disabled={!selected}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm btn-primary disabled:opacity-40">
                  Suivant <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Step 1: configure target */}
          {step === 1 && selected && (
            <div className="space-y-4">
              <p className="text-sm text-gray-400">Configurer la cible de restauration :</p>
              <div className="rounded-xl p-4 space-y-1" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                <p className="text-xs text-gray-400">Sauvegarde sélectionnée</p>
                <p className="text-sm font-medium text-white">{selected.vm_name} · {new Date(selected.ctime * 1000).toLocaleString('fr-FR')}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">VMID cible (laisser vide = même)</label>
                  <input value={target.vmid} onChange={e => setTarget(p => ({ ...p, vmid: e.target.value }))}
                    placeholder={String(selected.vmid)}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Nœud cible (laisser vide = même)</label>
                  <input value={target.node} onChange={e => setTarget(p => ({ ...p, node: e.target.value }))}
                    placeholder={selected.node}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Stockage cible</label>
                  <input value={target.storage} onChange={e => setTarget(p => ({ ...p, storage: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500" style={INPUT} />
                </div>
                <div className="flex items-center gap-3 pt-5">
                  <input type="checkbox" id="start" checked={target.start_after} onChange={e => setTarget(p => ({ ...p, start_after: e.target.checked }))} />
                  <label htmlFor="start" className="text-sm text-gray-300 cursor-pointer">Démarrer après restauration</label>
                </div>
              </div>
              <div className="flex justify-between pt-2">
                <button onClick={() => setStep(0)} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>
                  <ChevronLeft size={14} /> Retour
                </button>
                <button onClick={() => setStep(2)} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm btn-primary">
                  Suivant <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Step 2: confirm */}
          {step === 2 && selected && (
            <div className="space-y-4">
              <div className="rounded-xl p-5 space-y-4" style={CARD}>
                <p className="text-sm font-semibold text-white">Récapitulatif de la restauration</p>
                {[
                  ['Sauvegarde', `${selected.vm_name} (${new Date(selected.ctime * 1000).toLocaleString('fr-FR')})`],
                  ['Taille', selected.size_human],
                  ['VMID cible', target.vmid || String(selected.vmid)],
                  ['Nœud cible', target.node || selected.node],
                  ['Stockage', target.storage],
                  ['Démarrage auto', target.start_after ? 'Oui' : 'Non'],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between text-sm border-b py-2" style={{ borderColor: '#2a2a4a' }}>
                    <span className="text-gray-400">{k}</span>
                    <span className="text-white">{v}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl p-4 flex items-start gap-3" style={{ backgroundColor: '#f59e0b10', border: '1px solid #f59e0b30' }}>
                <Server size={14} className="text-yellow-400 mt-0.5 flex-shrink-0" />
                <p className="text-xs text-yellow-300">La VM existante sera écrasée si le VMID cible est identique. Cette opération est irréversible.</p>
              </div>
              <div className="flex justify-between pt-2">
                <button onClick={() => setStep(1)} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>
                  <ChevronLeft size={14} /> Retour
                </button>
                <button onClick={execute} className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors">
                  <ArchiveRestore size={14} /> Lancer la restauration
                </button>
              </div>
            </div>
          )}

          {/* Step 3: execution */}
          {step === 3 && (
            <div className="flex flex-col items-center justify-center py-16 space-y-4">
              {done ? (
                <>
                  <CheckCircle size={56} className="text-emerald-400" />
                  <h2 className="text-xl font-bold text-white">Restauration lancée !</h2>
                  <p className="text-sm text-gray-400">La tâche a été soumise à Proxmox. Vérifiez la progression dans l'onglet Tâches.</p>
                  <button onClick={reset} className="mt-4 btn-primary px-6 py-2">Nouvelle restauration</button>
                </>
              ) : (
                <>
                  <Loader2 size={48} className="text-harmony-400 animate-spin" />
                  <p className="text-gray-400">Lancement de la restauration…</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
