import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { ChevronRight, ChevronLeft, Check, Server, Box } from 'lucide-react'
import api from '../api/client'
import { errorMessage } from '../api/errors'
import { getProvisionResources } from '../api/provision'
import type { ProvisionResources } from '../api/provision'
import { TaskProgress } from '../components/ui/TaskProgress'
import { useTask } from '../hooks/useTask'
import clsx from 'clsx'

type VmType = 'qemu' | 'lxc'

interface WizardState {
  vmtype: VmType
  template: string
  name: string
  vmid: string
  cores: number
  memory: number
  disk: number
  storage: string
  bridge: string
  vlan: string
  ipConfig: 'dhcp' | 'static'
  ip: string
  node: string
  cluster_id: string
}

const NO_RESOURCES: ProvisionResources = { isos: [], templates: [], storages: [], bridges: [] }

const STEPS = ['Type', 'Template / ISO', 'Ressources', 'Réseau', 'Récapitulatif']

export default function CreateVmWizard() {
  const clusters = useAppStore(s => s.clusters)

  const [step, setStep] = useState(0)
  const { task, run, reset } = useTask()
  const [resources, setResources] = useState(NO_RESOURCES)
  const [resError, setResError] = useState('')
  const [state, setState] = useState<WizardState>({
    vmtype: 'qemu',
    template: '',
    name: '',
    vmid: String(Math.floor(Math.random() * 900) + 100),
    cores: 2,
    memory: 2048,
    disk: 20,
    storage: 'local-lvm',
    bridge: 'vmbr0',
    vlan: '',
    ipConfig: 'dhcp',
    ip: '',
    node: '',
    cluster_id: clusters[0]?.id ?? '',
  })

  const upd = (patch: Partial<WizardState>) => setState(prev => ({ ...prev, ...patch }))

  useEffect(() => {
    if (step !== 1) return
    setResources(NO_RESOURCES)
    setResError('')
    getProvisionResources(state.cluster_id, state.node)
      .then(setResources)
      .catch(e => setResError(errorMessage(e)))
  }, [step, state.cluster_id, state.node])

  const busy = task.phase === 'starting' || task.phase === 'running'

  const canProceed = () => {
    if (step === 0) return !!state.cluster_id && !!state.node
    if (step === 1) return !!state.template
    if (step === 2) return !!state.name && !!state.vmid
    if (step === 3) return !!state.bridge
    return true
  }

  const handleCreate = () => run(state.cluster_id, async () => {
      const payload = {
        node: state.node,
        vmid: parseInt(state.vmid),
        name: state.name,
        hostname: state.name,
        memory: state.memory,
        cores: state.cores,
        disk_size: `${state.disk}G`,
        disk: `${state.disk}G`,
        storage: state.storage,
        iso: state.template,
        ostemplate: state.template,
        bridge: state.bridge,
        net0_bridge: state.bridge,
        password: 'harmony',
      }
      const { data } = await api.post<{ upid: string }>(
        `/clusters/${state.cluster_id}/provision/${state.vmtype === 'qemu' ? 'vm' : 'lxc'}`, payload)
      return data
  })

  return (
    <div className="flex flex-col h-full">
      <Header title="Assistant de création VM" />
      <div className="flex-1 overflow-auto p-6">

        {/* Stepper */}
        <div className="flex items-center justify-center gap-2 mb-8">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-2">
              <div className={clsx(
                'flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold transition-colors',
                i < step ? 'bg-emerald-500 text-white' :
                i === step ? 'bg-harmony-500 text-white' :
                'bg-gray-800 text-gray-500'
              )}>
                {i < step ? <Check size={12} /> : i + 1}
              </div>
              <span className={clsx('text-xs hidden sm:block', i === step ? 'text-harmony-400' : 'text-gray-500')}>{s}</span>
              {i < STEPS.length - 1 && <ChevronRight size={14} className="text-gray-700" />}
            </div>
          ))}
        </div>

        <div className="max-w-2xl mx-auto space-y-6">

          {/* Step 0: Type */}
          {step === 0 && (
            <div className="rounded-xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-base font-semibold text-white">Quel type de machine créer ?</h2>
              <div className="grid grid-cols-2 gap-4">
                {(['qemu', 'lxc'] as const).map(t => (
                  <button key={t} onClick={() => upd({ vmtype: t })}
                    className={clsx(
                      'flex flex-col items-center gap-3 p-6 rounded-xl transition-colors',
                      state.vmtype === t ? 'bg-harmony-500/20 border-harmony-500/50' : 'hover:bg-white/5'
                    )}
                    style={{ border: `2px solid ${state.vmtype === t ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                    {t === 'qemu' ? <Server size={32} className={state.vmtype === t ? 'text-harmony-400' : 'text-gray-500'} /> : <Box size={32} className={state.vmtype === t ? 'text-harmony-400' : 'text-gray-500'} />}
                    <div>
                      <p className={clsx('font-semibold text-sm', state.vmtype === t ? 'text-white' : 'text-gray-300')}>{t === 'qemu' ? 'QEMU VM' : 'LXC Container'}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{t === 'qemu' ? 'Machine virtuelle complète' : 'Conteneur léger Linux'}</p>
                    </div>
                  </button>
                ))}
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Cluster</label>
                <select value={state.cluster_id} onChange={e => upd({ cluster_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                  {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Nœud</label>
                <input type="text" placeholder="Nom du nœud" value={state.node} onChange={e => upd({ node: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
              </div>
            </div>
          )}

          {/* Step 1: Template/ISO */}
          {step === 1 && (
            <div className="rounded-xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-base font-semibold text-white">Template / ISO</h2>
              {resError && <p className="text-sm text-red-300">Impossible de lire les ressources du nœud : {resError}</p>}
              <div className="space-y-2">
                {(state.vmtype === 'lxc' ? resources.templates : resources.isos).map(item => (
                  <button key={item.volid} onClick={() => upd({ template: item.volid })}
                    className={clsx(
                      'w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-left',
                      state.template === item.volid ? 'bg-harmony-500/20' : 'hover:bg-white/5'
                    )}
                    style={{ border: `1px solid ${state.template === item.volid ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                    <div className={clsx('w-2 h-2 rounded-full', state.template === item.volid ? 'bg-harmony-500' : 'bg-gray-700')} />
                    <span className="text-sm text-gray-200">{item.name}</span>
                    {state.template === item.volid && <Check size={14} className="text-harmony-400 ml-auto" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Step 2: Resources */}
          {step === 2 && (
            <div className="rounded-xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-base font-semibold text-white">Ressources</h2>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Nom</label>
                  <input type="text" placeholder="my-vm" value={state.name} onChange={e => upd({ name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">VMID</label>
                  <input type="number" placeholder="100" value={state.vmid} onChange={e => upd({ vmid: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Stockage</label>
                  <input type="text" placeholder="local-lvm" value={state.storage} onChange={e => upd({ storage: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">CPU: {state.cores} vCPU</label>
                <input type="range" min={1} max={64} step={1} value={state.cores}
                  onChange={e => upd({ cores: parseInt(e.target.value) })}
                  className="w-full accent-harmony-500" />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">RAM: {state.memory} MB</label>
                <input type="range" min={512} max={131072} step={512} value={state.memory}
                  onChange={e => upd({ memory: parseInt(e.target.value) })}
                  className="w-full accent-harmony-500" />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Disque: {state.disk} GB</label>
                <input type="range" min={5} max={2000} step={5} value={state.disk}
                  onChange={e => upd({ disk: parseInt(e.target.value) })}
                  className="w-full accent-harmony-500" />
              </div>
            </div>
          )}

          {/* Step 3: Network */}
          {step === 3 && (
            <div className="rounded-xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-base font-semibold text-white">Réseau</h2>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Bridge</label>
                <input placeholder="vmbr0" value={state.bridge} onChange={e => upd({ bridge: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">VLAN ID (optionnel)</label>
                <input placeholder="100" value={state.vlan} onChange={e => upd({ vlan: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-2">IP Config</label>
                <div className="flex gap-2">
                  {(['dhcp', 'static'] as const).map(m => (
                    <button key={m} onClick={() => upd({ ipConfig: m })}
                      className={clsx('px-3 py-1.5 rounded-lg text-xs transition-colors', state.ipConfig === m ? 'bg-harmony-500/20 text-harmony-400' : 'text-gray-400 hover:text-gray-200')}
                      style={{ border: `1px solid ${state.ipConfig === m ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              {state.ipConfig === 'static' && (
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Adresse IP</label>
                  <input placeholder="192.168.1.100/24" value={state.ip}
                    onChange={e => upd({ ip: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
                </div>
              )}
            </div>
          )}

          {/* Step 4: Summary */}
          {step === 4 && task.phase !== 'idle' && <TaskProgress task={task} name="La création" />}
          {step === 4 && task.phase === 'idle' && (
            <div className="rounded-xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-base font-semibold text-white">Récapitulatif</h2>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Type',          value: state.vmtype.toUpperCase() },
                  { label: 'Nom',           value: state.name || '—' },
                  { label: 'VMID',          value: state.vmid },
                  { label: 'Template/ISO',  value: state.template || '—' },
                  { label: 'CPU',           value: `${state.cores} vCPU` },
                  { label: 'RAM',           value: `${state.memory} MB` },
                  { label: 'Disque',        value: `${state.disk} GB (${state.storage})` },
                  { label: 'Réseau',        value: `${state.bridge}${state.vlan ? ` VLAN ${state.vlan}` : ''}` },
                  { label: 'IP',            value: state.ipConfig === 'dhcp' ? 'DHCP' : (state.ip || '—') },
                  { label: 'Nœud',          value: state.node },
                  { label: 'Cluster',       value: clusters.find(c => c.id === state.cluster_id)?.name ?? state.cluster_id },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded-lg px-3 py-2.5" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-[11px] text-gray-500 mb-0.5">{label}</p>
                    <p className="text-sm text-gray-200 font-mono">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Navigation buttons */}
          <div className="flex justify-between">
            <button onClick={() => { reset(); setStep(s => s - 1) }} disabled={step === 0 || busy}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors disabled:opacity-50"
              style={{ border: '1px solid #2a2a4a' }}>
              <ChevronLeft size={14} /> Précédent
            </button>
            {step < STEPS.length - 1 ? (
              <button onClick={() => setStep(s => s + 1)} disabled={!canProceed()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 transition-colors btn-primary">
                Suivant <ChevronRight size={14} />
              </button>
            ) : task.phase === 'idle' && (
              <button onClick={handleCreate}
                className="flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium btn-primary disabled:opacity-50">
                <Check size={14} /> Créer
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
