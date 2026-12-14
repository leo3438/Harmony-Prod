import { useNodeOf } from '../../hooks/useNodeChoice'
import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect } from 'react'
import { Wifi, Plus, Trash2, Loader2, Copy, Download, CheckCircle, Power, PowerOff } from '../../components/ui/icon'
import { useAppStore } from '../../store/appStore'
import {
  getWgStatus, setupWireguard, listPeers, addPeer, deletePeer, toggleWg,
} from '../../api/network/wireguard'
import type { WgServer, WgPeer, WgPeerConfig } from '../../api/network/wireguard'
import { listCredentials } from '../../api/access/credentials'
import type { Credential } from '../../api/access/credentials'
import { copyText } from '../../utils/clipboard'
import { Swap } from '../../components/ui/Swap'


export default function WireGuard() {
  const addToast = useAppStore(s => s.addToast)
  const clusters = useAppStore(s => s.clusters)

  const [selectedCluster, setSelectedCluster] = useState('')
  const [selectedNode, setSelectedNode] = useState('')
  const { nodes: availableNodes, nodesError } = useNodeOf(selectedCluster)

  const [status, setStatus] = useState<{ installed: boolean; server?: WgServer; active_peers: number | null } | null>(null)
  const [peers, setPeers] = useState<WgPeer[]>([])
  const [loading, setLoading] = useState(false)

  const [error, setError] = useState<string | null>(null)

  // Setup form
  const [setupForm, setSetupForm] = useState({ ssh_host: '', ssh_user: 'root', ssh_password: '', port: 51820, subnet: '10.8.0.0/24', dns: '1.1.1.1' })
  const [settingUp, setSettingUp] = useState(false)
  const [editing, setEditing] = useState(false)

  // Add peer form
  const [showAddPeer, setShowAddPeer] = useState(false)
  const [peerForm, setPeerForm] = useState({ name: '', allowed_ips: '10.8.0.2/32', public_key: '' })
  const [addingPeer, setAddingPeer] = useState(false)
  const [newPeerConfig, setNewPeerConfig] = useState<WgPeerConfig | null>(null)

  // SSH credentials from vault
  const [sshCreds, setSshCreds] = useState<Credential[]>([])
  const [selectedCred, setSelectedCred] = useState('')

  const [toggling, setToggling] = useState(false)

  const loadStatus = async () => {
    if (!selectedCluster || !selectedNode) return
    setLoading(true)
    try {
      const s = await getWgStatus(selectedCluster, selectedNode)
      setStatus(s)
      if (s.installed && s.server) {
        setPeers(await listPeers(selectedCluster, selectedNode))
      }
      setError(null)
    } catch (e) {
      setStatus(null)
      setPeers([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const loadSshCreds = async () => {
    try {
      const c = await listCredentials()
      setSshCreds(c.filter(x => x.type === 'ssh_password' || x.type === 'ssh_key'))
    } catch (e) {
      addToast(`Coffre illisible : ${errorMessage(e)}`, 'error')
    }
  }

  useEffect(() => {
    loadSshCreds()
  }, [])

  useEffect(() => {
    if (selectedCluster && selectedNode) loadStatus()
  }, [selectedCluster, selectedNode])

  // Auto-fill SSH from credential
  useEffect(() => {
    if (!selectedCred) return
    const c = sshCreds.find(x => x.id === selectedCred)
    if (c) setSetupForm(p => ({ ...p, ssh_host: c.host, ssh_user: c.username }))
  }, [selectedCred])

  const handleSetup = async () => {
    setSettingUp(true)
    try {
      await setupWireguard(selectedCluster, selectedNode, setupForm)
      addToast(editing ? 'Configuration WireGuard changée' : 'WireGuard installé', 'success')
      setEditing(false)
      loadStatus()
    } catch (e) {
      addToast(`WireGuard non configuré : ${errorMessage(e)}`, 'error')
    } finally {
      setSettingUp(false)
    }
  }

  const startEditing = (server: WgServer) => {
    setSetupForm({ ssh_host: server.ssh_host, ssh_user: server.ssh_user, ssh_password: '',
                   port: server.port, subnet: server.subnet, dns: server.dns ?? '1.1.1.1' })
    setEditing(true)
  }

  // The form belongs to one node
  useEffect(() => { setEditing(false) }, [selectedCluster, selectedNode])

  const handleAddPeer = async () => {
    setAddingPeer(true)
    try {
      const config = await addPeer(selectedCluster, selectedNode, peerForm)
      setNewPeerConfig(config)
      addToast('Peer ajouté', 'success')
      loadStatus()
    } catch (e) {
      addToast(`Peer non ajouté : ${errorMessage(e)}`, 'error')
    } finally {
      setAddingPeer(false)
    }
  }

  const handleDeletePeer = async (peerId: string) => {
    if (!confirm('Supprimer ce peer ?')) return
    try {
      await deletePeer(selectedCluster, selectedNode, peerId)
      setPeers(prev => prev.filter(p => p.id !== peerId))
      addToast('Peer supprimé', 'success')
    } catch (e) {
      addToast(`Peer non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const handleToggle = async (action: 'start' | 'stop') => {
    setToggling(true)
    try {
      await toggleWg(selectedCluster, selectedNode, action)
      addToast(`WireGuard ${action === 'start' ? 'démarré' : 'arrêté'}`, 'success')
      loadStatus()
    } catch (e) {
      addToast(`WireGuard : échec : ${errorMessage(e)}`, 'error')
    } finally {
      setToggling(false)
    }
  }

  const inputCls = 'field w-full'

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full bg-[var(--bg)]">
      <div className="flex-shrink-0 px-6 py-5 flex items-center gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <Wifi size={20} className="text-blue-400" />
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>WireGuard VPN</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Cluster</label>
              <select className={inputCls} value={selectedCluster} onChange={e => { setSelectedCluster(e.target.value); setSelectedNode('') }}>
                <option value="">-- Sélectionner --</option>
                {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Nœud</label>
              <select className={inputCls} value={selectedNode} onChange={e => setSelectedNode(e.target.value)}>
                <option value="">-- Sélectionner --</option>
                {availableNodes.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
        </div>

        <LoadError message={nodesError ?? error} />

        {selectedNode && loading && (
          <div className="flex items-center justify-center py-12 gap-2 text-gray-500">
            <Loader2 size={18} className="animate-spin" /> Chargement…
          </div>
        )}

        {selectedNode && !loading && status && (
          <>
            <div className="rounded-xl p-5" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-semibold text-white">Statut WireGuard</h2>
                  {status.installed ? (
                    <span className="text-xs px-2 py-0.5 rounded-full text-emerald-300 bg-emerald-900/30">Installé</span>
                  ) : (
                    <span className="text-xs px-2 py-0.5 rounded-full text-gray-400 bg-gray-800/60">Non installé</span>
                  )}
                  {status.server?.status === 'active' && (
                    <span className="text-xs px-2 py-0.5 rounded-full text-blue-300 bg-blue-900/30">{status.active_peers === null ? 'Serveur injoignable' : `Actif · ${status.active_peers} peers`}</span>
                  )}
                </div>
                {status.installed && status.server && (
                  <div className="flex gap-2">
                    {!editing && (
                      <button onClick={() => startEditing(status.server!)} className="text-xs px-3 py-1.5 rounded-lg text-gray-300 hover:bg-[var(--hov)]" style={{ border: '1px solid var(--line)' }}>
                        Modifier la configuration
                      </button>
                    )}
                    <button onClick={() => handleToggle('start')} disabled={toggling} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg text-emerald-400 hover:bg-emerald-900/20 transition-colors disabled:opacity-50" style={{ border: '1px solid color-mix(in srgb, var(--ok) 20%, transparent)' }}>
                      <Swap>{toggling ? <Loader2 size={12} className="animate-spin" /> : <Power size={12} />}</Swap> Start
                    </button>
                    <button onClick={() => handleToggle('stop')} disabled={toggling} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg text-red-400 hover:bg-red-900/20 transition-colors disabled:opacity-50" style={{ border: '1px solid color-mix(in srgb, var(--err) 20%, transparent)' }}>
                      <PowerOff size={12} /> Stop
                    </button>
                  </div>
                )}
              </div>
              {status.server && (
                <div className="mt-4 grid grid-cols-3 gap-3">
                  {[
                    { label: 'Clé publique', value: status.server.public_key.slice(0, 20) + '…' },
                    { label: 'Port', value: String(status.server.port) },
                    { label: 'Subnet', value: status.server.subnet },
                  ].map(({ label, value }) => (
                    <div key={label} className="rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
                      <p className="text-[10px] text-gray-500 mb-0.5">{label}</p>
                      <p className="text-xs text-gray-200 font-mono">{value}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Setup wizard if not installed */}
            {(!status.installed || editing) && (
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                <h2 className="text-sm font-semibold text-white">{editing ? 'Modifier la configuration' : 'Installer & Configurer WireGuard'}</h2>
                {editing && (
                  <p className="text-xs text-gray-400">
                    Le serveur garde sa clé : les clients déjà configurés continuent de marcher. Le VPN est coupé quelques secondes.
                  </p>
                )}
                {sshCreds.length > 0 && (
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Utiliser un credential SSH sauvegardé</label>
                    <select className={inputCls} value={selectedCred} onChange={e => setSelectedCred(e.target.value)}>
                      <option value="">-- Saisir manuellement --</option>
                      {sshCreds.map(c => <option key={c.id} value={c.id}>{c.name} ({c.host})</option>)}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="text-xs text-gray-400 block mb-1">SSH Hôte</label><input className={inputCls} value={setupForm.ssh_host} onChange={e => setSetupForm(p => ({ ...p, ssh_host: e.target.value }))} placeholder="192.168.1.10" /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">SSH Utilisateur</label><input className={inputCls} value={setupForm.ssh_user} onChange={e => setSetupForm(p => ({ ...p, ssh_user: e.target.value }))} /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">SSH Mot de passe</label><input type="password" className={inputCls} value={setupForm.ssh_password} onChange={e => setSetupForm(p => ({ ...p, ssh_password: e.target.value }))} placeholder={editing ? 'Vide : garder l\'actuel' : ''} /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">Port WireGuard</label><input type="number" className={inputCls} value={setupForm.port} onChange={e => setSetupForm(p => ({ ...p, port: +e.target.value }))} /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">Subnet</label><input className={inputCls} value={setupForm.subnet} onChange={e => setSetupForm(p => ({ ...p, subnet: e.target.value }))} /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">DNS</label><input className={inputCls} value={setupForm.dns} onChange={e => setSetupForm(p => ({ ...p, dns: e.target.value }))} /></div>
                </div>
                <div className="flex gap-2">
                  <button onClick={handleSetup} disabled={settingUp || !setupForm.ssh_host} className="btn bp">
                    <Swap>{settingUp ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}</Swap>
                    {editing ? 'Appliquer' : 'Installer & Configurer'}
                  </button>
                  {editing && (
                    <button onClick={() => setEditing(false)} className="text-sm text-gray-400 hover:text-gray-200 px-4 py-2">Annuler</button>
                  )}
                </div>
              </div>
            )}

            {status.installed && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Peers VPN</h2>
                  <button onClick={() => { setShowAddPeer(true); setNewPeerConfig(null) }} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg text-harmony-400 hover:bg-harmony-900/20 transition-colors" style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
                    <Plus size={12} /> Ajouter un peer
                  </button>
                </div>

                {peers.length === 0 ? (
                  <p className="text-sm text-gray-600 text-center py-8">Aucun peer configuré</p>
                ) : (
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                          {['Nom', 'IP assignée', 'Clé publique', 'Créé le', ''].map(h => (
                            <th key={h} className="text-left px-4 py-2 text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {peers.map(p => (
                          <tr key={p.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
                            <td className="px-4 py-2 text-gray-200">{p.name}</td>
                            <td className="px-4 py-2 text-gray-300 font-mono">{p.allowed_ips}</td>
                            <td className="px-4 py-2 text-gray-500 font-mono">{p.public_key.slice(0, 16)}…</td>
                            <td className="px-4 py-2 text-gray-400">{p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : ''}</td>
                            <td className="px-4 py-2">
                              <button aria-label="Supprimer" onClick={() => handleDeletePeer(p.id)} className="text-red-500 hover:text-red-400 transition-colors"><Trash2 size={13} /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {showAddPeer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl rounded-2xl p-6 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
            {newPeerConfig ? (
              <>
                <div className="flex items-center gap-2">
                  <CheckCircle size={16} className="text-emerald-400" />
                  <h2 className="text-base font-semibold text-white">Configuration du nouveau client</h2>
                </div>
                <pre className="text-xs text-gray-300 font-mono p-4 rounded-lg overflow-auto max-h-60" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
                  {newPeerConfig.config}
                </pre>
                {newPeerConfig.qr_code && (
                  <div className="flex justify-center">
                    <img src={newPeerConfig.qr_code} alt="QR Code WireGuard" className="w-48 h-48" />
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => copyText(newPeerConfig.config, 'Configuration copiée')} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg text-gray-300 hover:text-white transition-colors" style={{ border: '1px solid var(--line)' }}>
                    <Copy size={12} /> Copier
                  </button>
                  <button onClick={() => {
                    const blob = new Blob([newPeerConfig.config], { type: 'text/plain' })
                    const a = document.createElement('a')
                    a.href = URL.createObjectURL(blob)
                    a.download = `${peerForm.name || 'peer'}.conf`
                    a.click()
                  }} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg text-gray-300 hover:text-white transition-colors" style={{ border: '1px solid var(--line)' }}>
                    <Download size={12} /> Télécharger
                  </button>
                  <button onClick={() => setShowAddPeer(false)} className="btn bp ml-auto">Fermer</button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-base font-semibold text-white">Ajouter un peer VPN</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="text-xs text-gray-400 block mb-1">Nom</label><input className={inputCls} value={peerForm.name} onChange={e => setPeerForm(p => ({ ...p, name: e.target.value }))} placeholder="Mon laptop" /></div>
                  <div><label className="text-xs text-gray-400 block mb-1">IP assignée</label><input className={inputCls} value={peerForm.allowed_ips} onChange={e => setPeerForm(p => ({ ...p, allowed_ips: e.target.value }))} placeholder="10.8.0.2/32" /></div>
                  <div className="col-span-full"><label className="text-xs text-gray-400 block mb-1">Clé publique (optionnel, auto-générée si vide)</label><input className={inputCls + ' font-mono text-xs'} value={peerForm.public_key} onChange={e => setPeerForm(p => ({ ...p, public_key: e.target.value }))} placeholder="Laisser vide pour générer automatiquement" /></div>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setShowAddPeer(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid var(--line)' }}>Annuler</button>
                  <button onClick={handleAddPeer} disabled={addingPeer || !peerForm.name} className="btn bp">
                    <Swap>{addingPeer ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}</Swap>
                    Ajouter
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
