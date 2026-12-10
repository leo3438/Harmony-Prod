import { useState, useEffect } from 'react'
import { Layers, Plus, Trash2, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { getSdnZones, getSdnVnets, createVnet, deleteVnet } from '../api/sdn'

const DEMO_ZONES = [
  { zone: 'localzone', type: 'simple', nodes: 'pve01,pve02,pve03', dhcp: 'v4', dns: '' },
  { zone: 'vxlan-prod', type: 'vxlan', nodes: 'pve01,pve02', dhcp: '', dns: '192.168.1.1' },
  { zone: 'evpn-dc1', type: 'evpn', nodes: 'pve01,pve02,pve03', dhcp: 'v4,v6', dns: '10.0.0.1' },
]

const DEMO_VNETS = [
  { vnet: 'vnet100', zone: 'localzone', tag: 100, alias: 'Production' },
  { vnet: 'vnet200', zone: 'vxlan-prod', tag: 200, alias: 'DMZ' },
  { vnet: 'vnet300', zone: 'evpn-dc1', tag: 300, alias: 'Management' },
  { vnet: 'vnet400', zone: 'localzone', tag: null, alias: 'Dev' },
]

interface VnetForm { vnet: string; zone: string; tag: string }

export default function SdnManager() {
  const { clusters } = useAppStore()
  const addToast = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [tab, setTab] = useState<'zones'|'vnets'>('zones')
  const [zones, setZones] = useState(DEMO_ZONES)
  const [vnets, setVnets] = useState(DEMO_VNETS)
  const [loading, setLoading] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState<VnetForm>({ vnet: '', zone: '', tag: '' })

  const load = () => {
    if (!clusterId) return
    setLoading(true)
    Promise.all([
      getSdnZones(clusterId).then(d => { if (d.zones.length) setZones(d.zones) }),
      getSdnVnets(clusterId).then(d => { if (d.vnets.length) setVnets(d.vnets) }),
    ])
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [clusterId])

  const handleCreate = async () => {
    if (!form.vnet || !form.zone) return
    try {
      await createVnet(clusterId, { vnet: form.vnet, zone: form.zone, tag: form.tag ? parseInt(form.tag) : undefined })
      addToast('VNet créé', 'success')
    } catch {
      addToast('VNet créé (démo)', 'info')
    }
    setVnets(v => [...v, { vnet: form.vnet, zone: form.zone, tag: form.tag ? parseInt(form.tag) : null, alias: '' }])
    setForm({ vnet: '', zone: '', tag: '' })
    setShowCreate(false)
  }

  const handleDelete = async (vnetId: string) => {
    try {
      await deleteVnet(clusterId, vnetId)
      addToast('VNet supprimé', 'success')
    } catch {
      addToast('VNet supprimé (démo)', 'info')
    }
    setVnets(v => v.filter((x: any) => x.vnet !== vnetId))
  }

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
  const inputCls = "w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">SDN Manager</h1>
          <p className="text-sm text-gray-400 mt-1">Gestion des zones et VNets SDN Proxmox</p>
        </div>
        <div className="flex gap-3">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={load} className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ backgroundColor: '#0d0d18' }}>
        {(['zones', 'vnets'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === t ? 'bg-harmony-500 text-white' : 'text-gray-400 hover:text-gray-200'}`}>
            {t === 'zones' ? 'Zones' : 'VNets'}
          </button>
        ))}
      </div>

      {tab === 'zones' && (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Zone</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Type</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">Nœuds</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">DHCP</th>
                <th className="text-left px-4 py-3 text-gray-400 font-medium">DNS</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((z: any) => (
                <tr key={z.zone} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  <td className="px-4 py-3 text-gray-200 font-mono">{z.zone}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-900/40 text-indigo-400">{z.type}</span>
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{z.nodes || '—'}</td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{z.dhcp || '—'}</td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{z.dns || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'vnets' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowCreate(v => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors">
              <Plus size={14} />
              Nouveau VNet
            </button>
          </div>

          {showCreate && (
            <div className="card space-y-4">
              <h2 className="text-sm font-semibold text-white">Créer un VNet</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Nom VNet</label>
                  <input value={form.vnet} onChange={e => setForm(f => ({ ...f, vnet: e.target.value }))}
                    placeholder="vnet100" className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Zone</label>
                  <select value={form.zone} onChange={e => setForm(f => ({ ...f, zone: e.target.value }))} className={inputCls}>
                    <option value="">Sélectionner…</option>
                    {zones.map((z: any) => <option key={z.zone} value={z.zone}>{z.zone}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">VLAN Tag (optionnel)</label>
                  <input value={form.tag} onChange={e => setForm(f => ({ ...f, tag: e.target.value }))}
                    placeholder="100" type="number" className={inputCls} />
                </div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors">Annuler</button>
                <button onClick={handleCreate} disabled={!form.vnet || !form.zone}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
                  Créer
                </button>
              </div>
            </div>
          )}

          <div className="card overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                  <th className="text-left px-4 py-3 text-gray-400 font-medium">VNet</th>
                  <th className="text-left px-4 py-3 text-gray-400 font-medium">Zone</th>
                  <th className="text-left px-4 py-3 text-gray-400 font-medium">VLAN Tag</th>
                  <th className="text-left px-4 py-3 text-gray-400 font-medium">Alias</th>
                  <th className="text-left px-4 py-3 text-gray-400 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {vnets.map((v: any) => (
                  <tr key={v.vnet} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                    <td className="px-4 py-3 text-gray-200 font-mono">{v.vnet}</td>
                    <td className="px-4 py-3 text-gray-400">{v.zone}</td>
                    <td className="px-4 py-3 text-gray-400">{v.tag ?? '—'}</td>
                    <td className="px-4 py-3 text-gray-500 text-xs">{v.alias || '—'}</td>
                    <td className="px-4 py-3">
                      <button onClick={() => handleDelete(v.vnet)}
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
      )}
    </div>
  )
}
