import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Settings2, Loader2, Save, Cpu, MemoryStick, HardDrive, Tag, Info, Power } from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { fetchVmConfig, updateVmConfig } from '../../api/vmconfig'
import type { Vm } from '../../api/types'
import clsx from 'clsx'

interface Props {
  vm: Vm
  onClose: () => void
  onSaved?: () => void
}

export function ConfigDrawer({ vm, onClose, onSaved }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const isQemu = vm.type === 'qemu'

  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)

  // Champs éditables
  const [name,   setName]   = useState(vm.name)
  const [cores,  setCores]  = useState(1)
  const [memory, setMemory] = useState(512)
  const [balloon,setBalloon]= useState(0)
  const [swap,   setSwap]   = useState(0)
  const [onboot, setOnboot] = useState(false)
  const [desc,   setDesc]   = useState('')

  useEffect(() => {
    setLoading(true)
    fetchVmConfig(vm.cluster_id, vm.type, vm.vmid, vm.node)
      .then(cfg => {
        setName(  (cfg.name    as string) ?? (cfg.hostname as string) ?? vm.name)
        setCores( Number(cfg.cores   ?? 1))
        setMemory(Number(cfg.memory  ?? 512))
        setBalloon(Number(cfg.balloon ?? 0))
        setSwap(  Number(cfg.swap    ?? 0))
        setOnboot(Boolean(cfg.onboot))
        setDesc(  (cfg.description as string) ?? '')
      })
      .catch(() => {
        setCores(vm.maxcpu ?? 1)
        setMemory(Math.round((vm.maxmem ?? 512e6) / 1024 / 1024))
      })
      .finally(() => setLoading(false))
  }, [vm.vmid])

  const handleSave = async () => {
    setSaving(true)
    try {
      const updates: Record<string, unknown> = {
        node:   vm.node,
        cores,
        memory,
        onboot: onboot ? 1 : 0,
        description: desc || undefined,
      }
      if (isQemu) {
        updates.name    = name
        if (balloon > 0) updates.balloon = balloon
      } else {
        updates.hostname = name
        updates.swap     = swap
      }
      await updateVmConfig(vm.cluster_id, vm.type, vm.vmid, updates as unknown as Parameters<typeof updateVmConfig>[3])
      addToast(`${vm.name} — configuration mise à jour`, 'success')
      onSaved?.()
      onClose()
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue'
      addToast(`Erreur: ${msg}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const inputCls   = 'w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500'
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }
  const label      = (icon: React.ReactNode, text: string) => (
    <label className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
      {icon}{text}
    </label>
  )

  return createPortal(
    <>
      <div className="fixed inset-0 z-40"
           style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
           onClick={onClose} />
      <div className="fixed right-0 top-0 h-full z-50 flex flex-col"
           style={{ width: '420px', backgroundColor: '#0f0f1a', borderLeft: '1px solid #2a2a4a' }}>

        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <div className="flex items-center gap-2">
              <Settings2 size={16} className="text-harmony-400" />
              <h2 className="font-semibold text-white text-sm">Configuration</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {vm.name} · #{vm.vmid}
              <span className="text-gray-600"> · </span>
              <span className={clsx('font-mono', isQemu ? 'text-blue-400' : 'text-harmony-400')}>
                {isQemu ? 'VM' : 'LXC'}
              </span>
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 p-1 rounded">
            <X size={18} />
          </button>
        </div>

        {/* Corps */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 text-gray-500 py-8 justify-center text-sm">
              <Loader2 size={16} className="animate-spin" /> Chargement config…
            </div>
          ) : (
            <>
              {/* Avertissement hot-plug */}
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg text-xs"
                   style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <Info size={12} className="text-yellow-400 flex-shrink-0 mt-0.5" />
                <p className="text-gray-400">
                  Certains changements (CPU, RAM) nécessitent un <span className="text-yellow-400">redémarrage</span> si le hot-plug n'est pas activé.
                </p>
              </div>

              {/* Nom / hostname */}
              <div>
                {label(<Tag size={11} />, isQemu ? 'Nom de la VM' : 'Hostname')}
                <input value={name} onChange={e => setName(e.target.value)}
                       className={inputCls} style={inputStyle} />
              </div>

              {/* CPU */}
              <div>
                {label(<Cpu size={11} />, 'Nombre de vCPU')}
                <input type="number" min={1} max={128} value={cores}
                       onChange={e => setCores(parseInt(e.target.value) || 1)}
                       className={inputCls} style={inputStyle} />
              </div>

              {/* RAM */}
              <div>
                {label(<MemoryStick size={11} />, 'Mémoire (MB)')}
                <input type="number" min={64} step={128} value={memory}
                       onChange={e => setMemory(parseInt(e.target.value) || 512)}
                       className={inputCls} style={inputStyle} />
                <p className="text-xs text-gray-600 mt-0.5">
                  {memory >= 1024 ? `${(memory/1024).toFixed(1)} GB` : `${memory} MB`}
                </p>
              </div>

              {/* Balloon (QEMU) */}
              {isQemu && (
                <div>
                  {label(<MemoryStick size={11} />, 'Balloon min (MB) — 0 = désactivé')}
                  <input type="number" min={0} step={128} value={balloon}
                         onChange={e => setBalloon(parseInt(e.target.value) || 0)}
                         className={inputCls} style={inputStyle} />
                </div>
              )}

              {/* Swap (LXC) */}
              {!isQemu && (
                <div>
                  {label(<HardDrive size={11} />, 'Swap (MB)')}
                  <input type="number" min={0} step={128} value={swap}
                         onChange={e => setSwap(parseInt(e.target.value) || 0)}
                         className={inputCls} style={inputStyle} />
                </div>
              )}

              {/* Onboot */}
              <div>
                <label className="flex items-center gap-2.5 cursor-pointer group">
                  <div
                    onClick={() => setOnboot(o => !o)}
                    className={clsx(
                      'w-9 h-5 rounded-full transition-colors relative flex-shrink-0',
                      onboot ? 'bg-harmony-500' : 'bg-gray-700'
                    )}
                  >
                    <span className={clsx(
                      'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform',
                      onboot ? 'translate-x-4' : 'translate-x-0.5'
                    )} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Power size={12} className={onboot ? 'text-harmony-400' : 'text-gray-500'} />
                    <span className="text-sm text-gray-300">Démarrage automatique</span>
                  </div>
                </label>
              </div>

              {/* Description */}
              <div>
                {label(<Tag size={11} />, 'Description (optionnel)')}
                <textarea
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  rows={3}
                  placeholder="Notes sur cette VM…"
                  className={clsx(inputCls, 'resize-none')}
                  style={inputStyle}
                />
              </div>

              {/* Save */}
              <button
                onClick={handleSave}
                disabled={saving}
                className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
              >
                {saving
                  ? <><Loader2 size={14} className="animate-spin" /> Sauvegarde…</>
                  : <><Save size={14} /> Appliquer les changements</>
                }
              </button>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
