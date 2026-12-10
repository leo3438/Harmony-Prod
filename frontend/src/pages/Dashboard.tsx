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
import { listTickets } from '../api/zammad'
import type { ZammadTicket } from '../api/zammad'
import { getClusterHealth } from '../api/healthScore'
import type { ClusterHealth } from '../api/healthScore'
import { HealthScoreBadge } from '../components/dashboard/HealthScoreBadge'
import { SysadminWidget } from '../components/dashboard/SysadminWidget'

const DEMO_ALERTS = [
  { id: 1, msg: 'CPU pve02 > 90%', severity: 'critical', time: 'Il y a 5 min' },
  { id: 2, msg: 'Disque /var/log presque plein', severity: 'warning', time: 'Il y a 12 min' },
  { id: 3, msg: 'VM 103 mémoire > 85%', severity: 'warning', time: 'Il y a 1 h' },
]

// Données de démo pour les métriques
function demoMetrics(count = 60, base = 30, noise = 20): MetricPoint[] {
  const now = Date.now()
  return Array.from({ length: count }, (_, i) => ({
    ts: now - (count - i) * 15_000,
    v: Math.max(0, Math.min(100, base + (Math.random() - 0.5) * noise * 2)),
  }))
}

export default function Dashboard() {
  const { clusters, loading: clustersLoading, reload } = useClusters()
  const { selectedCluster, setSelectedCluster, setClusters } = useAppStore()
  const { data: liveMetrics, connected: liveConnected } = useLiveMetrics()
  const [vms, setVms] = useState<Vm[]>([])
  const [vmsLoading, setVmsLoading] = useState(false)
  const [cpuSeries, setCpuSeries] = useState<MetricPoint[]>(demoMetrics(60, 35))
  const [memSeries, setMemSeries] = useState<MetricPoint[]>(demoMetrics(60, 55))
  const [netinSeries, setNetinSeries] = useState<MetricPoint[]>(demoMetrics(60, 20, 15))
  const [zammadTickets, setZammadTickets] = useState<ZammadTicket[]>([])
  const [clusterHealth, setClusterHealth] = useState<ClusterHealth | null>(null)

  useEffect(() => { setClusters(clusters) }, [clusters, setClusters])

  useEffect(() => {
    listTickets().then(t => setZammadTickets(t)).catch(() => {})
  }, [])

  const activeCluster = selectedCluster ?? clusters[0]?.id

  useEffect(() => {
    if (!activeCluster) return
    getClusterHealth(activeCluster)
      .then(data => setClusterHealth(data))
      .catch(() => {})
  }, [activeCluster])

  useEffect(() => {
    if (!activeCluster) return
    setVmsLoading(true)
    getClusterVms(activeCluster)
      .then(data => {
        setVms(data)
        // Démo VMs si pas de données réelles
        if (!data.length) setVms(DEMO_VMS(activeCluster))
      })
      .catch(() => setVms(DEMO_VMS(activeCluster)))
      .finally(() => setVmsLoading(false))

    getNodeMetrics(activeCluster, 60)
      .then(data => {
        const nodes = Object.values(data)
        if (nodes.length > 0) {
          setCpuSeries(nodes[0].cpu ?? demoMetrics(60, 35))
          setMemSeries(nodes[0].mem ?? demoMetrics(60, 55))
          setNetinSeries(nodes[0].netin ?? demoMetrics(60, 20))
        }
      })
      .catch(() => {})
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
          {clustersLoading ? (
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
                <p className="text-xs text-gray-600">Chargement…</p>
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
              {DEMO_ALERTS.map(a => (
                <div key={a.id} className="space-y-0.5">
                  <p className={`text-xs ${a.severity === 'critical' ? 'text-red-400' : 'text-yellow-400'}`}>{a.msg}</p>
                  <p className="text-[10px] text-gray-600">{a.time}</p>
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
              <NavLink to="/provision" className="flex items-center gap-2 text-xs text-gray-300 hover:text-harmony-400 transition-colors p-1.5 rounded hover:bg-white/5">
                <Server size={12} /> Provisionner
              </NavLink>
            </div>

            {/* Sysadmin */}
            <div className="sm:col-span-2 lg:col-span-1">
              <SysadminWidget />
            </div>

            {/* Tickets Zammad */}
            <div className="card space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <MessageSquare size={14} className="text-blue-400" />
                <span className="text-xs font-semibold text-white">Tickets ouverts</span>
              </div>
              {zammadTickets.slice(0, 5).map(t => (
                <div key={t.id} className="flex items-center justify-between">
                  <span className="text-xs text-gray-400 truncate flex-1">#{t.number} {t.title}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ml-2 ${t.state === 'open' ? 'bg-red-900/40 text-red-300' : 'bg-gray-800 text-gray-500'}`}>{t.state}</span>
                </div>
              ))}
              {zammadTickets.length === 0 && <p className="text-xs text-gray-600">Aucun ticket ouvert</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

function DEMO_VMS(clusterId: string): Vm[] {
  return [
    { vmid: 100, name: 'nginx-prod',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: clusterId, cpu: 0.12, maxcpu: 4,  mem: 512e6,  maxmem: 2e9,  disk: 10e9, maxdisk: 50e9, uptime: 86400*3, tags: 'web,prod' },
    { vmid: 101, name: 'postgres-db',   type: 'qemu', status: 'running', node: 'pve01', cluster_id: clusterId, cpu: 0.45, maxcpu: 8,  mem: 4e9,    maxmem: 16e9, disk: 80e9, maxdisk: 200e9, uptime: 86400*14 },
    { vmid: 102, name: 'k8s-master',    type: 'qemu', status: 'running', node: 'pve02', cluster_id: clusterId, cpu: 0.22, maxcpu: 4,  mem: 2e9,    maxmem: 8e9,  disk: 30e9, maxdisk: 100e9, uptime: 86400*7 },
    { vmid: 103, name: 'k8s-worker-01', type: 'qemu', status: 'running', node: 'pve02', cluster_id: clusterId, cpu: 0.67, maxcpu: 16, mem: 12e9,   maxmem: 32e9, disk: 50e9, maxdisk: 200e9, uptime: 86400*7 },
    { vmid: 200, name: 'nginx-ct',      type: 'lxc',  status: 'running', node: 'pve01', cluster_id: clusterId, cpu: 0.05, maxcpu: 2,  mem: 256e6,  maxmem: 512e6, disk: 5e9, maxdisk: 20e9, uptime: 86400*2 },
    { vmid: 201, name: 'backup-agent',  type: 'lxc',  status: 'stopped', node: 'pve03', cluster_id: clusterId, cpu: 0,    maxcpu: 1,  mem: 0,      maxmem: 512e6, disk: 2e9, maxdisk: 10e9, uptime: 0 },
  ]
}
