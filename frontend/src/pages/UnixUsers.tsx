import { useState, useEffect, useCallback } from 'react'
import {
  Users, Server, RefreshCw, Loader2,
  ShieldCheck, Lock, UserCog, UserCheck
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import api from '../api/client'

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
  gecos: string
}

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_USERS: UnixUser[] = [
  { username: 'root',      uid: 0,    gid: 0,    shell: '/bin/bash',            home: '/root',          sudo: true,  locked: false, last_login: '2024-03-15 09:42', gecos: 'root' },
  { username: 'deploy',    uid: 1001, gid: 1001, shell: '/bin/bash',            home: '/home/deploy',   sudo: true,  locked: false, last_login: '2024-03-14 18:30', gecos: 'Deploy user' },
  { username: 'alice',     uid: 1002, gid: 1002, shell: '/bin/bash',            home: '/home/alice',    sudo: false, locked: false, last_login: '2024-03-10 11:15', gecos: 'Alice Martin' },
  { username: 'bob',       uid: 1003, gid: 1003, shell: '/bin/bash',            home: '/home/bob',      sudo: false, locked: true,  last_login: '2024-01-05 08:00', gecos: 'Bob Dupont' },
  { username: 'postgres',  uid: 999,  gid: 999,  shell: '/usr/sbin/nologin',   home: '/var/lib/postgres',sudo: false,locked: false, last_login: null,               gecos: 'PostgreSQL admin' },
  { username: 'www-data',  uid: 33,   gid: 33,   shell: '/usr/sbin/nologin',   home: '/var/www',       sudo: false, locked: false, last_login: null,               gecos: 'www-data' },
  { username: 'redis',     uid: 998,  gid: 998,  shell: '/usr/sbin/nologin',   home: '/var/lib/redis', sudo: false, locked: false, last_login: null,               gecos: 'Redis Server' },
  { username: 'oldadmin',  uid: 1004, gid: 1004, shell: '/bin/bash',            home: '/home/oldadmin', sudo: true,  locked: true,  last_login: '2023-11-20 14:22', gecos: 'Old Admin' },
]

const NODES = ['pve01', 'pve02']

// ── Page ──────────────────────────────────────────────────────────────────────

export default function UnixUsers() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? 'pve-prod'

  const realNodes = useClusterNodes(cluster)
  const nodes = realNodes.length ? realNodes : NODES
  const [selectedNode, setSelectedNode] = useState<string>('')
  const [users, setUsers]               = useState<UnixUser[]>(DEMO_USERS)
  const [loading, setLoading]           = useState(false)

  useEffect(() => {
    if (nodes.length && !nodes.includes(selectedNode)) setSelectedNode(nodes[0])
  }, [nodes, selectedNode])

  const fetchUsers = useCallback(async () => {
    if (!selectedNode) return
    setLoading(true)
    try {
      const { data } = await api.get<UnixUser[]>(`/unix-users/${cluster}/${selectedNode}`)
      setUsers(data)
    } catch {
      setUsers(DEMO_USERS)
    } finally {
      setLoading(false)
    }
  }, [cluster, selectedNode])

  useEffect(() => { fetchUsers() }, [fetchUsers])

  const isService = (u: UnixUser) => u.shell === '/usr/sbin/nologin' || u.shell === '/bin/false'

  const total     = users.length
  const sudoCount = users.filter(u => u.sudo).length
  const locked    = users.filter(u => u.locked).length
  const service   = users.filter(isService).length

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Users size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Utilisateurs Unix</h1>
            <p className="text-xs text-gray-400">{cluster} · {selectedNode}</p>
          </div>
        </div>
        <button onClick={fetchUsers} className="btn-primary flex items-center gap-2" disabled={loading}>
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
      <div className="grid grid-cols-4 gap-4">
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck size={16} className="text-harmony-400" />
            <div className="text-2xl font-bold text-white">{total}</div>
          </div>
          <div className="text-xs text-gray-400">Total utilisateurs</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck size={16} className="text-orange-400" />
            <div className="text-2xl font-bold text-orange-400">{sudoCount}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes sudo</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2 mb-1">
            <Lock size={16} className="text-red-400" />
            <div className="text-2xl font-bold text-red-400">{locked}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes verrouillés</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="flex items-center gap-2 mb-1">
            <UserCog size={16} className="text-gray-400" />
            <div className="text-2xl font-bold text-gray-400">{service}</div>
          </div>
          <div className="text-xs text-gray-400">Comptes service</div>
        </div>
      </div>

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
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
                  className={`border-b border-[#2a2a4a]/50 transition-colors ${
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
