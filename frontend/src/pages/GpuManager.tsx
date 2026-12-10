import { getClusterVms } from '../api/clusters'
import type { Vm } from '../api/types'
import { useClusterChoice, useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Cpu, Plus, Trash2, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listPciDevices, listVmPci, addPciToVm, removePciFromVm } from '../api/gpu'

interface PciDevice { id: string; vendor_name: string; device_name: string; iommugroup?: number; class: string }

interface Assignment { vmid: number; vm_name: string; slot: string; pci_id: string; pcie: boolean; rombar: boolean }

interface AssignModal {
  device: PciDevice
}

export default function GpuManager() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useClusterChoice()
  const { nodes, node, setNode, nodesError } = useNodeOf(clusterId)
  const [devices, setDevices] = useState<PciDevice[]>([])
  const [vms, setVms] = useState<Vm[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [assignModal, setAssignModal] = useState<AssignModal | null>(null)
  const [assignVmid, setAssignVmid] = useState(0)
  const [assignSlot, setAssignSlot] = useState('hostpci0')
  const [assignPcie, setAssignPcie] = useState(true)
  const [assignRombar, setAssignRombar] = useState(true)

  const load = async () => {
    if (!clusterId || !node) return
    setLoading(true)
    try {
      const [pci, all] = await Promise.all([listPciDevices(clusterId, node), getClusterVms(clusterId)])
      const local = all.filter(v => v.type === 'qemu' && v.node === node)
      const used = await Promise.all(local.map(async v =>
        (await listVmPci(clusterId, v.vmid, node)).pci_devices.map((d: { slot: string; config: string }) => {
          const [pci_id, ...flags] = d.config.replace(/^host=/, '').split(',')
          return {
            vmid: v.vmid, vm_name: v.name, slot: d.slot, pci_id,
            pcie: flags.includes('pcie=1'), rombar: !flags.includes('rombar=0'),
          }
        })))
      setDevices(pci.devices)
      setVms(local)
      setAssignVmid(local[0]?.vmid ?? 0)
      setAssignments(used.flat())
      setError(null)
    } catch (e) {
      setDevices([])
      setVms([])
      setAssignments([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [clusterId, node])

  const handleAssign = async () => {
    if (!assignModal || !assignVmid) return
    try {
      await addPciToVm(clusterId, assignVmid, {
        node,
        slot: assignSlot,
        pci_id: assignModal.device.id,
        pcie: assignPcie,
        rombar: assignRombar,
      })
      addToast('Device PCI assigné', 'success')
      setAssignModal(null)
      load()
    } catch (e) {
      addToast(`Device non assigné : ${errorMessage(e)}`, 'error')
    }
  }

  const handleRemove = async (vmid: number, slot: string) => {
    try {
      await removePciFromVm(clusterId, vmid, slot, node)
      addToast('Assignation supprimée', 'success')
      load()
    } catch (e) {
      addToast(`Assignation non supprimée : ${errorMessage(e)}`, 'error')
    }
  }

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">GPU Passthrough</h1>
          <p className="text-sm text-gray-400 mt-1">Gestion des périphériques PCI/GPU</p>
        </div>
        <div className="flex gap-3">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={node} onChange={e => setNode(e.target.value)} className={selectCls}>
            {nodes.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={load} className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <LoadError message={nodesError ?? error} />

      {/* Devices disponibles */}
      <div>
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Devices PCI disponibles</h2>
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">ID PCI</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Vendeur</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Device</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">IOMMU</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Classe</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {devices.map(d => (
                <tr key={d.id} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-gray-200 font-mono text-xs">{d.id}</td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{d.vendor_name}</td>
                  <td className="px-4 py-3 text-gray-200 text-xs">{d.device_name}</td>
                  <td className="px-4 py-3 text-gray-400 text-center">{d.iommugroup ?? '—'}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{d.class}</td>
                  <td className="px-4 py-3">
                    <button onClick={() => setAssignModal({ device: d })}
                      className="flex items-center gap-1.5 text-xs text-harmony-400 hover:text-harmony-300 transition-colors">
                      <Plus size={13} />
                      Assigner
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Assignments actifs */}
      <div>
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Assignments actifs</h2>
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">VM</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Slot</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">PCI ID</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Device</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">PCIe</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">ROM-Bar</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {assignments.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Aucun assignment</td></tr>
              ) : assignments.map(a => (
                <tr key={`${a.vmid}-${a.slot}`} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-gray-200">{a.vmid} — {a.vm_name}</td>
                  <td className="px-4 py-3 text-gray-400 font-mono text-xs">{a.slot}</td>
                  <td className="px-4 py-3 text-gray-400 font-mono text-xs">{a.pci_id}</td>
                  <td className="px-4 py-3 text-gray-200 text-xs">{devices.find(d => d.id.startsWith(a.pci_id))?.device_name ?? '—'}</td>
                  <td className="px-4 py-3 text-center">{a.pcie ? '✓' : '—'}</td>
                  <td className="px-4 py-3 text-center">{a.rombar ? '✓' : '—'}</td>
                  <td className="px-4 py-3">
                    <button onClick={() => handleRemove(a.vmid, a.slot)}
                      className="p-1.5 rounded text-gray-600 hover:text-red-400 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal d'assignation */}
      {assignModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="card w-full max-w-md space-y-4">
            <h2 className="text-base font-semibold text-white">Assigner à une VM</h2>
            <p className="text-sm text-gray-400 font-mono">{assignModal.device.id} — {assignModal.device.device_name}</p>

            <div>
              <label className="block text-xs text-gray-500 mb-1">VM</label>
              <select value={assignVmid} onChange={e => setAssignVmid(parseInt(e.target.value))}
                className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500">
                {vms.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">Slot</label>
              <select value={assignSlot} onChange={e => setAssignSlot(e.target.value)}
                className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500">
                {Array.from({ length: 10 }, (_, i) => `hostpci${i}`).map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div className="flex gap-6">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={assignPcie} onChange={e => setAssignPcie(e.target.checked)} className="accent-harmony-500" />
                <span className="text-sm text-gray-300">PCIe</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={assignRombar} onChange={e => setAssignRombar(e.target.checked)} className="accent-harmony-500" />
                <span className="text-sm text-gray-300">ROM-Bar</span>
              </label>
            </div>

            <div className="flex gap-3 justify-end">
              <button onClick={() => setAssignModal(null)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors">
                Annuler
              </button>
              <button onClick={handleAssign}
                className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors">
                Assigner
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
