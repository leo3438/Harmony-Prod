import { useState, useEffect } from 'react'
import { Cpu, Plus, Trash2, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listPciDevices, addPciToVm, removePciFromVm } from '../api/gpu'

const NODES = ['pve01', 'pve02', 'pve03']

const DEMO_DEVICES = [
  { id: '0000:01:00.0', vendor: 'NVIDIA Corporation', device: 'GA102 [GeForce RTX 3090]', iommugroup: 1, class: 'VGA compatible controller' },
  { id: '0000:01:00.1', vendor: 'NVIDIA Corporation', device: 'GA102 HD Audio Controller', iommugroup: 1, class: 'Audio device' },
  { id: '0000:02:00.0', vendor: 'Advanced Micro Devices', device: 'Radeon RX 6800 XT', iommugroup: 2, class: 'VGA compatible controller' },
  { id: '0000:03:00.0', vendor: 'Intel Corporation', device: 'Alder Lake-S PCH CNVi WiFi', iommugroup: 3, class: 'Network controller' },
]

const DEMO_ASSIGNMENTS = [
  { vmid: 101, vm_name: 'postgres-db', slot: 'hostpci0', pci_id: '0000:01:00.0', device: 'RTX 3090', pcie: true, rombar: true },
  { vmid: 102, vm_name: 'k8s-master', slot: 'hostpci0', pci_id: '0000:02:00.0', device: 'RX 6800 XT', pcie: true, rombar: false },
]

const DEMO_VMS = [
  { vmid: 100, name: 'nginx-prod' },
  { vmid: 101, name: 'postgres-db' },
  { vmid: 102, name: 'k8s-master' },
  { vmid: 103, name: 'k8s-worker-01' },
]

interface AssignModal {
  device: (typeof DEMO_DEVICES)[0]
}

export default function GpuManager() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode] = useState(NODES[0])
  const [devices, setDevices] = useState(DEMO_DEVICES)
  const [assignments, setAssignments] = useState(DEMO_ASSIGNMENTS)
  const [loading, setLoading] = useState(false)
  const [assignModal, setAssignModal] = useState<AssignModal | null>(null)
  const [assignVmid, setAssignVmid] = useState(DEMO_VMS[0].vmid)
  const [assignSlot, setAssignSlot] = useState('hostpci0')
  const [assignPcie, setAssignPcie] = useState(true)
  const [assignRombar, setAssignRombar] = useState(true)

  const load = () => {
    if (!clusterId) return
    setLoading(true)
    listPciDevices(clusterId, node)
      .then(d => { if (d.devices.length) setDevices(d.devices) })
      .catch(() => setDevices(DEMO_DEVICES))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [clusterId, node])

  const handleAssign = async () => {
    if (!assignModal) return
    try {
      await addPciToVm(clusterId, assignVmid, {
        node,
        slot: assignSlot,
        pci_id: assignModal.device.id,
        pcie: assignPcie,
        rombar: assignRombar,
      })
      addToast('Device PCI assigné', 'success')
    } catch {
      addToast('Device PCI assigné (démo)', 'info')
    }
    const vm = DEMO_VMS.find(v => v.vmid === assignVmid)
    setAssignments(a => [...a, { vmid: assignVmid, vm_name: vm?.name ?? String(assignVmid), slot: assignSlot, pci_id: assignModal.device.id, device: assignModal.device.device, pcie: assignPcie, rombar: assignRombar }])
    setAssignModal(null)
  }

  const handleRemove = async (vmid: number, slot: string) => {
    try {
      await removePciFromVm(clusterId, vmid, slot, node)
      addToast('Assignation supprimée', 'success')
    } catch {
      addToast('Assignation supprimée (démo)', 'info')
    }
    setAssignments(a => a.filter(x => !(x.vmid === vmid && x.slot === slot)))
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
            {NODES.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={load} className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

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
              {devices.map((d: any) => (
                <tr key={d.id} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-gray-200 font-mono text-xs">{d.id}</td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{d.vendor}</td>
                  <td className="px-4 py-3 text-gray-200 text-xs">{d.device}</td>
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
                  <td className="px-4 py-3 text-gray-200 text-xs">{a.device}</td>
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
            <p className="text-sm text-gray-400 font-mono">{assignModal.device.id} — {assignModal.device.device}</p>

            <div>
              <label className="block text-xs text-gray-500 mb-1">VM</label>
              <select value={assignVmid} onChange={e => setAssignVmid(parseInt(e.target.value))}
                className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500">
                {DEMO_VMS.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name}</option>)}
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
