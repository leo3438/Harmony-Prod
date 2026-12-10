import { NavLink } from 'react-router-dom'
import { Shield, Cpu, Activity, AlertTriangle, CheckCircle, ChevronRight } from 'lucide-react'
import { useSysadminAlerts } from '../../hooks/useSysadminAlerts'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }

interface RowProps {
  to: string
  icon: React.ReactNode
  label: string
  value: string | number
  sub?: string
  color?: string
  badge?: number
}

function Row({ to, icon, label, value, sub, color = '#10b981', badge }: RowProps) {
  return (
    <NavLink to={to}
      className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/5 transition-colors group"
    >
      <span style={{ color }}>{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-300 truncate">{label}</p>
        {sub && <p className="text-[10px] text-gray-600 truncate">{sub}</p>}
      </div>
      <div className="flex items-center gap-2">
        {badge !== undefined && badge > 0 && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white"
            style={{ backgroundColor: color }}>
            {badge}
          </span>
        )}
        <span className="text-sm font-mono font-bold" style={{ color }}>{value}</span>
        <ChevronRight size={11} className="text-gray-600 opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
    </NavLink>
  )
}

export function SysadminWidget() {
  const a = useSysadminAlerts()

  const sslColor = a.sslExpired > 0 ? '#ef4444' : a.sslExpiring > 0 ? '#f97316' : '#10b981'
  const patchColor = a.patchTotal > 0 ? '#f59e0b' : '#10b981'
  const slaColor = a.slaLow > 0 ? '#f97316' : a.avgUptime === null ? '#9ca3af' : '#10b981'

  const totalIssues = a.sslExpired + a.sslExpiring + a.slaLow
  const statusColor = totalIssues === 0 ? (a.incomplete ? '#9ca3af' : '#10b981') : totalIssues <= 2 ? '#f59e0b' : '#ef4444'
  const statusLabel = totalIssues === 0 ? (a.incomplete ? 'Données incomplètes' : 'Tout est sain') : `${totalIssues} point${totalIssues > 1 ? 's' : ''} d'attention`

  return (
    <div className="rounded-xl overflow-hidden" style={CARD}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: '#2a2a4a', backgroundColor: '#0f0f1a' }}>
        <div className="flex items-center gap-2">
          <Shield size={14} className="text-harmony-400" />
          <span className="text-xs font-semibold text-white">Sysadmin</span>
        </div>
        <div className="flex items-center gap-1.5">
          {totalIssues === 0
            ? <CheckCircle size={12} style={{ color: statusColor }} />
            : <AlertTriangle size={12} style={{ color: statusColor }} />
          }
          <span className="text-[10px] font-medium" style={{ color: statusColor }}>{statusLabel}</span>
        </div>
      </div>

      {/* Rows */}
      <div className="py-1">
        <Row
          to="/ssl-certs"
          icon={<Shield size={13} />}
          label="Certificats SSL"
          value={a.sslExpired > 0 ? `${a.sslExpired} expiré${a.sslExpired > 1 ? 's' : ''}` : a.sslExpiring > 0 ? `${a.sslExpiring} expire bientôt` : 'Tous valides'}
          sub={a.sslExpiring > 0 ? 'Dans moins de 30 jours' : undefined}
          color={sslColor}
          badge={a.sslExpired || a.sslExpiring || undefined}
        />
        <Row
          to="/patch-manager"
          icon={<Cpu size={13} />}
          label="Patches disponibles"
          value={a.patchTotal > 0 ? `${a.patchTotal} total` : a.incomplete ? '—' : 'À jour'}
          sub={a.patchTotal > 0 ? `${a.patchTotal} mise${a.patchTotal > 1 ? 's' : ''} à jour au total` : undefined}
          color={patchColor}
          badge={a.patchTotal || undefined}
        />
        <Row
          to="/sla"
          icon={<Activity size={13} />}
          label="SLA & Uptime"
          value={a.avgUptime === null ? '—' : `${a.avgUptime.toFixed(2)}%`}
          sub={a.slaLow > 0 ? `${a.slaLow} VM${a.slaLow > 1 ? 's' : ''} sous 99%` : a.avgUptime === null ? 'Aucune mesure' : 'Toutes les VMs OK'}
          color={slaColor}
          badge={a.slaLow || undefined}
        />
      </div>
    </div>
  )
}
