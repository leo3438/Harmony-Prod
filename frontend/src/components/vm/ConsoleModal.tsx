import { createPortal } from 'react-dom'
import { ExternalLink, Monitor, X } from '../ui/icon'
import type { Vm } from '../../api/types'
import { VncScreen, consoleUrl } from './VncScreen'

export function ConsoleModal({ vm, onClose }: { vm: Vm; onClose: () => void }) {
  const target = { clusterId: vm.cluster_id, vmType: vm.type, vmid: vm.vmid, node: vm.node }
  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose}
        style={{ backgroundColor: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(3px)' }} />
      <div className="fixed z-50 flex flex-col inset-x-4 top-8 bottom-8 mx-auto rounded-2xl overflow-hidden"
        style={{ maxWidth: '1200px', backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
        <div className="flex items-center gap-3 px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
          <Monitor size={16} className="text-harmony-400" />
          <h2 className="font-semibold text-white text-sm truncate flex-1">
            {vm.name} <span className="text-gray-500 font-normal">#{vm.vmid} · {vm.node}</span>
          </h2>
          {/* Proxmox allows several consoles, but the one left behind is useless */}
          <a href={consoleUrl(target)} target="_blank" rel="noopener noreferrer" onClick={onClose}
            title="Ouvrir dans un nouvel onglet" className="p-1.5 rounded-lg text-gray-500 hover:text-white">
            <ExternalLink size={14} />
          </a>
          <button onClick={onClose} title="Fermer" className="p-1.5 rounded-lg text-gray-500 hover:text-white">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 min-h-0"><VncScreen {...target} /></div>
      </div>
    </>,
    document.body
  )
}
