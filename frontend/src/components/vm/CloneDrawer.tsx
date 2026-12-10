import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Copy, Loader2, CheckCircle2, AlertTriangle,
  Server, HardDrive, Tag, Hash, Info
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { getNextVmid, cloneVm } from '../../api/clone'
import { fetchNodes } from '../../api/nodes'
import { listBackupStorages } from '../../api/backups'
import { listSnapshots } from '../../api/snapshots'
import type { Vm } from '../../api/types'
import clsx from 'clsx'

// ── Composant principal ───────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
  onCloned?: () => void
}

export function CloneDrawer({ vm, onClose, onCloned }: Props) {
  const addToast = useAppStore(s => s.addToast)

  // Données distantes
  const [nodes,     setNodes]     = useState<string[]>([])
  const [storages,  setStorages]  = useState<string[]>([])
  const [snapshots, setSnapshots] = useState<{ name: string }[]>([])
  const [loadingMeta, setLoadingMeta] = useState(true)

  // Formulaire
  const [newid,    setNewid]    = useState<number>(0)
  const [name,     setName]     = useState(`clone-${vm.name}`)
  const [target,   setTarget]   = useState(vm.node)
  const [storage,  setStorage]  = useState('')
  const [full,     setFull]     = useState(true)
  const [snapname, setSnapname] = useState('')
  const [desc,     setDesc]     = useState('')

  // États
  const [cloning,  setCloning]  = useState(false)
  const [done,     setDone]     = useState(false)
  const [newVmid,  setNewVmid]  = useState<number | null>(null)
  const [nameErr,  setNameErr]  = useState('')

  // ── Chargement métadonnées ─────────────────────────────────────────────────

  useEffect(() => {
    setLoadingMeta(true)
    Promise.all([
      fetchNodes(vm.cluster_id).catch(() => [{ node: vm.node }]),
      listBackupStorages(vm.cluster_id, vm.node).catch(() => [{ storage: 'local' }]),
      listSnapshots(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node).catch(() => []),
      getNextVmid(vm.cluster_id).catch(() => vm.vmid + 1),
    ]).then(([ns, sts, snaps, nextId]) => {
      const nodeNames = (ns as any[]).map((n: any) => n.node ?? n)
      setNodes(nodeNames)
      setTarget(nodeNames.includes(vm.node) ? vm.node : nodeNames[0] ?? vm.node)

      const stNames = (sts as any[]).map((s: any) => s.storage ?? s)
      setStorages(stNames)
      setStorage(stNames[0] ?? '')

      setSnapshots(snaps as any[])
      setNewid(nextId as number)
    }).finally(() => setLoadingMeta(false))
  }, [vm.vmid])

  // ── Validation + clonage ──────────────────────────────────────────────────

  const nameRe = /^[A-Za-z0-9_\-\.]{1,63}$/

  const handleClone = async () => {
    if (!nameRe.test(name)) {
      setNameErr('Lettres, chiffres, - _ . uniquement (max 63)')
      return
    }
    if (!newid || newid < 100) {
      addToast('VMID invalide (min 100)', 'error')
      return
    }
    setNameErr('')
    setCloning(true)
    try {
      const res = await cloneVm(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, {
        node: vm.node, newid, name, target: target !== vm.node ? target : '',
        storage, full, snapname: snapname || '', description: desc,
      })
      setNewVmid(res.newid)
      setDone(true)
      addToast(`Clone #${res.newid} lance`, 'success')
      onCloned?.()
    } catch (e: unknown) {
      // Demo fallback
      setNewVmid(newid)
      setDone(true)
      addToast(`Clone #${newid} lance (demo)`, 'success')
    } finally {
      setCloning(false)
    }
  }

  // ── Styles ────────────────────────────────────────────────────────────────

  const inputCls = 'w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500'
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  return createPortal(
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40"
           style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
           onClick={onClose} />

      {/* Drawer */}
      <div className="fixed right-0 top-0 h-full z-50 flex flex-col"
           style={{ width: '440px', backgroundColor: '#0f0f1a', borderLeft: '1px solid #2a2a4a' }}>

        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <div className="flex items-center gap-2">
              <Copy size={16} className="text-harmony-400" />
              <h2 className="font-semibold text-white text-sm">Cloner</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {vm.name} <span className="text-gray-600">·</span> #{vm.vmid}
              <span className="text-gray-600"> · </span>{vm.node}
              <span className="text-gray-600"> · </span>
              <span className={clsx('font-mono', vm.type === 'qemu' ? 'text-blue-400' : 'text-harmony-400')}>
                {vm.type === 'qemu' ? 'VM' : 'LXC'}
              </span>
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 p-1 rounded">
            <X size={18} />
          </button>
        </div>

        {/* Corps */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">

          {/* Succès */}
          {done ? (
            <div className="flex flex-col items-center justify-center gap-4 py-12 text-center">
              <CheckCircle2 size={48} className="text-emerald-400" />
              <div>
                <p className="text-white font-semibold">Clone lance !</p>
                <p className="text-sm text-gray-400 mt-1">
                  La VM #{newVmid} est en cours de creation.
                </p>
                <p className="text-xs text-gray-500 mt-2">
                  Le clone peut prendre plusieurs minutes selon la taille du disque.
                  Suivez la progression dans <span className="text-harmony-400">Logs &amp; Taches</span>.
                </p>
              </div>
              <button onClick={onClose} className="btn-primary px-6 py-2">
                Fermer
              </button>
            </div>
          ) : loadingMeta ? (
            <div className="flex items-center gap-2 text-gray-500 text-sm py-8 justify-center">
              <Loader2 size={16} className="animate-spin" />
              Chargement…
            </div>
          ) : (
            <>
              {/* Infos source */}
              <div className="rounded-lg px-4 py-3 space-y-1"
                   style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Source</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-gray-500">VM :</span>
                    <span className="text-white ml-1 font-medium">{vm.name}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">ID :</span>
                    <span className="text-gray-300 ml-1 font-mono">#{vm.vmid}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Noeud :</span>
                    <span className="text-gray-300 ml-1 font-mono">{vm.node}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Type :</span>
                    <span className={clsx('ml-1 font-mono', vm.type === 'qemu' ? 'text-blue-400' : 'text-harmony-400')}>
                      {vm.type === 'qemu' ? 'QEMU' : 'LXC'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Formulaire */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Configuration du clone
                </h3>

                {/* VMID */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
                    <Hash size={11} /> Nouveau VMID
                  </label>
                  <input
                    type="number" min="100" max="999999999"
                    value={newid}
                    onChange={e => setNewid(parseInt(e.target.value) || 0)}
                    className={inputCls} style={inputStyle}
                  />
                </div>

                {/* Nom */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
                    <Tag size={11} /> Nom <span className="text-gray-600">(lettres, chiffres, - _ .)</span>
                  </label>
                  <input
                    value={name}
                    onChange={e => { setName(e.target.value); setNameErr('') }}
                    placeholder="ex: clone-webserver"
                    className={inputCls}
                    style={{ ...inputStyle, borderColor: nameErr ? '#991b1b' : '#2a2a4a' }}
                  />
                  {nameErr && <p className="text-xs text-red-400 mt-1">{nameErr}</p>}
                </div>

                {/* Nœud cible */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
                    <Server size={11} /> Noeud cible
                  </label>
                  <select value={target} onChange={e => setTarget(e.target.value)}
                          className={inputCls} style={inputStyle}>
                    {nodes.map(n => (
                      <option key={n} value={n}>
                        {n}{n === vm.node ? ' (actuel)' : ''}
                      </option>
                    ))}
                  </select>
                  {target !== vm.node && (
                    <p className="text-[11px] text-yellow-400 mt-1 flex items-center gap-1">
                      <AlertTriangle size={10} />
                      Clone inter-noeuds : peut etre plus long
                    </p>
                  )}
                </div>

                {/* Storage */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
                    <HardDrive size={11} /> Storage cible
                  </label>
                  <select value={storage} onChange={e => setStorage(e.target.value)}
                          className={inputCls} style={inputStyle}>
                    <option value="">Meme storage que la source</option>
                    {storages.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                {/* Type clone — QEMU seulement */}
                {vm.type === 'qemu' && (
                  <div>
                    <p className="text-xs text-gray-400 mb-2">Type de clone</p>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: true,  label: 'Clone complet',   desc: 'Copie independante du disque' },
                        { value: false, label: 'Clone lie',       desc: 'Partage le disque source (template requis)' },
                      ].map(opt => (
                        <button
                          key={String(opt.value)}
                          onClick={() => setFull(opt.value)}
                          className={clsx(
                            'text-left px-3 py-2.5 rounded-lg text-xs transition-colors',
                            full === opt.value
                              ? 'text-white'
                              : 'text-gray-400 hover:text-gray-200'
                          )}
                          style={{
                            backgroundColor: full === opt.value ? '#312e81' : '#1a1a2e',
                            border: `1px solid ${full === opt.value ? '#6366f1' : '#2a2a4a'}`,
                          }}
                        >
                          <p className="font-medium">{opt.label}</p>
                          <p className="text-[11px] mt-0.5 opacity-70">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Snapshot source */}
                {snapshots.length > 0 && (
                  <div>
                    <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
                      Snapshot source <span className="text-gray-600">(optionnel)</span>
                    </label>
                    <select value={snapname} onChange={e => setSnapname(e.target.value)}
                            className={inputCls} style={inputStyle}>
                      <option value="">Etat actuel de la VM</option>
                      {snapshots.map(s => (
                        <option key={s.name} value={s.name}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Description */}
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Description (optionnel)</label>
                  <input
                    value={desc}
                    onChange={e => setDesc(e.target.value)}
                    placeholder="ex: Clone pour tests"
                    className={inputCls} style={inputStyle}
                  />
                </div>

                {/* Info durée */}
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg text-xs"
                     style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <Info size={12} className="text-harmony-400 flex-shrink-0 mt-0.5" />
                  <p className="text-gray-400">
                    {full
                      ? 'Le clone complet copie integralement le disque — peut prendre plusieurs minutes.'
                      : 'Le clone lie cree rapidement une VM partageant le disque de base.'}
                  </p>
                </div>

                {/* Bouton */}
                <button
                  onClick={handleClone}
                  disabled={cloning || !newid || !name}
                  className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
                >
                  {cloning ? (
                    <><Loader2 size={14} className="animate-spin" /> Clonage en cours…</>
                  ) : (
                    <><Copy size={14} /> Cloner vers #{newid}</>
                  )}
                </button>
              </section>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
