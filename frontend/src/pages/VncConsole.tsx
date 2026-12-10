import { useState } from 'react'
import { MonitorPlay, ExternalLink } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { getVncTicket } from '../api/vnc'

const NODES = ['pve01', 'pve02', 'pve03']

export default function VncConsole() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [vmid, setVmid] = useState('100')
  const [node, setNode] = useState(NODES[0])
  const [vmType, setVmType] = useState<'qemu'|'lxc'>('qemu')
  const [loading, setLoading] = useState(false)
  const [consoleUrl, setConsoleUrl] = useState('')
  const [opened, setOpened] = useState(false)

  const handleOpen = async () => {
    if (!vmid || !clusterId) return
    setLoading(true)
    setOpened(false)
    try {
      const data = await getVncTicket(clusterId, vmType, parseInt(vmid), node)
      const url = data.url ?? `https://${clusters.find(c => c.id === clusterId)?.host ?? 'proxmox'}:8006/?console=kvm&vmid=${vmid}&node=${node}${data.ticket ? `&ticket=${encodeURIComponent(data.ticket)}` : ''}`
      setConsoleUrl(url)
      window.open(url, '_blank')
      setOpened(true)
      addToast('Console VNC ouverte dans un nouvel onglet', 'success')
    } catch {
      const cluster = clusters.find(c => c.id === clusterId)
      const fallbackUrl = `https://${cluster?.host ?? '192.168.1.10'}:8006/?console=kvm&vmid=${vmid}&node=${node}`
      setConsoleUrl(fallbackUrl)
      window.open(fallbackUrl, '_blank')
      setOpened(true)
      addToast('Console VNC ouverte (démo)', 'info')
    } finally {
      setLoading(false)
    }
  }

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
  const inputCls = "w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Console VNC</h1>
          <p className="text-sm text-gray-400 mt-1">Accès console distant aux VMs et conteneurs</p>
        </div>
      </div>

      <div className="max-w-lg">
        <div className="card space-y-4">
          <h2 className="text-sm font-semibold text-white">Connexion console</h2>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls + ' w-full'}>
              {clusters.map(c => <option key={c.id} value={c.id}>{c.name} ({c.host})</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-gray-500 mb-1">VMID</label>
              <input value={vmid} onChange={e => setVmid(e.target.value)} placeholder="100" type="number" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Type</label>
              <select value={vmType} onChange={e => setVmType(e.target.value as 'qemu'|'lxc')} className={inputCls}>
                <option value="qemu">VM (QEMU)</option>
                <option value="lxc">Conteneur (LXC)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Nœud</label>
            <select value={node} onChange={e => setNode(e.target.value)} className={selectCls + ' w-full'}>
              {NODES.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>

          <button onClick={handleOpen} disabled={loading || !vmid}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
            <MonitorPlay size={16} />
            {loading ? 'Connexion…' : 'Ouvrir la console VNC'}
          </button>

          {opened && consoleUrl && (
            <div className="p-3 rounded-lg bg-emerald-900/20 border border-emerald-800/50 space-y-2">
              <p className="text-xs text-emerald-400">Console ouverte dans un nouvel onglet</p>
              <a href={consoleUrl} target="_blank" rel="noreferrer"
                className="flex items-center gap-2 text-xs text-harmony-400 hover:text-harmony-300 transition-colors">
                <ExternalLink size={12} />
                <span className="font-mono truncate">{consoleUrl}</span>
              </a>
            </div>
          )}
        </div>

        <div className="card mt-4 space-y-2">
          <h3 className="text-sm font-semibold text-white">Information</h3>
          <ul className="text-xs text-gray-400 space-y-1 list-disc list-inside">
            <li>La console s'ouvre via l'interface web Proxmox VE native</li>
            <li>Un ticket d'authentification est demandé via l'API</li>
            <li>Si le backend n'est pas disponible, l'URL directe est utilisée</li>
            <li>L'accès nécessite que le nœud Proxmox soit accessible depuis votre navigateur</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
