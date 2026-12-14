import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Box, Check, ChevronLeft, ChevronRight, Server } from '../components/ui/icon'
import clsx from 'clsx'
import { Header } from '../components/layout/Header'
import { TaskProgress } from '../components/ui/TaskProgress'
import { getClusterNodes } from '../api/clusters'
import { errorMessage } from '../api/errors'
import { createMachine, getProvisionResources } from '../api/provision'
import type { CreateParams, ProvisionResources } from '../api/provision'
import { useTask } from '../hooks/useTask'
import { useAppStore } from '../store/appStore'

const FIELD = 'field block w-full mt-1'
const PASSWORD_MIN = 5

const STEPS = ['Type', 'Image', 'Ressources', 'Réseau', 'Récapitulatif']
const STEP_TITLES = ['Quel type de machine, et où ?', 'Image de départ', 'Nom et ressources', 'Réseau', 'Vérifier et créer']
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
        value={form[key]} placeholder={placeholder} className={FIELD}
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

  const recap = [
    `${TYPES[form.type].label}${node ? `, sur ${node}` : ''}`,
    form.image.split('/').pop() ?? '',
    form.name ? `${form.name}, ${form.cores} proc., ${form.memory} Mo` : '',
    form.bridge + (form.vlan ? `, VLAN ${form.vlan}` : ''),
    '',
  ]

  return (
    <div className="flex flex-col h-full">
      <Header title="Créer une machine" />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto">
        <div className="flex flex-col md:flex-row" style={{ gap: 32 }}>
          <ol className="hidden md:flex flex-col flex-shrink-0" style={{ width: 220, gap: 4 }} aria-label="Étapes">
            {STEPS.map((s, i) => {
              const done = i < step || started
              const back = done && !started
              return (
                <li key={s}>
                  <button type="button" disabled={!back} onClick={() => setStep(i)} aria-current={i === step && !started ? 'step' : undefined}
                    className="wstep" data-state={i === step && !started ? 'now' : done ? 'done' : 'next'}>
                    <span className="wdot">{done ? <Check key="ok" size={14} /> : i + 1}</span>
                    <span className="flex flex-col min-w-0" style={{ textAlign: 'left' }}>
                      <span>{s}</span>
                      {done && recap[i] && <span className="truncate" style={{ fontSize: 13, color: 'var(--mut)', fontWeight: 400 }}>{recap[i]}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>

          <div className="flex-1 min-w-0 flex flex-col" style={{ gap: 20, maxWidth: 880 }}>
          <div className="flex flex-col" style={{ gap: 8 }}>
            <div className="flex md:hidden" style={{ gap: 4 }} aria-hidden="true">
              {STEPS.map((s, i) => (
                <span key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= step ? 'var(--acc)' : 'var(--track)', transition: 'background .3s' }} />
              ))}
            </div>
            <p style={{ color: 'var(--mut)', fontSize: 13 }}>Étape {step + 1} sur {STEPS.length}</p>
            <h2 style={{ fontSize: 20, fontWeight: 600 }}>{STEP_TITLES[step]}</h2>
          </div>

          {started ? (
            <div className="flex flex-col" style={{ gap: 12 }}>
              <TaskProgress task={task} name="La création" />
              <div className="flex gap-3">
                {task.phase === 'failed' && <button onClick={reset} className="btn bp">Modifier</button>}
                {task.phase === 'done' && (
                  <>
                    <button onClick={another} className="btn">En créer une autre</button>
                    <button onClick={() => navigate('/vms')} className="btn bp">Voir les VM</button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {loadError && (
                <div role="alert" className="text-sm flex justify-between gap-3" style={{ color: 'var(--err)' }}>
                  {loadError}
                  {node && <button onClick={() => setAttempt(a => a + 1)} className="text-harmony-400 flex-shrink-0">Réessayer</button>}
                </div>
              )}
              {resources && resources.errors.length > 0 && (
                <p className="text-sm" style={{ color: 'var(--warn)' }}>Certaines ressources n'ont pas pu être lues : {resources.errors.join(' ; ')}</p>
              )}

              <div className="space-y-4">
                {step === 0 && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      {(Object.keys(TYPES) as CreateParams['type'][]).map(t => {
                        const { label, hint, icon: Icon } = TYPES[t]
                        const on = form.type === t
                        return (
                          <button key={t} onClick={() => upd({ type: t, image: '', storage: '' })}
                            className="wtile" aria-pressed={on}>
                            <Icon size={24} />
                            <span style={{ fontWeight: 600 }}>{label}</span>
                            <span style={{ fontSize: 13, color: 'var(--mut)' }}>{hint}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <label className="text-xs text-gray-400">Cluster
                        <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={FIELD}>
                          {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-gray-400">Nœud
                        <select value={node} onChange={e => setNode(e.target.value)} className={FIELD}>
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
                        className="wtile wrow" aria-pressed={form.image === i.volid}>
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
                      <select value={storage} onChange={e => upd({ storage: e.target.value })} className={FIELD}>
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
                      <select value={form.bridge} onChange={e => upd({ bridge: e.target.value })} className={FIELD}>
                        {resources?.bridges.map(b => <option key={b.iface} value={b.iface}>{b.iface}{!b.active && ' (inactif)'}</option>)}
                      </select>
                    </label>
                    {input('VLAN (optionnel)', 'vlan')}
                    {isLxc ? (
                      <>
                        <label className="text-xs text-gray-400">Adresse
                          <select value={form.dhcp ? 'dhcp' : 'static'} onChange={e => upd({ dhcp: e.target.value === 'dhcp' })} className={FIELD}>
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
                  <dl className="facts" style={{ maxWidth: 520 }}>
                    {summary.map(([label, value]) => (
                      <div key={label}><dt>{label}</dt><dd className="break-words">{value}</dd></div>
                    ))}
                  </dl>
                )}
              </div>

              <div className="flex justify-between" style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}>
                <button onClick={() => setStep(s => s - 1)} disabled={step === 0}
                  className="btn">
                  <ChevronLeft size={14} /> Précédent
                </button>
                {step < STEPS.length - 1 ? (
                  <button onClick={() => setStep(s => s + 1)} disabled={!complete} className="btn bp">
                    Suivant <ChevronRight size={14} />
                  </button>
                ) : (
                  <button onClick={create} className="btn bp"><Check size={14} /> Créer</button>
                )}
              </div>
            </>
          )}
          </div>
        </div>
      </div>
    </div>
  )
}
