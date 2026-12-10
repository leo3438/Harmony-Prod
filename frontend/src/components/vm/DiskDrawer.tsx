import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { HardDrive, X, Loader2, Expand } from 'lucide-react'
import { listDisks, resizeDisk } from '../../api/disks'
import type { VmDisk } from '../../api/disks'
import type { Vm } from '../../api/types'
import { useAppStore } from '../../store/appStore'

// ── Demo data ─────────────────────────────────────────────────────────────────

const DEMO_DISKS: VmDisk[] = [
  { key: 'scsi0', storage: 'local-lvm', size_gb: 32, format: 'raw',    raw: 'local-lvm:vm-100-disk-0,size=32G' },
  { key: 'scsi1', storage: 'local-lvm', size_gb: 100, format: 'raw',   raw: 'local-lvm:vm-100-disk-1,size=100G' },
]

const DEMO_DISKS_LXC: VmDisk[] = [
  { key: 'rootfs', storage: 'local-lvm', size_gb: 8, format: undefined, raw: 'local-lvm:vm-200-disk-0,size=8G' },
]

// ── Component ─────────────────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
}

export function DiskDrawer({ vm, onClose }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const [disks,    setDisks]    = useState<VmDisk[]>([])
  const [loading,  setLoading]  = useState(true)
  const [resizing, setResizing] = useState<string | null>(null)
  const [newSize,  setNewSize]  = useState<Record<string, string>>({})

  useEffect(() => {
    setLoading(true)
    listDisks(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node)
      .then(d => setDisks(d))
      .catch(() => setDisks(vm.type === 'lxc' ? DEMO_DISKS_LXC : DEMO_DISKS))
      .finally(() => setLoading(false))
  }, [vm])

  const handleResize = async (disk: VmDisk) => {
    const sizeStr = newSize[disk.key]
    const sizeGb  = parseFloat(sizeStr)
    if (!sizeStr || isNaN(sizeGb) || sizeGb <= disk.size_gb) {
      addToast('La nouvelle taille doit être supérieure à la taille actuelle', 'error')
      return
    }
    setResizing(disk.key)
    try {
      await resizeDisk(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node, disk.key, sizeGb)
      addToast(`${disk.key} redimensionné à ${sizeGb} Go`, 'success')
      setDisks(prev => prev.map(d => d.key === disk.key ? { ...d, size_gb: sizeGb } : d))
      setNewSize(prev => ({ ...prev, [disk.key]: '' }))
    } catch (e: unknown) {
      addToast(`Échec : ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setResizing(null)
    }
  }

  const inputCls = "text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500 w-28"
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  const content = (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      {/* Panel */}
      <div
        className="w-96 flex flex-col h-full overflow-hidden"
        style={{ backgroundColor: '#0d0d18', borderLeft: '1px solid #2a2a4a' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div className="flex items-center gap-2">
            <HardDrive size={16} className="text-harmony-400" />
            <span className="font-semibold text-white text-sm">Disques</span>
            <span className="text-gray-500 text-xs">— {vm.name} #{vm.vmid}</span>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={22} className="animate-spin text-harmony-400" />
            </div>
          ) : disks.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-8">Aucun disque trouvé</p>
          ) : (
            disks.map(disk => (
              <div key={disk.key}
                   className="rounded-lg p-4 space-y-3"
                   style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                {/* Infos */}
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-mono font-semibold text-white">{disk.key}</div>
                    <div className="text-xs text-gray-400 mt-0.5">{disk.storage}
                      {disk.format && <span className="ml-1 text-gray-600">· {disk.format}</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-white">{disk.size_gb} Go</div>
                    <div className="text-xs text-gray-500">actuel</div>
                  </div>
                </div>

                {/* Raw config (hint) */}
                <code className="block text-[10px] text-gray-600 break-all font-mono">{disk.raw}</code>

                {/* Resize */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min={disk.size_gb + 1}
                      step={1}
                      value={newSize[disk.key] ?? ''}
                      onChange={e => setNewSize(prev => ({ ...prev, [disk.key]: e.target.value }))}
                      placeholder={`> ${disk.size_gb} Go`}
                      className={inputCls + ' w-full'}
                      style={inputStyle}
                    />
                  </div>
                  <button
                    onClick={() => handleResize(disk)}
                    disabled={resizing === disk.key || !newSize[disk.key]}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors"
                    style={{ backgroundColor: '#6d28d9', color: 'white' }}
                    title="Agrandir le disque"
                  >
                    {resizing === disk.key
                      ? <Loader2 size={12} className="animate-spin" />
                      : <Expand size={12} />
                    }
                    Agrandir
                  </button>
                </div>
                <p className="text-[10px] text-gray-600">
                  ⚠ L'agrandissement est irréversible. La taille ne peut qu'augmenter.
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
