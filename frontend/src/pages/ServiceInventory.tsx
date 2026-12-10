import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Header } from '../components/layout/Header'
import { Search, Database, Server } from 'lucide-react'
import { getInventory } from '../api/discovery'
import type { DiscoveryResult } from '../api/discovery'
import clsx from 'clsx'

function parseOsName(osInfo: string): string {
  const m = osInfo.match(/PRETTY_NAME="([^"]+)"/) || osInfo.match(/NAME="([^"]+)"/)
  return m ? m[1] : osInfo.split('\n')[0].substring(0, 40)
}

export default function ServiceInventory() {
  const navigate = useNavigate()
  const [inventory, setInventory] = useState<DiscoveryResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const loadInventory = async () => {
    setLoading(true)
    try {
      setInventory(await getInventory())
      setError(null)
    } catch (e) {
      setInventory([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadInventory() }, [])

  const filtered = inventory.filter(d => {
    if (!filter.trim()) return true
    const q = filter.toLowerCase()
    const portMatch = d.ports.some(p => String(p.port) === q || (p.process || '').toLowerCase().includes(q))
    const svcMatch  = d.services.some(s => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
    const hostMatch = d.ssh_host.includes(q) || String(d.vmid).includes(q)
    return portMatch || svcMatch || hostMatch
  })

  return (
    <div className="flex flex-col h-full">
      <Header title="Inventaire des services" onRefresh={loadInventory} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />

        {/* Filtre */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={filter}
              onChange={e => setFilter(e.target.value)}
              placeholder="Filtrer par service, port ou IP..."
              className="w-full pl-9 pr-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
              style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
            />
          </div>
          <p className="text-xs text-gray-500">{filtered.length} VM(s)</p>
        </div>

        {/* Tableau */}
        {error ? null : filtered.length === 0 ? (
          <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <Database size={32} className="text-gray-700 mx-auto mb-3" />
            <p className="text-sm text-gray-400">Aucune découverte disponible.</p>
            <p className="text-xs text-gray-500 mt-1">
              Lancez un scan depuis l'onglet "Services" d'une VM pour populer cet inventaire.
            </p>
          </div>
        ) : (
          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                  {['VM', 'Cluster', 'IP', 'OS', 'Services actifs', 'Ports ouverts', 'Dernier scan'].map(h => (
                    <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(d => (
                  <tr
                    key={d.id}
                    className="hover:bg-white/5 transition-colors cursor-pointer"
                    style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}
                    onClick={() => navigate(`/vms/${d.cluster_id}/qemu/${d.vmid}?tab=services`)}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <Server size={12} className="text-harmony-400 flex-shrink-0" />
                        <span className="text-xs font-medium text-gray-200">#{d.vmid}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">{d.cluster_id}</td>
                    <td className="px-4 py-2.5 text-harmony-300 text-xs font-mono">{d.ssh_host}</td>
                    <td className="px-4 py-2.5 text-gray-300 text-xs">{parseOsName(d.os_info)}</td>
                    <td className="px-4 py-2.5">
                      <span className={clsx(
                        'text-xs px-2 py-0.5 rounded-full',
                        d.services.length > 0
                          ? 'text-emerald-400 bg-emerald-900/20'
                          : 'text-gray-500 bg-gray-900/20'
                      )}>
                        {d.services.length}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {d.ports.slice(0, 5).map(p => (
                          <span
                            key={p.port}
                            className={clsx(
                              'text-[10px] px-1.5 py-0.5 rounded font-mono',
                              p.port < 1024
                                ? 'text-red-300 bg-red-900/20'
                                : 'text-gray-400 bg-gray-900/20'
                            )}
                          >
                            {p.port}
                          </span>
                        ))}
                        {d.ports.length > 5 && (
                          <span className="text-[10px] text-gray-500">+{d.ports.length - 5}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-gray-500 text-xs">
                      {new Date(d.discovered_at).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
