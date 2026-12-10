import { useState, useEffect, useCallback } from 'react'
import {
  Package, Server, Search, RefreshCw, Loader2,
  ArrowUpCircle, ShieldAlert
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import api from '../api/client'

// ── Types ─────────────────────────────────────────────────────────────────────

interface PkgEntry {
  name: string
  version: string
  arch: string
  section: string
  upgrade: string | null
  security: boolean
  installed_at: string
}

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_PACKAGES: PkgEntry[] = [
  { name: 'bash',            version: '5.2.15-2',    arch: 'amd64', section: 'shells',   upgrade: null,          security: false, installed_at: '2024-01-01' },
  { name: 'curl',            version: '7.88.1-10',   arch: 'amd64', section: 'web',      upgrade: '8.0.1-1',     security: true,  installed_at: '2024-01-01' },
  { name: 'nginx',           version: '1.22.1-9',    arch: 'amd64', section: 'httpd',    upgrade: '1.24.0-1',    security: false, installed_at: '2024-02-10' },
  { name: 'openssl',         version: '3.0.11-1',    arch: 'amd64', section: 'libs',     upgrade: '3.0.13-1',    security: true,  installed_at: '2024-01-01' },
  { name: 'openssh-server',  version: '9.2p1-2',     arch: 'amd64', section: 'net',      upgrade: '9.6p1-1',     security: true,  installed_at: '2024-01-01' },
  { name: 'python3',         version: '3.11.2-1',    arch: 'amd64', section: 'python',   upgrade: '3.11.8-1',    security: false, installed_at: '2024-01-15' },
  { name: 'postgresql-15',   version: '15.3-1',      arch: 'amd64', section: 'database', upgrade: '15.6-1',      security: false, installed_at: '2024-02-01' },
  { name: 'redis',           version: '7.0.11-1',    arch: 'amd64', section: 'database', upgrade: null,          security: false, installed_at: '2024-02-01' },
  { name: 'fail2ban',        version: '1.0.2-2',     arch: 'all',   section: 'net',      upgrade: '1.1.0-1',     security: false, installed_at: '2024-01-10' },
  { name: 'vim',             version: '9.0.1378-2',  arch: 'amd64', section: 'editors',  upgrade: null,          security: false, installed_at: '2024-01-01' },
  { name: 'git',             version: '2.39.2-1',    arch: 'amd64', section: 'vcs',      upgrade: '2.43.0-1',    security: false, installed_at: '2024-01-01' },
  { name: 'docker-ce',       version: '24.0.5-1',    arch: 'amd64', section: 'admin',    upgrade: '25.0.3-1',    security: false, installed_at: '2024-03-01' },
  { name: 'libssl3',         version: '3.0.11-1',    arch: 'amd64', section: 'libs',     upgrade: '3.0.13-1',    security: true,  installed_at: '2024-01-01' },
  { name: 'sudo',            version: '1.9.13p3-1',  arch: 'amd64', section: 'admin',    upgrade: null,          security: false, installed_at: '2024-01-01' },
  { name: 'wget',            version: '1.21.3-1',    arch: 'amd64', section: 'web',      upgrade: null,          security: false, installed_at: '2024-01-01' },
  { name: 'htop',            version: '3.2.2-1',     arch: 'amd64', section: 'utils',    upgrade: '3.3.0-1',     security: false, installed_at: '2024-01-05' },
  { name: 'rsync',           version: '3.2.7-1',     arch: 'amd64', section: 'net',      upgrade: null,          security: false, installed_at: '2024-01-01' },
  { name: 'zlib1g',          version: '1.2.13.dfsg-1',arch:'amd64', section: 'libs',     upgrade: '1.3.1-1',     security: true,  installed_at: '2024-01-01' },
]

const NODES = ['pve01', 'pve02']

// ── Page ──────────────────────────────────────────────────────────────────────

export default function PackageInventory() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? 'pve-prod'

  const realNodes = useClusterNodes(cluster)
  const nodes = realNodes.length ? realNodes : NODES
  const [selectedNode, setSelectedNode] = useState<string>('')
  const [packages, setPackages]         = useState<PkgEntry[]>(DEMO_PACKAGES)
  const [loading, setLoading]           = useState(false)
  const [search, setSearch]             = useState('')
  const [showUpgradesOnly, setShowUpgradesOnly] = useState(false)

  useEffect(() => {
    if (nodes.length && !nodes.includes(selectedNode)) setSelectedNode(nodes[0])
  }, [nodes, selectedNode])

  const fetchPackages = useCallback(async () => {
    if (!selectedNode) return
    setLoading(true)
    try {
      const { data } = await api.get<PkgEntry[]>(`/packages/${cluster}/${selectedNode}`, {
        params: search ? { q: search } : {},
      })
      setPackages(data)
    } catch {
      setPackages(DEMO_PACKAGES)
    } finally {
      setLoading(false)
    }
  }, [cluster, selectedNode, search])

  useEffect(() => { fetchPackages() }, [fetchPackages])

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
            <p className="text-xs text-gray-400">{cluster} · {selectedNode}</p>
          </div>
        </div>
        <button onClick={fetchPackages} className="btn-primary flex items-center gap-2" disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Actualiser
        </button>
      </div>

      {/* Node selector */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setSelectedNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedNode === n ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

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
                <th className="text-left px-4 py-3">Installé le</th>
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
                  <td className="px-4 py-2.5 text-gray-400 text-xs">{pkg.installed_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun package trouvé.</div>
        )}
      </div>
    </div>
  )
}
