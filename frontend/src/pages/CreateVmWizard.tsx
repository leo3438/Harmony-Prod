import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Box, Check, ChevronLeft, ChevronRight, Server } from 'lucide-react'
import clsx from 'clsx'
import { Header } from '../components/layout/Header'
import { TaskProgress } from '../components/ui/TaskProgress'
import { getClusterNodes } from '../api/clusters'
import { errorMessage } from '../api/errors'
import { createMachine, getProvisionResources } from '../api/provision'
import type { CreateParams, ProvisionResources } from '../api/provision'
import { useTask } from '../hooks/useTask'
import { useAppStore } from '../store/appStore'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }
const FIELD = 'block w-full mt-1 px-3 py-2 rounded-lg text-sm text-gray-200 outline-none'
const PASSWORD_MIN = 5

const STEPS = ['Type', 'Image', 'Ressources', 'Réseau', 'Récapitulatif']
const TYPES = {
  qemu: { label: 'Machine virtuelle', hint: 'Système complet, installé depuis une ISO', icon: Server },
  lxc:  { label: 'Conteneur LXC', hint: 'Linux léger, prêt depuis un modèle', icon: Box },
}

const EMPTY = {
  type: 'qemu' as CreateParams['type'], image: '', name: '', vmid: '', cores: '2', memory: '2048', disk: '20',
  storage: '', password: '', bridge: '', vlan: '', dhcp: true, ip: '', gateway: '', start: true,
}

const inRange = (text: string, low: number, high = Infinity) =>
  /^\d+$/.test(text) && Number(text) >= low && Number(text) <= high

export default function CreateVmWizard() {
  const { clusters, selectedCluster } = useAppStore()
  const navigate = useNavigate()
  // Coming from an image of the Templates page
  const from: Partial<{ clusterId: string; node: string; type: CreateParams['type']; image: string }> =
    useLocation().state ?? {}
  const { task, run, reset } = useTask()

  const [step, setStep] = useState(0)
  const [clusterId, setClusterId] = useState(from.clusterId ?? selectedCluster ?? clusters[0]?.id ?? '')
  const [nodes, setNodes] = useState<string[]>([])
  const [node, setNode] = useState('')
  const [resources, setResources] = useState<ProvisionResources | null>(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ ...EMPTY, type: from.type ?? EMPTY.type })
  const [attempt, setAttempt] = useState(0)

  const upd = (patch: Partial<typeof EMPTY>) => setForm(prev => ({ ...prev, ...patch }))

  useEffect(() => {
    let current = true
    setNodes([])
    setNode('')
    setLoadError('')
    if (!clusterId) return
    getClusterNodes(clusterId)
      .then(list => {
        if (!current) return
        const online = list.filter(n => n.status === 'online').map(n => n.node)
        setNodes(online)
        setNode(from.node && online.includes(from.node) ? from.node : online[0] ?? '')
      })
      .catch(e => { if (current) setLoadError(`Impossible de lire les nœuds : ${errorMessage(e)}`) })
    return () => { current = false }
  }, [clusterId])

  // Everything below depends on the node: forget choices made for another one
  useEffect(() => {
    let current = true
    setResources(null)
    upd({ image: '', storage: '', bridge: '', vmid: '' })
    if (!node) return
    setLoadError('')
    getProvisionResources(clusterId, node)
      .then(r => {
        if (!current) return
        setResources(r)
        const known = [...r.isos, ...r.templates].some(i => i.volid === from.image)
        setForm(prev => known && prev.type === from.type ? { ...prev, image: from.image! } : prev)
        upd({ vmid: String(r.next_vmid), bridge: (r.bridges.find(b => b.active) ?? r.bridges[0])?.iface ?? '' })
      })
      .catch(e => { if (current) setLoadError(`Impossible de lire les ressources du nœud : ${errorMessage(e)}`) })
    return () => { current = false }
  }, [clusterId, node, attempt])

  const isLxc = form.type === 'lxc'
  const images = (isLxc ? resources?.templates : resources?.isos) ?? []
  const storages = (resources?.storages ?? []).filter(s => s.content.split(',').includes(isLxc ? 'rootdir' : 'images'))
  const storage = form.storage || storages[0]?.storage || ''
  const started = task.phase !== 'idle'

  const complete = [
    !!node,
    !!form.image,
    /^[a-z0-9]([a-z0-9.-]{0,61}[a-z0-9])?$/i.test(form.name) && inRange(form.vmid, 100) && inRange(form.cores, 1)
      && inRange(form.memory, 16) && inRange(form.disk, 1) && !!storage && (!isLxc || form.password.length >= PASSWORD_MIN),
    !!form.bridge && (!form.vlan || inRange(form.vlan, 1, 4094)) && (!isLxc || form.dhcp || !!form.ip),
    true,
  ][step]

  const create = () => run(clusterId, () => createMachine(clusterId, {
    type: form.type, node, vmid: Number(form.vmid), name: form.name, image: form.image,
    memory: Number(form.memory), cores: Number(form.cores), disk: Number(form.disk), storage,
    bridge: form.bridge, vlan: form.vlan ? Number(form.vlan) : undefined, start: form.start,
    ...(isLxc && {
      password: form.password, ip: form.dhcp ? 'dhcp' : form.ip,
      gateway: form.dhcp ? undefined : form.gateway || undefined,
    }),
  }))

  const another = () => {
    reset()
    setForm(EMPTY)
    setStep(0)
    setAttempt(a => a + 1)
  }

  const input = (label: string, key: 'name' | 'vmid' | 'cores' | 'memory' | 'disk' | 'password' | 'vlan' | 'ip' | 'gateway', placeholder = '') => (
    <label className="text-xs text-gray-400">{label}
      <input
        type={key === 'password' ? 'password' : 'text'} autoComplete={key === 'password' ? 'new-password' : 'off'}
        value={form[key]} placeholder={placeholder} className={FIELD} style={INPUT}
        onChange={e => upd({ [key]: key === 'password' ? e.target.value : e.target.value.trim() })}
      />
    </label>
  )

  const summary = [
    ['Type', TYPES[form.type].label],
    ['Cluster', clusters.find(c => c.id === clusterId)?.name ?? clusterId],
    ['Nœud', node],
    ['Image', form.image],
    ['Nom', form.name],
    ['VMID', form.vmid],
    ['Processeurs', form.cores],
    ['Mémoire', `${form.memory} Mo`],
    ['Disque', `${form.disk} Go sur ${storage}`],
    ['Réseau', form.bridge + (form.vlan ? `, VLAN ${form.vlan}` : '')],
    ...(isLxc ? [['Adresse IP', form.dhcp ? 'DHCP' : form.ip]] : []),
  ]

  return (
    <div className="flex flex-col h-full">
      <Header title="Créer une VM ou un conteneur" />
      <div className="flex-1 overflow-auto p-6">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-center gap-2">
            {STEPS.map((s, i) => (
              <div key={s} className="flex items-center gap-2">
                <div className={clsx('flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold',
                  i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-harmony-500 text-white' : 'bg-gray-800 text-gray-500')}>
                  {i < step ? <Check size={12} /> : i + 1}
                </div>
                <span className={clsx('text-xs hidden sm:block', i === step ? 'text-harmony-400' : 'text-gray-500')}>{s}</span>
              </div>
            ))}
          </div>

          {started ? (
            <div className="rounded-xl p-4" style={CARD}>
              <TaskProgress task={task} name="La création" />
              <div className="flex justify-center gap-3">
                {task.phase === 'failed' && <button onClick={reset} className="btn-primary">Modifier</button>}
                {task.phase === 'done' && (
                  <>
                    <button onClick={another} className="px-4 py-2 rounded-lg text-sm text-gray-300" style={INPUT}>En créer une autre</button>
                    <button onClick={() => navigate('/vms')} className="btn-primary">Voir les VM</button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {loadError && (
                <div className="rounded-xl p-4 text-sm text-red-300 flex justify-between gap-3" style={CARD}>
                  {loadError}
                  {node && <button onClick={() => setAttempt(a => a + 1)} className="text-harmony-400 flex-shrink-0">Réessayer</button>}
                </div>
              )}
              {resources && resources.errors.length > 0 && (
                <p className="rounded-xl p-4 text-xs text-yellow-300" style={CARD}>Certaines ressources n'ont pas pu être lues : {resources.errors.join(' ; ')}</p>
              )}

              <div className="rounded-xl p-6 space-y-4" style={CARD}>
                {step === 0 && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      {(Object.keys(TYPES) as CreateParams['type'][]).map(t => {
                        const { label, hint, icon: Icon } = TYPES[t]
                        const on = form.type === t
                        return (
                          <button key={t} onClick={() => upd({ type: t, image: '', storage: '' })}
                            className={clsx('flex flex-col items-center gap-2 p-6 rounded-xl', on ? 'bg-harmony-500/20' : 'hover:bg-white/5')}
                            style={{ border: `2px solid ${on ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                            <Icon size={32} className={on ? 'text-harmony-400' : 'text-gray-500'} />
                            <span className="text-sm font-semibold text-white">{label}</span>
                            <span className="text-xs text-gray-500">{hint}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <label className="text-xs text-gray-400">Cluster
                        <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={FIELD} style={INPUT}>
                          {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-gray-400">Nœud
                        <select value={node} onChange={e => setNode(e.target.value)} className={FIELD} style={INPUT}>
                          {nodes.map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </label>
                    </div>
                    {!clusters.length && <p className="text-sm text-gray-500">Ajoutez d'abord un cluster.</p>}
                  </>
                )}

                {step === 1 && (
                  <>
                    {!resources && !loadError && <p className="text-sm text-gray-500">Lecture des images…</p>}
                    {resources && images.length === 0 && (
                      <p className="text-sm text-gray-500">
                        {isLxc ? 'Aucun modèle de conteneur' : 'Aucune ISO'} sur ce nœud. Ajoutez-en dans un stockage Proxmox.
                      </p>
                    )}
                    {images.map(i => (
                      <button key={i.volid} onClick={() => upd({ image: i.volid })}
                        className={clsx('w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left', form.image === i.volid ? 'bg-harmony-500/20' : 'hover:bg-white/5')}
                        style={{ border: `1px solid ${form.image === i.volid ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                        <span className="flex-1 text-sm text-gray-200">{i.name}</span>
                        <span className="text-xs text-gray-500">{i.storage} · {(i.size / 1e6).toFixed(0)} Mo</span>
                      </button>
                    ))}
                  </>
                )}

                {step === 2 && (
                  <div className="grid grid-cols-2 gap-4">
                    {input('Nom', 'name', 'ma-machine')}
                    {input('VMID', 'vmid')}
                    {input('Processeurs', 'cores')}
                    {input('Mémoire (Mo)', 'memory')}
                    {input('Disque (Go)', 'disk')}
                    <label className="text-xs text-gray-400">Stockage
                      <select value={storage} onChange={e => upd({ storage: e.target.value })} className={FIELD} style={INPUT}>
                        {storages.map(s => <option key={s.storage} value={s.storage}>{s.storage}</option>)}
                      </select>
                    </label>
                    {isLxc && input(`Mot de passe root (${PASSWORD_MIN} caractères minimum)`, 'password')}
                    {storages.length === 0 && <p className="col-span-2 text-sm text-red-300">Aucun stockage de ce nœud ne peut accueillir ce type de machine.</p>}
                  </div>
                )}

                {step === 3 && (
                  <div className="grid grid-cols-2 gap-4">
                    <label className="text-xs text-gray-400">Pont réseau
                      <select value={form.bridge} onChange={e => upd({ bridge: e.target.value })} className={FIELD} style={INPUT}>
                        {resources?.bridges.map(b => <option key={b.iface} value={b.iface}>{b.iface}{!b.active && ' (inactif)'}</option>)}
                      </select>
                    </label>
                    {input('VLAN (optionnel)', 'vlan')}
                    {isLxc ? (
                      <>
                        <label className="text-xs text-gray-400">Adresse
                          <select value={form.dhcp ? 'dhcp' : 'static'} onChange={e => upd({ dhcp: e.target.value === 'dhcp' })} className={FIELD} style={INPUT}>
                            <option value="dhcp">Automatique (DHCP)</option>
                            <option value="static">Fixe</option>
                          </select>
                        </label>
                        {!form.dhcp && input('Adresse IP et masque', 'ip', '10.0.0.5/24')}
                        {!form.dhcp && input('Passerelle', 'gateway', '10.0.0.1')}
                      </>
                    ) : (
                      <p className="col-span-2 text-xs text-gray-500">L'adresse IP se règle pendant l'installation du système.</p>
                    )}
                    <label className="col-span-2 flex items-center gap-2 text-sm text-gray-300">
                      <input type="checkbox" checked={form.start} onChange={e => upd({ start: e.target.checked })} /> Démarrer une fois créée
                    </label>
                  </div>
                )}

                {step === 4 && (
                  <div className="grid grid-cols-2 gap-3">
                    {summary.map(([label, value]) => (
                      <div key={label} className="rounded-lg px-3 py-2 min-w-0" style={INPUT}>
                        <p className="text-[11px] text-gray-500">{label}</p>
                        <p className="text-sm text-gray-200 break-words">{value}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-between">
                <button onClick={() => setStep(s => s - 1)} disabled={step === 0}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 disabled:opacity-50" style={INPUT}>
                  <ChevronLeft size={14} /> Précédent
                </button>
                {step < STEPS.length - 1 ? (
                  <button onClick={() => setStep(s => s + 1)} disabled={!complete} className="btn-primary flex items-center gap-2 disabled:opacity-50">
                    Suivant <ChevronRight size={14} />
                  </button>
                ) : (
                  <button onClick={create} className="btn-primary flex items-center gap-2"><Check size={14} /> Créer</button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
