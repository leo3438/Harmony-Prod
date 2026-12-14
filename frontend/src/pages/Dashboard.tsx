import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { ClusterCard } from '../components/dashboard/ClusterCard'
import { MetricsChart } from '../components/dashboard/MetricsChart'
import { VMTable } from '../components/dashboard/VMTable'
import { LiveMetricsBar } from '../components/dashboard/LiveMetricsBar'
import { useClusters } from '../hooks/useClusters'
import { useLiveMetrics } from '../hooks/useLiveMetrics'
import { useAppStore } from '../store/appStore'
import { getClusterVms, getNodeMetrics } from '../api/clusters'
import type { Vm, MetricPoint } from '../api/types'
import { NavLink } from 'react-router-dom'
import { CalendarClock, Terminal as TerminalIcon, Server, AlertTriangle, Cpu, MemoryStick, MessageSquare, Activity } from 'lucide-react'
import { listEvents } from '../api/alerts'
import type { AlertEvent } from '../api/alerts'
import { listTickets } from '../api/zammad'
import { isAxiosError } from 'axios'
import { errorMessage } from '../api/errors'
import type { ZammadTicket } from '../api/zammad'
import { getClusterHealth } from '../api/healthScore'
import type { ClusterHealth } from '../api/healthScore'
import { HealthScoreBadge } from '../components/dashboard/HealthScoreBadge'
import { SysadminWidget } from '../components/dashboard/SysadminWidget'

export default function Dashboard() {
  const { clusters, loading: clustersLoading, reload } = useClusters()
  const { selectedCluster, setSelectedCluster, addToast } = useAppStore()
  const { data: liveMetrics, connected: liveConnected } = useLiveMetrics()
  const [vms, setVms] = useState<Vm[]>([])
  const [vmsLoading, setVmsLoading] = useState(false)
  const [cpuSeries, setCpuSeries] = useState<MetricPoint[]>([])
  const [memSeries, setMemSeries] = useState<MetricPoint[]>([])
  const [netinSeries, setNetinSeries] = useState<MetricPoint[]>([])
  // null: Zammad not set up, the widget is hidden
  const [zammadTickets, setZammadTickets] = useState<ZammadTicket[] | null>(null)
  const [ticketsError, setTicketsError] = useState<string | null>(null)
  const [alerts, setAlerts] = useState<AlertEvent[] | null>([])
  const [clusterHealth, setClusterHealth] = useState<ClusterHealth | null>(null)

  useEffect(() => {
    listEvents('active').then(setAlerts).catch(() => setAlerts(null))
    listTickets().then(setZammadTickets).catch(e => {
      if (!isAxiosError(e) || e.response?.status !== 503) setTicketsError(errorMessage(e))
    })
  }, [])

  const activeCluster = selectedCluster ?? clusters[0]?.id

  useEffect(() => {
    if (!activeCluster) return
    getClusterHealth(activeCluster)
      .then(setClusterHealth)
      .catch(() => setClusterHealth(null))
  }, [activeCluster])

  useEffect(() => {
    if (!activeCluster) return
    setVmsLoading(true)
    getClusterVms(activeCluster)
      .then(setVms)
      .catch(() => { setVms([]); addToast('Impossible de charger les VM', 'error') })
      .finally(() => setVmsLoading(false))

    getNodeMetrics(activeCluster, 60)
      .then(data => {
        const nodes = Object.values(data)
        setCpuSeries(nodes[0]?.cpu ?? [])
        setMemSeries(nodes[0]?.mem ?? [])
        setNetinSeries(nodes[0]?.netin ?? [])
      })
      .catch(() => { setCpuSeries([]); setMemSeries([]); setNetinSeries([]) })
  }, [activeCluster])

  return (
    <div className="flex flex-col h-full">
      <Header
        title="Dashboard"
        onRefresh={reload}
        loading={clustersLoading}
      />

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Live Metrics Bar */}
        <LiveMetricsBar data={liveMetrics} connected={liveConnected} />

        {/* Clusters */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            Clusters Proxmox
          </h2>
          {clustersLoading && clusters.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1,2,3].map(i => <div key={i} className="card animate-pulse h-24" />)}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {clusters.map(c => (
                <ClusterCard
                  key={c.id}
                  cluster={c}
                  selected={c.id === (selectedCluster ?? clusters[0]?.id)}
                  onClick={() => setSelectedCluster(c.id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Métriques */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            Métriques temps réel — {clusters.find(c => c.id === activeCluster)?.name ?? '…'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MetricsChart data={cpuSeries}  label="CPU %"     color="#6366f1" />
            <MetricsChart data={memSeries}  label="RAM %"     color="#3b82f6" />
            <MetricsChart data={netinSeries} label="Réseau rx" color="#10b981" unit=" B/s" domain={[0, 100]} />
          </div>
        </section>

        {/* VMs */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            VMs & Containers
          </h2>
          <VMTable vms={vms} loading={vmsLoading} />
        </section>

        {/* Widgets rapides */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            Widgets rapides
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Santé du cluster */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <Activity size={14} className="text-harmony-400" />
                <span className="text-xs font-semibold text-white">Santé du cluster</span>
              </div>
              {clusterHealth ? (
                <>
                  <div className="flex items-center gap-3 py-1">
                    <HealthScoreBadge score={clusterHealth.cluster_score} size="md" />
                    <div>
                      <p className="text-xs text-gray-400">Score global</p>
                      <p className="text-sm font-semibold text-white">{clusterHealth.cluster_score}/100</p>
                    </div>
                  </div>
                  <div className="space-y-1 mt-1">
                    <p className="text-[10px] text-gray-600 uppercase tracking-wider">VMs en mauvaise santé</p>
                    {[...clusterHealth.vms]
                      .sort((a, b) => a.score - b.score)
                      .slice(0, 3)
                      .map(vm => (
                        <div key={vm.vmid} className="flex items-center justify-between">
                          <span className="text-xs text-gray-400 truncate flex-1">{vm.name}</span>
                          <HealthScoreBadge score={vm.score} size="sm" />
                        </div>
                      ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-gray-600">Score indisponible</p>
              )}
            </div>

            {/* Top CPU */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <Cpu size={14} className="text-harmony-400" />
                <span className="text-xs font-semibold text-white">Top CPU</span>
              </div>
              {[...vms].sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0)).slice(0, 5).map(v => (
                <div key={v.vmid} className="flex items-center justify-between">
                  <span className="text-xs text-gray-400 truncate flex-1">{v.name}</span>
                  <span className="text-xs font-mono text-gray-200 ml-2">{((v.cpu ?? 0) * 100).toFixed(0)}%</span>
                </div>
              ))}
              {vms.length === 0 && <p className="text-xs text-gray-600">Aucune VM</p>}
            </div>

            {/* Top RAM */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <MemoryStick size={14} className="text-blue-400" />
                <span className="text-xs font-semibold text-white">Top RAM</span>
              </div>
              {[...vms].sort((a, b) => (b.mem ?? 0) / (b.maxmem || 1) - (a.mem ?? 0) / (a.maxmem || 1)).slice(0, 5).map(v => (
                <div key={v.vmid} className="flex items-center justify-between">
                  <span className="text-xs text-gray-400 truncate flex-1">{v.name}</span>
                  <span className="text-xs font-mono text-gray-200 ml-2">{v.maxmem ? (((v.mem ?? 0) / v.maxmem) * 100).toFixed(0) : 0}%</span>
                </div>
              ))}
              {vms.length === 0 && <p className="text-xs text-gray-600">Aucune VM</p>}
            </div>

            {/* Alertes récentes */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle size={14} className="text-yellow-400" />
                <span className="text-xs font-semibold text-white">Alertes récentes</span>
              </div>
              {alerts === null && <p className="text-xs text-red-400">Alertes indisponibles</p>}
              {alerts?.length === 0 && <p className="text-xs text-gray-600">Aucune alerte</p>}
              {alerts?.slice(0, 5).map(a => (
                <div key={a.id} className="space-y-0.5">
                  <p className={`text-xs ${a.severity === 'critical' ? 'text-red-400' : 'text-yellow-400'}`}>{a.rule_name} — {a.node}</p>
                  <p className="text-[10px] text-gray-600">{new Date(a.fired_at).toLocaleString('fr-FR')}</p>
                </div>
              ))}
            </div>

            {/* Actions rapides */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <Server size={14} className="text-emerald-400" />
                <span className="text-xs font-semibold text-white">Actions rapides</span>
              </div>
              <NavLink to="/scheduler" className="flex items-center gap-2 text-xs text-gray-300 hover:text-harmony-400 transition-colors p-1.5 rounded hover:bg-white/5">
                <CalendarClock size={12} /> Planificateur
              </NavLink>
              <NavLink to="/terminal" className="flex items-center gap-2 text-xs text-gray-300 hover:text-harmony-400 transition-colors p-1.5 rounded hover:bg-white/5">
                <TerminalIcon size={12} /> Terminal
              </NavLink>
              <NavLink to="/create-vm" className="flex items-center gap-2 text-xs text-gray-300 hover:text-harmony-400 transition-colors p-1.5 rounded hover:bg-white/5">
                <Server size={12} /> Provisionner
              </NavLink>
            </div>

            {/* Sysadmin */}
            <div className="sm:col-span-2 lg:col-span-1">
              <SysadminWidget />
            </div>

            {/* Tickets Zammad */}
            {(zammadTickets || ticketsError) && (
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <MessageSquare size={14} className="text-blue-400" />
                <span className="text-xs font-semibold text-white">Tickets ouverts</span>
              </div>
              {ticketsError && <p className="text-xs text-red-400">Tickets illisibles : {ticketsError}</p>}
              {zammadTickets?.slice(0, 5).map(t => (
                <div key={t.id} className="flex items-center justify-between">
                  <span className="text-xs text-gray-400 truncate flex-1">#{t.number} {t.title}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ml-2 ${t.state === 'open' ? 'bg-red-900/40 text-red-300' : 'bg-gray-800 text-gray-500'}`}>{t.state}</span>
                </div>
              ))}
              {zammadTickets?.length === 0 && <p className="text-xs text-gray-600">Aucun ticket ouvert</p>}
            </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
