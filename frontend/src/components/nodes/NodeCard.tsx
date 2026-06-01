import { useState } from 'react'
import {
  Cpu, MemoryStick, HardDrive, Network, Clock,
  ChevronDown, ChevronUp, Wifi, WifiOff
} from 'lucide-react'
import type { NodeDetail, NetworkIface, StoragePool } from '../../api/nodes'
import { fmtBytes, fmtUptime } from '../../utils/format'
import clsx from 'clsx'

// ── Mini barre de progression ─────────────────────────────────────────────────

function Bar({ pct, color = '#6366f1' }: { pct: number; color?: string }) {
  const p = Math.min(100, Math.max(0, pct))
  const c = p >= 90 ? '#ef4444' : p >= 70 ? '#f59e0b' : color
  return (
    <div className="w-full h-1.5 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
      <div
        className="h-1.5 rounded-full transition-all duration-500"
        style={{ width: `${p}%`, backgroundColor: c }}
      />
    </div>
  )
}

// ── Stat simple ───────────────────────────────────────────────────────────────

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-[11px] text-gray-500 mb-0.5">{label}</p>
      <p className="text-sm font-medium text-white">{value}</p>
      {sub && <p className="text-[11px] text-gray-500">{sub}</p>}
    </div>
  )
}

// ── Section stockage ──────────────────────────────────────────────────────────

function StorageSection({ pools }: { pools: StoragePool[] }) {
  const active = pools.filter(p => p.active !== 0 && p.enabled !== 0 && p.total)
  if (active.length === 0) return null
  return (
    <div className="space-y-2">
      {active.map(p => {
        const used  = p.used  ?? (p.total && p.avail ? p.total - p.avail : 0)
        const total = p.total ?? 0
        const pct   = total > 0 ? (used / total) * 100 : 0
        return (
          <div key={p.storage}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-gray-300 font-mono">{p.storage}</span>
              <span className="text-[11px] text-gray-500">
                {fmtBytes(used)} / {fmtBytes(total)}
                <span className="ml-1 text-gray-600">({pct.toFixed(0)}%)</span>
              </span>
            </div>
            <Bar pct={pct} color="#818cf8" />
          </div>
        )
      })}
    </div>
  )
}

// ── Section reseau ────────────────────────────────────────────────────────────

function NetworkSection({ ifaces }: { ifaces: NetworkIface[] }) {
  const visible = ifaces.filter(i =>
    ['bridge', 'bond', 'eth', 'OVSBridge', 'OVSBond'].includes(i.type) ||
    (i.address && i.iface !== 'lo')
  ).slice(0, 8)
  if (visible.length === 0) return null
  return (
    <div className="space-y-1.5">
      {visible.map(i => (
        <div key={i.iface} className="flex items-center gap-2">
          <div className={clsx(
            'w-1.5 h-1.5 rounded-full flex-shrink-0',
            i.active ? 'bg-emerald-400' : 'bg-gray-600'
          )} />
          <span className="text-xs font-mono text-gray-300 w-20 truncate">{i.iface}</span>
          <span className="text-[11px] text-gray-600 w-12">{i.type}</span>
          <span className="text-[11px] text-gray-400 font-mono truncate flex-1">
            {i.address || i.cidr || '-'}
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Composant principal ───────────────────────────────────────────────────────

interface Props {
  node: string
  status: 'online' | 'offline' | 'unknown'
  detail: NodeDetail | null
  loading: boolean
}

export function NodeCard({ node, status, detail, loading }: Props) {
  const [showNetwork, setShowNetwork]   = useState(false)
  const [showStorage, setShowStorage]   = useState(true)

  const s = detail?.status

  const cpuPct = s ? s.cpu * 100 : 0
  const ramPct = s?.memory?.total ? (s.memory.used / s.memory.total) * 100 : 0
  const swapPct = s?.swap?.total ? (s.swap.used / s.swap.total) * 100 : 0

  return (
    <div
      className="card space-y-4"
      style={{ borderColor: status === 'online' ? '#2a2a4a' : '#3f2020' }}
    >
      {/* En-tete */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          <div className={clsx(
            'w-2 h-2 rounded-full mt-0.5',
            status === 'online' ? 'bg-emerald-400' : 'bg-red-500'
          )} />
          <div>
            <h3 className="font-semibold text-white text-sm">{node}</h3>
            {s?.pveversion && (
              <p className="text-[11px] text-gray-500">PVE {s.pveversion}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {status === 'online'
            ? <Wifi size={13} className="text-emerald-400" />
            : <WifiOff size={13} className="text-red-500" />
          }
          <span className={clsx(
            'text-xs font-medium',
            status === 'online' ? 'text-emerald-400' : 'text-red-400'
          )}>
            {status}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="animate-pulse space-y-2">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-4 rounded" style={{ backgroundColor: '#1a1a2e' }} />
          ))}
        </div>
      ) : status === 'offline' ? (
        <div className="text-center py-4 space-y-1">
          <WifiOff size={22} className="mx-auto text-red-500 opacity-60" />
          <p className="text-sm text-gray-500">Nœud hors ligne</p>
          {s?.uptime === 0 && <p className="text-xs text-gray-600">Derniere activite inconnue</p>}
        </div>
      ) : !s ? (
        <p className="text-sm text-gray-500 text-center py-2">Donnees indisponibles</p>
      ) : (
        <>
          {/* CPU */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs text-gray-400">
                <Cpu size={12} />
                <span>CPU</span>
                {s.cpuinfo && (
                  <span className="text-gray-600">
                    {s.cpuinfo.cpus}x {s.cpuinfo.cores}c
                  </span>
                )}
              </div>
              <span className="text-xs font-mono text-gray-300">{cpuPct.toFixed(1)}%</span>
            </div>
            <Bar pct={cpuPct} />
            {s.loadavg && (
              <p className="text-[11px] text-gray-500">
                Load: {parseFloat(String(s.loadavg[0])).toFixed(2)} / {parseFloat(String(s.loadavg[1])).toFixed(2)} / {parseFloat(String(s.loadavg[2])).toFixed(2)}
              </p>
            )}
          </div>

          {/* RAM */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs text-gray-400">
                <MemoryStick size={12} />
                <span>RAM</span>
              </div>
              <span className="text-xs font-mono text-gray-300">
                {fmtBytes(s.memory?.used ?? 0)} / {fmtBytes(s.memory?.total ?? 0)}
              </span>
            </div>
            <Bar pct={ramPct} />
          </div>

          {/* Swap si > 0 */}
          {s.swap?.total > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500">Swap</span>
                <span className="text-xs font-mono text-gray-500">
                  {fmtBytes(s.swap.used)} / {fmtBytes(s.swap.total)}
                </span>
              </div>
              <Bar pct={swapPct} color="#a78bfa" />
            </div>
          )}

          {/* Infos rapides */}
          <div className="grid grid-cols-2 gap-3 pt-1" style={{ borderTop: '1px solid #2a2a4a' }}>
            <Stat label="Uptime" value={fmtUptime(s.uptime)} />
            {s.cpuinfo?.model && (
              <Stat label="CPU model" value={s.cpuinfo.model.split(' ').slice(0,3).join(' ')} />
            )}
            {s.rootfs && (
              <Stat
                label="Disque racine"
                value={fmtBytes(s.rootfs.used)}
                sub={`/ ${fmtBytes(s.rootfs.total)}`}
              />
            )}
            {s.kversion && (
              <Stat label="Kernel" value={s.kversion.split(' ')[0] ?? s.kversion} />
            )}
          </div>

          {/* Stockage */}
          {detail.storage.length > 0 && (
            <div style={{ borderTop: '1px solid #2a2a4a' }} className="pt-3">
              <button
                className="flex items-center justify-between w-full mb-2 text-xs text-gray-400 hover:text-gray-200"
                onClick={() => setShowStorage(v => !v)}
              >
                <div className="flex items-center gap-1.5">
                  <HardDrive size={12} />
                  <span>Stockage</span>
                  <span className="text-gray-600">({detail.storage.filter(p => p.active !== 0 && p.total).length})</span>
                </div>
                {showStorage ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              {showStorage && <StorageSection pools={detail.storage} />}
            </div>
          )}

          {/* Reseau */}
          {detail.network.length > 0 && (
            <div style={{ borderTop: '1px solid #2a2a4a' }} className="pt-3">
              <button
                className="flex items-center justify-between w-full mb-2 text-xs text-gray-400 hover:text-gray-200"
                onClick={() => setShowNetwork(v => !v)}
              >
                <div className="flex items-center gap-1.5">
                  <Network size={12} />
                  <span>Reseau</span>
                  <span className="text-gray-600">({detail.network.length})</span>
                </div>
                {showNetwork ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              {showNetwork && <NetworkSection ifaces={detail.network} />}
            </div>
          )}
        </>
      )}
    </div>
  )
}
