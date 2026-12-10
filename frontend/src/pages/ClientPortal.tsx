import { isAxiosError } from 'axios'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Server, Cpu, MemoryStick, HardDrive, LogOut, RefreshCw, Clock } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { logout } from '../api/auth'
import { ChangePassword } from '../components/auth/ChangePassword'
import { getPortalMe, getPortalVms, type PortalVm, type PortalMe } from '../api/portal'

function formatBytes(bytes: number) {
  if (bytes < 1e9) return `${(bytes / 1e6).toFixed(0)} MB`
  return `${(bytes / 1e9).toFixed(1)} GB`
}

function formatUptime(s: number) {
  if (!s) return '—'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  if (d > 0) return `${d}j ${h}h`
  return `${h}h`
}

function StatusBadge({ status }: { status: string }) {
  const running = status === 'running'
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${
      running ? 'bg-green-500/15 text-green-400' : 'bg-gray-500/15 text-gray-400'
    }`}>
      <span className={`w-1.5 h-1.5 rounded-full ${running ? 'bg-green-400' : 'bg-gray-500'}`} />
      {running ? 'En ligne' : 'Arrêtée'}
    </span>
  )
}

export default function ClientPortal() {
  const navigate = useNavigate()
  const { user, clearAuth } = useAuthStore()

  const [portalData, setPortalData] = useState<PortalMe | null>(null)
  const [vms, setVms] = useState<PortalVm[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (silent = false) => {
    if (!silent) setLoading(true)
    else setRefreshing(true)
    try {
      const [me, vmList] = await Promise.all([getPortalMe(), getPortalVms()])
      setPortalData(me)
      setVms(vmList)
      setError(null)
    } catch (e) {
      if (isAxiosError(e) && [401, 403].includes(e.response?.status ?? 0)) {
        // session expirée
        clearAuth()
        navigate('/login')
        return
      }
      setVms([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleLogout = async () => {
    try { await logout() } catch { /* ignore */ }
    clearAuth()
    navigate('/login')
  }

  const client = portalData?.client
  const runningCount = vms.filter(v => v.status === 'running').length

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      {/* Header */}
      <header className="border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {client && (
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-sm"
              style={{ backgroundColor: client.color }}
            >
              {client.name[0].toUpperCase()}
            </div>
          )}
          <div>
            <span className="font-semibold text-white">{client?.name ?? 'Portail client'}</span>
            {client?.company && <span className="text-gray-400 text-sm ml-2">— {client.company}</span>}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-400">{user?.username}</span>
          <button
            onClick={() => load(true)}
            className={`p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors ${refreshing ? 'animate-spin' : ''}`}
          >
            <RefreshCw size={16} />
          </button>
          <button
            onClick={() => setShowPassword(s => !s)}
            className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white text-sm transition-colors"
          >
            Mot de passe
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-800 hover:bg-red-900/50 text-gray-400 hover:text-red-400 text-sm transition-colors"
          >
            <LogOut size={16} />
            Déconnexion
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        {showPassword && <div className="max-w-xl mb-8"><ChangePassword /></div>}
        {loading ? (
          <div className="flex items-center justify-center py-24 text-gray-500">
            <RefreshCw size={24} className="animate-spin mr-3" />
            Chargement…
          </div>
        ) : error ? <LoadError message={error} /> : (
          <>
            {/* Résumé */}
            <div className="grid grid-cols-3 gap-4 mb-8">
              <div className="bg-gray-800 rounded-xl p-4 border border-gray-700">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Total VMs</p>
                <p className="text-3xl font-bold text-white">{vms.length}</p>
              </div>
              <div className="bg-gray-800 rounded-xl p-4 border border-gray-700">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">En ligne</p>
                <p className="text-3xl font-bold text-green-400">{runningCount}</p>
              </div>
              <div className="bg-gray-800 rounded-xl p-4 border border-gray-700">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Arrêtées</p>
                <p className="text-3xl font-bold text-gray-400">{vms.filter(v => v.status === 'stopped').length}</p>
              </div>
            </div>

            {/* Liste VMs */}
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-2">
              <Server size={14} />
              Mes ressources
            </h2>

            {vms.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <Server size={40} className="mx-auto mb-3 opacity-30" />
                <p>Aucune ressource assignée</p>
              </div>
            ) : (
              <div className="space-y-3">
                {vms.map(vm => (
                  <div key={`${vm.cluster_id}-${vm.vmid}`} className="bg-gray-800 rounded-xl border border-gray-700 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <StatusBadge status={vm.status} />
                        <span className="font-semibold text-white">{vm.name}</span>
                        <span className="text-xs text-gray-500 bg-gray-700 px-2 py-0.5 rounded">
                          {vm.type.toUpperCase()} #{vm.vmid}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-gray-500">
                        <Clock size={12} />
                        {formatUptime(vm.uptime)}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                      {/* CPU */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-gray-400 flex items-center gap-1"><Cpu size={11} /> CPU</span>
                          <span className="text-gray-300">{Math.round(vm.cpu * 100)}%</span>
                        </div>
                        <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 rounded-full transition-all"
                            style={{ width: `${Math.min(vm.cpu * 100, 100)}%` }}
                          />
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">{vm.maxcpu} vCPU</p>
                      </div>

                      {/* RAM */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-gray-400 flex items-center gap-1"><MemoryStick size={11} /> RAM</span>
                          <span className="text-gray-300">
                            {vm.maxmem > 0 ? Math.round((vm.mem / vm.maxmem) * 100) : 0}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 rounded-full transition-all"
                            style={{ width: `${vm.maxmem > 0 ? Math.min((vm.mem / vm.maxmem) * 100, 100) : 0}%` }}
                          />
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">{formatBytes(vm.maxmem)}</p>
                      </div>

                      {/* Disque */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-gray-400 flex items-center gap-1"><HardDrive size={11} /> Disque</span>
                          <span className="text-gray-300">
                            {vm.maxdisk > 0 ? Math.round((vm.disk / vm.maxdisk) * 100) : 0}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all"
                            style={{ width: `${vm.maxdisk > 0 ? Math.min((vm.disk / vm.maxdisk) * 100, 100) : 0}%` }}
                          />
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">{formatBytes(vm.maxdisk)}</p>
                      </div>
                    </div>

                    <p className="text-xs text-gray-600 mt-2">Nœud : {vm.node}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
