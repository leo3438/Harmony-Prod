import { useState } from 'react'
import {
  Package, Server, Search, RefreshCw, Loader2,
  ArrowUpCircle, ShieldAlert
} from 'lucide-react'
import { useNodeChoice } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'

// ── Types ─────────────────────────────────────────────────────────────────────

interface PkgEntry {
  name: string
  version: string
  arch: string
  section: string
  upgrade: string | null
  security: boolean
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function PackageInventory() {
  const { cluster, nodes, node, setNode, nodesError } = useNodeChoice()
  const { data, error, loading, reload } = useFetch<PkgEntry[]>(node ? `/packages/${cluster}/${node}` : null)
  const packages = data ?? []
  const [search, setSearch]             = useState('')
  const [showUpgradesOnly, setShowUpgradesOnly] = useState(false)

  const filtered = packages.filter(p => {
    const matchSearch = !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.section.toLowerCase().includes(search.toLowerCase())
    const matchUpgrade = !showUpgradesOnly || p.upgrade !== null
    return matchSearch && matchUpgrade
  })

  const totalUpgrades   = packages.filter(p => p.upgrade !== null).length
  const securityUpgrades = packages.filter(p => p.security && p.upgrade !== null).length

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Package size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Inventaire Packages</h1>
            <p className="text-xs text-gray-400">{cluster} · {node}</p>
          </div>
        </div>
        <button onClick={reload} className="btn-primary flex items-center gap-2" disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Actualiser
        </button>
      </div>

      {/* Node selector */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              node === n ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

      <LoadError message={nodesError ?? error} />

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-white">{packages.length}</div>
          <div className="text-xs text-gray-400 mt-1">Packages installés</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2">
            <ArrowUpCircle size={18} className="text-orange-400" />
            <div className="text-2xl font-bold text-orange-400">{totalUpgrades}</div>
          </div>
          <div className="text-xs text-gray-400 mt-1">Upgrades disponibles</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-red-400" />
            <div className="text-2xl font-bold text-red-400">{securityUpgrades}</div>
          </div>
          <div className="text-xs text-gray-400 mt-1">Mises à jour sécurité</div>
        </div>
      </div>

      {/* Search + Toggle */}
      <div className="flex gap-3 items-center">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Rechercher un package ou une section…"
            className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-harmony-500"
          />
        </div>
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <div
            onClick={() => setShowUpgradesOnly(v => !v)}
            className={`w-10 h-5 rounded-full transition-colors relative ${showUpgradesOnly ? 'bg-harmony-500' : 'bg-[#2a2a4a]'}`}
          >
            <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${showUpgradesOnly ? 'left-5' : 'left-0.5'}`} />
          </div>
          <span className="text-sm text-gray-300 whitespace-nowrap">Upgrades seulement</span>
        </label>
      </div>

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Nom</th>
                <th className="text-left px-4 py-3">Version</th>
                <th className="text-left px-4 py-3">Arch</th>
                <th className="text-left px-4 py-3">Section</th>
                <th className="text-left px-4 py-3">Upgrade</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(pkg => (
                <tr key={pkg.name} className="border-b border-[#2a2a4a]/50 hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-2.5 font-medium text-white text-xs font-mono">{pkg.name}</td>
                  <td className="px-4 py-2.5 text-gray-300 text-xs font-mono">{pkg.version}</td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs">{pkg.arch}</td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs">{pkg.section}</td>
                  <td className="px-4 py-2.5">
                    {pkg.upgrade ? (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-900/50 text-orange-300">
                          <ArrowUpCircle size={10} />UPDATE
                        </span>
                        {pkg.security && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-900/50 text-red-300">
                            <ShieldAlert size={10} />SEC
                          </span>
                        )}
                        <span className="text-xs text-gray-400 font-mono">{pkg.upgrade}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-gray-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && !error && !loading && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun package trouvé.</div>
        )}
      </div>
    </div>
  )
}
