import type { LucideIcon } from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Network, Server, ArrowRightLeft,
  Settings, ChevronLeft, ChevronRight, Cpu, Bell, Database, ScrollText, Activity,
  Shield, Users, CalendarClock, FileText, LogOut, PlusSquare, Globe2, Shuffle,
  Layers2, HardDrive, TrendingUp, X,
  Zap, Layers, MonitorPlay, Package, BookOpen, BarChart2,
  HeartPulse, MessageSquare, Boxes, Map, DollarSign, Key, Terminal as TerminalIcon2, Wand2,
  Search as SearchIcon, FileCode, Lock, Wrench, Wifi, Ticket, ShieldCheck, CalendarDays, Clock,
  Ban, Code2, Bot, RefreshCw, Columns
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { logout } from '../../api/auth'
import { ThemeToggle } from '../ui/ThemeToggle'
import { usePlugins } from '../../hooks/usePlugins'
import clsx from 'clsx'

// Pages core — toujours visibles
const CORE_NAV = [
  { to: '/',                    icon: LayoutDashboard, label: 'Dashboard'           },
  { to: '/add-cluster',         icon: PlusSquare,      label: 'Ajouter hyperviseur' },
  { to: '/hypervisor-overview', icon: Globe2,          label: 'Multi-hyperviseur'   },
  { to: '/topology',            icon: Network,         label: 'Topologie'           },
  { to: '/vms',                 icon: Server,          label: 'VMs & LXC'           },
  { to: '/nodes',               icon: Cpu,             label: 'Noeuds'              },
  { to: '/alerts',              icon: Bell,            label: 'Alertes'             },
  { to: '/storage',             icon: Database,        label: 'Stockage'            },
  { to: '/tasks',               icon: ScrollText,      label: 'Logs'                },
  { to: '/migration',           icon: ArrowRightLeft,  label: 'Migration'           },
  { to: '/cross-migration',     icon: Shuffle,         label: 'Migr. inter-HV'      },
  { to: '/ceph',                icon: Layers2,         label: 'Ceph'                },
  { to: '/zfs',                 icon: HardDrive,       label: 'ZFS'                 },
  { to: '/capacity',            icon: TrendingUp,      label: 'Capacité'            },
  { to: '/event-webhooks',      icon: Bell,            label: 'Webhooks events'     },
  { to: '/vnc',                 icon: MonitorPlay,     label: 'Console VNC'         },
  { to: '/live-migration',      icon: Zap,             label: 'Migration live'      },
  { to: '/backup-history',      icon: BookOpen,        label: 'Historique backup'   },
  { to: '/marketplace',         icon: Package,         label: 'Plugins'             },
  { to: '/firewall',            icon: Shield,          label: 'Firewall'            },
  { to: '/users',               icon: Users,           label: 'Utilisateurs'        },
  { to: '/scheduler',           icon: CalendarClock,   label: 'Planificateur'       },
  { to: '/audit',               icon: FileText,        label: 'Audit'               },
  { to: '/prometheus',          icon: Activity,        label: 'Prometheus'          },
  { to: '/settings',            icon: Settings,        label: 'Paramètres'          },
  // Phase 3 core
  { to: '/node-health',         icon: HeartPulse,      label: 'Santé noeuds'        },
  { to: '/notifications',       icon: MessageSquare,   label: 'Notifications'       },
  { to: '/costs',               icon: DollarSign,      label: 'Coûts'               },
  { to: '/api-keys',            icon: Key,             label: 'API Keys & RBAC'     },
  { to: '/logs',                icon: TerminalIcon2,   label: 'Journal live'        },
  { to: '/create-vm',           icon: Wand2,           label: 'Créer VM'            },
  // Phase 4 core
  { to: '/inventory',           icon: SearchIcon,      label: 'Inventaire services' },
  { to: '/postinstall',         icon: FileCode,        label: 'Scripts post-install'},
  // Phase 5 core
  { to: '/credentials',         icon: Lock,            label: 'Coffre-fort'         },
  { to: '/maintenance',         icon: Wrench,          label: 'Maintenance'         },
  // Phase 6 core
  { to: '/totp-setup',          icon: ShieldCheck,     label: 'Sécurité 2FA'        },
  { to: '/backup-calendar',     icon: CalendarDays,    label: 'Backup Calendar'     },
  { to: '/timeline',            icon: Clock,           label: 'Timeline'            },
  // Phase 7 core
  { to: '/change-freeze',       icon: Ban,             label: 'Change Freeze'       },
  { to: '/terraform',           icon: Code2,           label: 'Terraform'           },
  { to: '/vm-yaml',             icon: FileCode,        label: 'VM YAML'             },
  { to: '/oidc-settings',       icon: Key,             label: 'SSO / OIDC'          },
  // Phase 8 core
  { to: '/assistant',           icon: Bot,             label: 'Assistant IA'        },
  { to: '/rolling-update',      icon: RefreshCw,       label: 'Rolling Update'      },
  { to: '/multi-terminal',      icon: Columns,         label: 'Multi-Terminal'      },
]

// Pages plugins — visibles seulement si le plugin est activé
type PluginNavItem = { to: string; icon: LucideIcon; label: string; pluginId: string }
const PLUGIN_NAV: PluginNavItem[] = [
  { to: '/kb',         icon: BookOpen, label: 'Base de connaissances', pluginId: 'plugin-knowledge-base' },
  { to: '/zammad',     icon: Ticket, label: 'Zammad',          pluginId: 'plugin-zammad'     },
  { to: '/wireguard',  icon: Wifi,   label: 'WireGuard',       pluginId: 'plugin-wireguard'  },
  { to: '/ansible',    icon: Zap,    label: 'Ansible',         pluginId: 'plugin-ansible'    },
  { to: '/kubernetes', icon: Boxes,  label: 'Kubernetes',      pluginId: 'plugin-kubernetes' },
  { to: '/gpu',        icon: Cpu,    label: 'GPU Passthrough', pluginId: 'plugin-gpu'        },
  { to: '/sdn',        icon: Layers, label: 'SDN / VLAN',      pluginId: 'plugin-sdn'        },
  { to: '/ipam',       icon: Map,    label: 'IPAM',            pluginId: 'plugin-ipam'       },
  { to: '/reports',    icon: BarChart2, label: 'Rapports',     pluginId: 'plugin-reports'    },
]

interface SidebarProps {
  onMobileClose?: () => void
  isMobileOpen?: boolean
}

export function Sidebar({ onMobileClose, isMobileOpen }: SidebarProps) {
  const { sidebarOpen, toggleSidebar } = useAppStore()
  const { user, clearAuth } = useAuthStore(s => ({ user: s.user, clearAuth: s.clearAuth }))
  const navigate = useNavigate()
  const { isEnabled } = usePlugins()

  const handleLogout = async () => {
    try { await logout() } catch { /* ignore */ }
    clearAuth()
    navigate('/login')
  }

  return (
    <aside
      className={clsx(
        'flex flex-col border-r transition-all duration-200 h-full',
        // Sur md+ : largeur selon sidebarOpen ; sur mobile : toujours pleine largeur sidebar
        'md:' + (sidebarOpen ? 'w-52' : 'w-14'),
        isMobileOpen ? 'w-52' : ''
      )}
      style={{ backgroundColor: '#0d0d18', borderColor: '#2a2a4a' }}
    >
      {/* Logo + bouton fermer mobile */}
      <div className="flex items-center gap-2 px-3 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="w-8 h-8 rounded-lg bg-armony-500 flex items-center justify-center flex-shrink-0">
          <span className="text-white text-xs font-bold">AP</span>
        </div>
        {(sidebarOpen || isMobileOpen) && (
          <span className="font-semibold text-white text-sm leading-tight flex-1">
            Armony<span className="text-armony-400">Prox</span>
          </span>
        )}
        {/* Bouton X sur mobile */}
        {isMobileOpen && onMobileClose && (
          <button
            onClick={onMobileClose}
            className="md:hidden text-gray-500 hover:text-gray-200 transition-colors ml-auto"
            aria-label="Fermer le menu"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 space-y-0.5 px-2 overflow-y-auto">
        {/* Pages core */}
        {CORE_NAV.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={() => onMobileClose?.()}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 px-2 py-2 rounded-lg text-sm transition-colors',
                isActive
                  ? 'bg-armony-500/20 text-armony-400'
                  : 'text-gray-400 hover:bg-[#1a1a2e] hover:text-gray-200'
              )
            }
          >
            <Icon size={18} className="flex-shrink-0" />
            {(sidebarOpen || isMobileOpen) && <span>{label}</span>}
          </NavLink>
        ))}
        {/* Pages plugins — conditionnelles */}
        {PLUGIN_NAV.filter(({ pluginId }) => isEnabled(pluginId)).map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={false}
            onClick={() => onMobileClose?.()}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 px-2 py-2 rounded-lg text-sm transition-colors',
                isActive
                  ? 'bg-armony-500/20 text-armony-400'
                  : 'text-gray-400 hover:bg-[#1a1a2e] hover:text-gray-200'
              )
            }
          >
            <Icon size={18} className="flex-shrink-0" />
            {(sidebarOpen || isMobileOpen) && <span>{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* User + logout */}
      {user && (
        <div className="px-2 pb-2" style={{ borderTop: '1px solid #2a2a4a' }}>
          {(sidebarOpen || isMobileOpen) ? (
            <div className="flex items-center gap-2 px-2 py-2">
              <div className="w-6 h-6 rounded-full bg-armony-600 flex items-center justify-center flex-shrink-0">
                <span className="text-[10px] text-white font-bold">{user.username[0].toUpperCase()}</span>
              </div>
              <span className="text-xs text-gray-400 flex-1 truncate">{user.username}</span>
              <button onClick={handleLogout} title="Déconnexion"
                      className="text-gray-600 hover:text-red-400 transition-colors">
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
      {(sidebarOpen || isMobileOpen) && (
        <div className="px-2 py-1 flex items-center justify-end" style={{ borderTop: '1px solid #2a2a4a' }}>
          <ThemeToggle />
        </div>
      )}

      {/* Collapse button (desktop only) */}
      <button
        onClick={toggleSidebar}
        className="hidden md:flex items-center justify-center p-3 text-gray-500 hover:text-gray-300"
        style={{ borderTop: '1px solid #2a2a4a' }}
      >
        {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </aside>
  )
}
