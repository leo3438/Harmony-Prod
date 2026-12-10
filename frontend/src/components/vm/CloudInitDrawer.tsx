import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Eye, EyeOff, RefreshCw, Save, Cloud } from 'lucide-react'
import type { Vm } from '../../api/types'
import { getCloudInit, updateCloudInit, regenerateCloudInit } from '../../api/cloudinit'
import type { CloudInitConfig } from '../../api/cloudinit'
import { useAppStore } from '../../store/appStore'

interface Props {
  vm: Vm
  onClose: () => void
}

const EMPTY: CloudInitConfig = {
  ciuser: '', cipassword: '', sshkeys: '', ipconfig0: '', ipconfig1: '', nameserver: '', searchdomain: '', cicustom: '',
}

export function CloudInitDrawer({ vm, onClose }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const [config, setConfig]       = useState<CloudInitConfig>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading]     = useState(true)
  const [saving, setSaving]       = useState(false)
  const [showPass, setShowPass]   = useState(false)

  useEffect(() => {
    setLoading(true)
    setError(null)
    getCloudInit(vm.cluster_id, vm.vmid, vm.node)
      .then(setConfig)
      .catch(e => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [vm.cluster_id, vm.vmid, vm.node])

  const set = (key: keyof CloudInitConfig) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setConfig(c => ({ ...c, [key]: e.target.value }))

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateCloudInit(vm.cluster_id, vm.vmid, vm.node, config)
      addToast('Cloud-init sauvegardé', 'success')
    } catch (e) {
      addToast(`Cloud-init non sauvegardé : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleRegenerate = async () => {
    setSaving(true)
    try {
      await regenerateCloudInit(vm.cluster_id, vm.vmid, vm.node)
      addToast('CD Cloud-init régénéré', 'success')
    } catch (e) {
      addToast(`Cloud-init non régénéré : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"
  const labelCls = "block text-xs text-gray-500 mb-1"
  const sectionCls = "space-y-3"

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
         onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-md flex flex-col h-full overflow-hidden"
           style={{ backgroundColor: '#0d0d18', borderLeft: '1px solid #2a2a4a' }}>
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <Cloud size={18} className="text-harmony-400" />
          <div className="flex-1">
            <h2 className="text-sm font-semibold text-white">Cloud-init</h2>
            <p className="text-xs text-gray-500">{vm.name} — {vm.node}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-200 transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {loading ? (
            <div className="animate-pulse space-y-4">
              {[1,2,3,4].map(i => <div key={i} className="h-8 rounded" style={{ backgroundColor: '#1a1a2e' }} />)}
            </div>
          ) : error ? <LoadError message={error} /> : (
            <>
              {/* Identifiants */}
              <div>
                <h3 className="text-xs font-semibold text-harmony-400 uppercase tracking-wider mb-3">Identifiants</h3>
                <div className={sectionCls}>
                  <div>
                    <label className={labelCls}>Utilisateur (ciuser)</label>
                    <input className={inputCls} value={config.ciuser ?? ''} onChange={set('ciuser')}
                           placeholder="ubuntu" />
                  </div>
                  <div>
                    <label className={labelCls}>Mot de passe (cipassword)</label>
                    <div className="relative">
                      <input
                        className={inputCls + ' pr-10'}
                        type={showPass ? 'text' : 'password'}
                        value={config.cipassword ?? ''}
                        onChange={set('cipassword')}
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                      >
                        {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* SSH Keys */}
              <div>
                <h3 className="text-xs font-semibold text-harmony-400 uppercase tracking-wider mb-3">Clés SSH</h3>
                <div>
                  <label className={labelCls}>Clés publiques (une par ligne)</label>
                  <textarea
                    className={inputCls + ' h-24 resize-y font-mono text-xs'}
                    value={config.sshkeys ?? ''}
                    onChange={set('sshkeys')}
                    placeholder="ssh-rsa AAAA... user@host"
                  />
                </div>
              </div>

              {/* Réseau */}
              <div>
                <h3 className="text-xs font-semibold text-harmony-400 uppercase tracking-wider mb-3">Réseau</h3>
                <div className={sectionCls}>
                  <div>
                    <label className={labelCls}>ipconfig0</label>
                    <input className={inputCls} value={config.ipconfig0 ?? ''} onChange={set('ipconfig0')}
                           placeholder="ip=dhcp  ou  ip=192.168.1.10/24,gw=192.168.1.1" />
                  </div>
                  <div>
                    <label className={labelCls}>ipconfig1 (optionnel)</label>
                    <input className={inputCls} value={config.ipconfig1 ?? ''} onChange={set('ipconfig1')}
                           placeholder="ip=dhcp" />
                  </div>
                </div>
              </div>

              {/* DNS */}
              <div>
                <h3 className="text-xs font-semibold text-harmony-400 uppercase tracking-wider mb-3">DNS</h3>
                <div className={sectionCls}>
                  <div>
                    <label className={labelCls}>Serveur(s) DNS (nameserver)</label>
                    <input className={inputCls} value={config.nameserver ?? ''} onChange={set('nameserver')}
                           placeholder="1.1.1.1 8.8.8.8" />
                  </div>
                  <div>
                    <label className={labelCls}>Domaine de recherche (searchdomain)</label>
                    <input className={inputCls} value={config.searchdomain ?? ''} onChange={set('searchdomain')}
                           placeholder="local" />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 flex gap-3" style={{ borderTop: '1px solid #2a2a4a' }}>
          <button
            onClick={handleRegenerate}
            disabled={saving || loading || !!error}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-300 border border-[#2a2a4a] hover:border-harmony-500 hover:text-white transition-colors disabled:opacity-50"
          >
            <RefreshCw size={14} className={saving ? 'animate-spin' : ''} />
            Régénérer CD
          </button>
          <button
            onClick={handleSave}
            disabled={saving || loading || !!error}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50"
          >
            <Save size={14} />
            Sauvegarder
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
