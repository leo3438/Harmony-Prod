import {
  Users, Server, RefreshCw, Loader2,
  ShieldCheck, Lock, UserCog, UserCheck
} from '../components/ui/icon'
import { useNodeChoice } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'

// ── Types ─────────────────────────────────────────────────────────────────────

interface UnixUser {
  username: string
  uid: number
  gid: number
  shell: string
  home: string
  sudo: boolean
  locked: boolean
  last_login: string | null
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function UnixUsers() {
  const { cluster, nodes, node, setNode, nodesError } = useNodeChoice()
  const { data, error, loading, reload } = useFetch<UnixUser[]>(node ? `/unix-users/${cluster}/${node}` : null)
  const users = data ?? []

  const isService = (u: UnixUser) => u.shell === '/usr/sbin/nologin' || u.shell === '/bin/false'

  const total     = users.length
  const sudoCount = users.filter(u => u.sudo).length
  const locked    = users.filter(u => u.locked).length
  const service   = users.filter(isService).length

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Users size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Utilisateurs Unix</h1>
            <p className="text-xs text-gray-400">{cluster} · {node}</p>
          </div>
        </div>
        <button onClick={reload} className="btn bp" disabled={loading}>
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
              node === n ? 'bg-harmony-500 text-on' : 'bg-[var(--line)] text-gray-300 hover:bg-[var(--ctl)]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

      <LoadError message={nodesError ?? error} />

      {/* KPIs */}
      <div className="grid grid-cols-4 gap-4">
        <div className="card p-4 border border-[var(--line)]">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck size={16} className="text-harmony-400" />
            <div className="text-2xl font-bold text-white">{total}</div>
          </div>
          <div className="text-xs text-gray-400">Total utilisateurs</div>
        </div>
        <div className="card p-4 border border-[var(--line)]">
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck size={16} className="text-orange-400" />
            <div className="text-2xl font-bold text-orange-400">{sudoCount}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes sudo</div>
        </div>
        <div className="card p-4 border border-[var(--line)]">
          <div className="flex items-center gap-2 mb-1">
            <Lock size={16} className="text-red-400" />
            <div className="text-2xl font-bold text-red-400">{locked}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes verrouillés</div>
        </div>
        <div className="card p-4 border border-[var(--line)]">
          <div className="flex items-center gap-2 mb-1">
            <UserCog size={16} className="text-gray-400" />
            <div className="text-2xl font-bold text-gray-400">{service}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes service</div>
        </div>
      </div>

      {/* Table */}
      <div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--line)] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Utilisateur</th>
                <th className="text-left px-4 py-3">UID</th>
                <th className="text-left px-4 py-3">Shell</th>
                <th className="text-left px-4 py-3">Home</th>
                <th className="text-left px-4 py-3">Badges</th>
                <th className="text-left px-4 py-3">Dernière connexion</th>
                <th className="text-left px-4 py-3">Statut</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr
                  key={u.username}
                  className={`border-b border-[var(--line)]/50 transition-colors ${
                    u.locked ? 'bg-red-900/10 hover:bg-red-900/15' : 'hover:bg-white/[0.02]'
                  }`}
                >
                  <td className="px-4 py-2.5 font-mono text-xs text-white font-medium">{u.username}</td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">{u.uid}</td>
                  <td className="px-4 py-2.5 text-gray-300 text-xs font-mono truncate max-w-[140px]">{u.shell}</td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">{u.home}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {u.sudo && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-900/50 text-orange-300">
                          <ShieldCheck size={10} />SUDO
                        </span>
                      )}
                      {isService(u) && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-700/60 text-gray-400">
                          <UserCog size={10} />SERVICE
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-gray-400 text-xs">
                    {u.last_login ?? <span className="text-gray-600">Jamais</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    {u.locked ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-red-900/50 text-red-300">
                        <Lock size={10} />Verrouillé
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-green-900/50 text-green-300">
                        <UserCheck size={10} />Actif
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
