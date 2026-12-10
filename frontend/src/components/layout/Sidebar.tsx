import type { LucideIcon } from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Network, Server, ArrowRightLeft,
  Settings, ChevronLeft, ChevronRight, Cpu, Bell, Database, ScrollText,
  Shield, Users, CalendarClock, FileText, LogOut, PlusSquare, Globe2,
  HardDrive, X,
  Layers, MonitorPlay, Package, BookOpen, BarChart2,
  HeartPulse, MessageSquare, Map, DollarSign, Key, Terminal as TerminalIcon2, Wand2,
  Lock, Wrench, Wifi, Ticket, ShieldCheck, CalendarDays, Clock,
  Ban, Bot, Columns, Briefcase, ChevronDown, ChevronUp, Folder,
  Activity, GitCompare, ArchiveRestore, Thermometer, CheckCircle
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { GlobalHealthBar } from './GlobalHealthBar'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { logout } from '../../api/auth'
import { canOpen } from '../../store/roles'
import { ThemeToggle } from '../ui/ThemeToggle'
import { usePlugins } from '../../hooks/usePlugins'
import { useSysadminAlerts } from '../../hooks/useSysadminAlerts'
import clsx from 'clsx'

// ─── Items toujours visibles (hors groupe) ──────────────────────────────────
const TOP_NAV = [
  { to: '/',     icon: LayoutDashboard, label: 'Dashboard'  },
  { to: '/vms',  icon: Server,          label: 'VMs & LXC'  },
  { to: '/nodes',icon: Cpu,             label: 'Nœuds'      },
  { to: '/alerts',icon: Bell,           label: 'Alertes'    },
]

// ─── Groupes pliables ────────────────────────────────────────────────────────
type NavItem = { to: string; icon: LucideIcon; label: string }
type NavGroup = { id: string; label: string; icon: LucideIcon; items: NavItem[] }

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'infra', label: 'Infrastructure', icon: Globe2,
    items: [
      { to: '/add-cluster',          icon: PlusSquare,    label: 'Ajouter hyperviseur'  },
      { to: '/hypervisor-overview',  icon: Globe2,        label: 'Multi-hyperviseur'    },
      { to: '/topology',             icon: Network,       label: 'Topologie'            },
      { to: '/migration',            icon: ArrowRightLeft,label: 'Migration'            },
      { to: '/tasks',                icon: ScrollText,    label: 'Logs & Tâches'        },
    ]
  },
  {
    id: 'storage', label: 'Stockage & Backup', icon: Database,
    items: [
      { to: '/storage',          icon: Database,       label: 'Stockage'         },
      { to: '/backup-history',   icon: BookOpen,       label: 'Historique backup'},
      { to: '/backup-calendar',  icon: CalendarDays,   label: 'Backup Calendar'  },
      { to: '/timeline',         icon: Clock,          label: 'Timeline'         },
      { to: '/restore-wizard',   icon: ArchiveRestore, label: 'Restore Wizard'   },
      { to: '/backup-verify',    icon: CheckCircle,    label: 'Vérif. backups'   },
    ]
  },
  {
    id: 'security', label: 'Réseau & Sécurité', icon: Shield,
    items: [
      { to: '/firewall',     icon: Shield,      label: 'Firewall'        },
      { to: '/users',        icon: Users,       label: 'Utilisateurs Proxmox' },
      { to: '/accounts',     icon: Users,       label: 'Comptes Harmony' },
      { to: '/api-keys',     icon: Key,         label: 'API Keys & RBAC' },
      { to: '/credentials',  icon: Lock,        label: 'Coffre-fort'     },
      { to: '/audit',        icon: FileText,    label: 'Audit'           },
      { to: '/totp-setup',   icon: ShieldCheck, label: 'Sécurité du compte'   },
      { to: '/oidc-settings',icon: Key,         label: 'SSO / OIDC'     },
      { to: '/change-freeze',icon: Ban,         label: 'Change Freeze'   },
      { to: '/ssl-certs',    icon: Shield,      label: 'Certificats SSL' },
      { to: '/ssh-keys',     icon: Key,         label: 'Clés SSH'        },
      { to: '/unix-users',   icon: Users,       label: 'Utilisateurs Unix'},
      { to: '/port-scanner', icon: Globe2,      label: 'Port Scanner'    },
    ]
  },
  {
    id: 'ops', label: 'Opérations', icon: Wrench,
    items: [
      { to: '/scheduler',      icon: CalendarClock, label: 'Planificateur'       },
      { to: '/create-vm',      icon: Wand2,         label: 'Créer VM'            },
      { to: '/maintenance',    icon: Wrench,        label: 'Maintenance'         },
      { to: '/notifications',  icon: MessageSquare, label: 'Notifications'       },
      { to: '/node-health',    icon: HeartPulse,    label: 'Santé nœuds'         },
      { to: '/assistant',      icon: Bot,           label: 'Assistant IA'        },
      { to: '/sla',            icon: Activity,      label: 'SLA & Uptime'        },
      { to: '/alert-rules',    icon: Bell,          label: 'Règles d\'alerte'     },
      { to: '/patch-manager',  icon: Shield,        label: 'Patch Manager'       },
      { to: '/config-drift',   icon: GitCompare,    label: 'Config Drift'        },
      { to: '/runbooks',       icon: BookOpen,      label: 'Runbooks'            },
      { to: '/dr-plans',       icon: Shield,        label: 'Plans DR'            },
      { to: '/hw-health',      icon: Thermometer,   label: 'Santé matérielle'    },
      { to: '/log-aggregation',icon: ScrollText,    label: 'Logs agrégés'        },
      { to: '/systemd-services',icon: Cpu,          label: 'Services systemd'    },
      { to: '/process-monitor', icon: Activity,     label: 'Processus'           },
      { to: '/packages',        icon: Package,      label: 'Packages'            },
      { to: '/cron-manager',    icon: CalendarClock,label: 'Cron Manager'        },
      { to: '/change-log',      icon: ScrollText,   label: 'Change Log'          },
      { to: '/cmdb',            icon: Database,     label: 'CMDB'                },
    ]
  },
  {
    id: 'business', label: 'Business', icon: Briefcase,
    items: [
      { to: '/clients',  icon: Briefcase,    label: 'Clients'      },
      { to: '/costs',    icon: DollarSign,   label: 'Coûts'        },
      { to: '/logs',     icon: TerminalIcon2,label: 'Journal live' },
      { to: '/api-docs',   icon: FileText,     label: 'API Docs'          },
      { to: '/tech-docs',  icon: BookOpen,     label: 'Doc Technique'     },
      { to: '/settings',   icon: Settings,     label: 'Paramètres'        },
    ]
  },
]

// ─── Plugins (affichés si activés) ──────────────────────────────────────────
type PluginNavItem = { to: string; icon: LucideIcon; label: string; pluginId: string; group?: string }

const PLUGIN_NAV: PluginNavItem[] = [
  // Plugins existants
  { to: '/kb',         icon: BookOpen,    label: 'Base de connaissances', pluginId: 'plugin-knowledge-base', group: 'ops'      },
  { to: '/zammad',     icon: Ticket,      label: 'Zammad',                pluginId: 'plugin-zammad',         group: 'ops'      },
  { to: '/wireguard',  icon: Wifi,        label: 'WireGuard',             pluginId: 'plugin-wireguard',      group: 'security' },
  { to: '/ansible',    icon: TerminalIcon2,label: 'Ansible',              pluginId: 'plugin-ansible',        group: 'ops'      },
  { to: '/kubernetes', icon: Layers,      label: 'Kubernetes',            pluginId: 'plugin-kubernetes',     group: 'infra'    },
  { to: '/gpu',        icon: Cpu,         label: 'GPU Passthrough',       pluginId: 'plugin-gpu',            group: 'infra'    },
  { to: '/sdn',        icon: Network,     label: 'SDN / VLAN',            pluginId: 'plugin-sdn',            group: 'security' },
  { to: '/ipam',       icon: Map,         label: 'IPAM',                  pluginId: 'plugin-ipam',           group: 'security' },
  { to: '/reports',    icon: BarChart2,   label: 'Rapports',              pluginId: 'plugin-reports',        group: 'business' },
  // Nouveaux plugins (anciens items core déplacés)
  { to: '/vnc',             icon: MonitorPlay,    label: 'Console VNC',         pluginId: 'plugin-vnc',            group: 'ops'      },
  { to: '/live-migration',  icon: Layers,         label: 'Migration live',      pluginId: 'plugin-live-migration', group: 'infra'    },
  { to: '/cross-migration', icon: ArrowRightLeft, label: 'Migr. inter-HV',      pluginId: 'plugin-cross-migration',group: 'infra'    },
  { to: '/ceph',            icon: Database,       label: 'Ceph',                pluginId: 'plugin-ceph',           group: 'storage'  },
  { to: '/zfs',             icon: HardDrive,      label: 'ZFS',                 pluginId: 'plugin-zfs',            group: 'storage'  },
  { to: '/capacity',        icon: BarChart2,      label: 'Capacité',            pluginId: 'plugin-capacity',       group: 'infra'    },
  { to: '/event-webhooks',  icon: Bell,           label: 'Webhooks events',     pluginId: 'plugin-webhooks',       group: 'ops'      },
  { to: '/terraform',       icon: Layers,         label: 'Terraform',           pluginId: 'plugin-terraform',      group: 'ops'      },
  { to: '/vm-yaml',         icon: FileText,       label: 'VM YAML',             pluginId: 'plugin-vm-yaml',        group: 'ops'      },
  { to: '/rolling-update',  icon: Columns,        label: 'Rolling Update',      pluginId: 'plugin-rolling-update', group: 'ops'      },
  { to: '/multi-terminal',  icon: Columns,        label: 'Multi-Terminal',      pluginId: 'plugin-multi-terminal', group: 'ops'      },
  { to: '/postinstall',     icon: FileText,       label: 'Scripts post-install',pluginId: 'plugin-postinstall',    group: 'ops'      },
  { to: '/inventory',       icon: Folder,         label: 'Inventaire services', pluginId: 'plugin-inventory',      group: 'ops'      },
  { to: '/prometheus',      icon: BarChart2,      label: 'Prometheus',          pluginId: 'plugin-prometheus',     group: 'ops'      },
]

// ─── Composant ───────────────────────────────────────────────────────────────

const STORAGE_KEY = 'harmony-sidebar-groups'

function loadGroupState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  // Par défaut : Infrastructure et Business ouverts, le reste fermé
  return { infra: true, storage: false, security: false, ops: false, business: true }
}

interface SidebarProps {
  onMobileClose?: () => void
  isMobileOpen?: boolean
}

export function Sidebar({ onMobileClose, isMobileOpen }: SidebarProps) {
  const { sidebarOpen, toggleSidebar } = useAppStore()
  const { user, clearAuth } = useAuthStore(s => ({ user: s.user, clearAuth: s.clearAuth }))
  const navigate = useNavigate()
  const { isEnabled } = usePlugins()
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>(loadGroupState)
  const sysAlerts = useSysadminAlerts()

  // Map path → badge count pour les alertes sysadmin
  const alertBadge: Record<string, number> = {
    '/ssl-certs':     (sysAlerts.sslExpired + sysAlerts.sslExpiring) || 0,
    '/patch-manager': sysAlerts.patchTotal || 0,
    '/sla':           sysAlerts.slaLow || 0,
  }

  const expanded = sidebarOpen || !!isMobileOpen

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(groupOpen)) } catch { /* ignore */ }
  }, [groupOpen])

  const toggleGroup = (id: string) =>
    setGroupOpen(prev => ({ ...prev, [id]: !prev[id] }))

  const handleLogout = async () => {
    try { await logout() } catch { /* ignore */ }
    clearAuth()
    navigate('/login')
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    clsx(
      'flex items-center gap-3 px-2 py-1.5 rounded-lg text-sm transition-colors',
      isActive
        ? 'bg-harmony-500/20 text-harmony-400'
        : 'text-gray-400 hover:bg-[#1a1a2e] hover:text-gray-200'
    )

  // Rassemble les plugins activés d'un groupe
  const pluginsForGroup = (groupId: string) =>
    PLUGIN_NAV.filter(p => p.group === groupId && isEnabled(p.pluginId))

  return (
    <aside
      className={clsx(
        'flex flex-col border-r transition-all duration-200 h-full',
        'md:' + (sidebarOpen ? 'w-52' : 'w-14'),
        isMobileOpen ? 'w-52' : ''
      )}
      style={{ backgroundColor: '#0d0d18', borderColor: '#2a2a4a' }}
    >
      {/* Logo */}
      <div className="flex items-center gap-2 px-3 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="w-8 h-8 rounded-lg bg-harmony-500 flex items-center justify-center flex-shrink-0">
          <span className="text-white text-xs font-bold">H</span>
        </div>
        {expanded && (
          <span className="font-semibold text-white text-sm leading-tight flex-1">
            Harmony
          </span>
        )}
        {isMobileOpen && onMobileClose && (
          <button onClick={onMobileClose} className="md:hidden text-gray-500 hover:text-gray-200 transition-colors ml-auto">
            <X size={18} />
          </button>
        )}
      </div>

      {/* Global Health Indicator */}
      <GlobalHealthBar expanded={expanded} />

      {/* Nav */}
      <nav className="flex-1 py-3 px-2 overflow-y-auto space-y-0.5">

        {/* Items fixes (hors groupe) */}
        {TOP_NAV.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={to === '/'} onClick={() => onMobileClose?.()}
            className={navLinkClass}>
            <Icon size={18} className="flex-shrink-0" />
            {expanded && <span>{label}</span>}
          </NavLink>
        ))}

        {/* Lien Plugins (toujours visible) */}
        <NavLink to="/marketplace" onClick={() => onMobileClose?.()} className={navLinkClass}>
          <Package size={18} className="flex-shrink-0" />
          {expanded && <span>Plugins</span>}
        </NavLink>

        {/* Séparateur */}
        <div className="my-2" style={{ borderTop: '1px solid #2a2a4a' }} />

        {/* Groupes pliables */}
        {NAV_GROUPS.map(group => {
          const items = group.items.filter(i => canOpen(user, i.to))
          const open = expanded ? (groupOpen[group.id] ?? false) : false
          const extraPlugins = pluginsForGroup(group.id).filter(p => canOpen(user, p.to))
          const GroupIcon = group.icon
          const groupBadgeTotal = items.reduce((s, item) => s + (alertBadge[item.to] ?? 0), 0)
          return (
            <div key={group.id}>
              {/* En-tête du groupe */}
              <button
                onClick={() => expanded && toggleGroup(group.id)}
                className={clsx(
                  'w-full flex items-center gap-3 px-2 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-colors',
                  'text-gray-500 hover:text-gray-300'
                )}
                title={!expanded ? group.label : undefined}
              >
                <div className="relative flex-shrink-0">
                  <GroupIcon size={15} className="text-gray-600" />
                  {groupBadgeTotal > 0 && !open && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500" />
                  )}
                </div>
                {expanded && (
                  <>
                    <span className="flex-1 text-left">{group.label}</span>
                    {groupBadgeTotal > 0 && !open && (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded-full bg-red-500/20 text-red-400 mr-1">
                        {groupBadgeTotal}
                      </span>
                    )}
                    {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </>
                )}
              </button>

              {/* Items du groupe (visibles si ouvert OU sidebar collapsed) */}
              {(open || !expanded) && (
                <div className={clsx('space-y-0.5', expanded && 'pl-2')}>
                  {items.map(({ to, icon: Icon, label }) => {
                    const badge = alertBadge[to] ?? 0
                    return (
                      <NavLink key={to} to={to} onClick={() => onMobileClose?.()} className={navLinkClass}>
                        <div className="relative flex-shrink-0">
                          <Icon size={16} />
                          {badge > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-red-500 flex items-center justify-center text-[8px] font-bold text-white leading-none">
                              {badge > 9 ? '9+' : badge}
                            </span>
                          )}
                        </div>
                        {expanded && (
                          <span className="flex-1">{label}</span>
                        )}
                        {expanded && badge > 0 && (
                          <span className="ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400">
                            {badge}
                          </span>
                        )}
                      </NavLink>
                    )
                  })}
                  {/* Plugins du groupe activés */}
                  {extraPlugins.map(({ to, icon: Icon, label }) => (
                    <NavLink key={to} to={to} onClick={() => onMobileClose?.()} className={navLinkClass}>
                      <Icon size={16} className="flex-shrink-0 text-harmony-400/70" />
                      {expanded && <span className="text-harmony-300/80">{label}</span>}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {/* Plugins sans groupe assigné */}
        {PLUGIN_NAV.filter(p => !p.group && isEnabled(p.pluginId) && canOpen(user, p.to)).map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} onClick={() => onMobileClose?.()} className={navLinkClass}>
            <Icon size={16} className="flex-shrink-0 text-harmony-400/70" />
            {expanded && <span className="text-harmony-300/80">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* User + logout */}
      {user && (
        <div className="px-2 pb-2" style={{ borderTop: '1px solid #2a2a4a' }}>
          {expanded ? (
            <div className="flex items-center gap-2 px-2 py-2">
              <div className="w-6 h-6 rounded-full bg-harmony-600 flex items-center justify-center flex-shrink-0">
                <span className="text-[10px] text-white font-bold">{user.username[0].toUpperCase()}</span>
              </div>
              <span className="text-xs text-gray-400 flex-1 truncate">{user.username}</span>
              <button onClick={handleLogout} title="Déconnexion" className="text-gray-600 hover:text-red-400 transition-colors">
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <button onClick={handleLogout} title="Déconnexion"
              className="w-full flex items-center justify-center py-2 text-gray-600 hover:text-red-400 transition-colors">
              <LogOut size={16} />
            </button>
          )}
        </div>
      )}

      {/* Theme Toggle */}
      {expanded && (
        <div className="px-2 py-1 flex items-center justify-end" style={{ borderTop: '1px solid #2a2a4a' }}>
          <ThemeToggle />
        </div>
      )}

      {/* Collapse button (desktop) */}
      <button onClick={toggleSidebar}
        className="hidden md:flex items-center justify-center p-3 text-gray-500 hover:text-gray-300"
        style={{ borderTop: '1px solid #2a2a4a' }}>
        {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </aside>
  )
}
