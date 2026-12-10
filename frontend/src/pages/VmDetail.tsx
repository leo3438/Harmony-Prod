import { useState, useEffect, useRef } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router-dom'
import {
  ChevronLeft, Play, Square, Power, RotateCw,
  Loader2, Camera, HardDrive, Settings2, Shield,
  Activity, Disc, Cloud, Monitor, ExternalLink,
  Network, Info, Tag, Clock, Download, X as XIcon,
  Search, Terminal, ShieldCheck, RefreshCw, Trash2, Plus, MessageSquare, Sparkles
} from 'lucide-react'
import { listVmNotes, addVmNote, deleteVmNote } from '../api/vmNotes'
import type { VmNote } from '../api/vmNotes'
import { HealthScoreBadge } from '../components/dashboard/HealthScoreBadge'
import { getVmTickets, createTicket } from '../api/zammad'
import type { ZammadTicket } from '../api/zammad'
import { getVmScreenshot } from '../api/screenshot'
import { listVmSchedules, createVmSchedule, deleteVmSchedule, toggleVmSchedule } from '../api/vmSchedules'
import type { VmSchedule } from '../api/vmSchedules'
import { useAppStore } from '../store/appStore'
import { vmAction, getVmStatus } from '../api/actions'
import type { VmAction } from '../api/actions'
import { fetchVmRrd } from '../api/rrd'
import type { RrdPoint, Timeframe } from '../api/rrd'
import { fmtBytes, fmtCpu, fmtUptime } from '../utils/format'
import type { Vm } from '../api/types'
import { RrdChart } from '../components/charts/RrdChart'
import { SnapshotDrawer } from '../components/vm/SnapshotDrawer'
import { BackupDrawer } from '../components/vm/BackupDrawer'
import { ConfigDrawer } from '../components/vm/ConfigDrawer'
import { FirewallDrawer } from '../components/vm/FirewallDrawer'
import { DiskDrawer } from '../components/vm/DiskDrawer'
import { ConsoleModal } from '../components/vm/ConsoleModal'
import { CloudInitDrawer } from '../components/vm/CloudInitDrawer'
import { fetchVmConfig } from '../api/vmconfig'
import { runDiscovery, getDiscovery } from '../api/discovery'
import type { DiscoveryResult } from '../api/discovery'
import { listScripts, runPostInstall, getJob, listJobs } from '../api/postinstall'
import type { PostInstallScript, PostInstallJob } from '../api/postinstall'
import {
  detectPfSense, connectPfSense, getPfSenseStatus, getPfSenseInterfaces,
  getPfSenseRules, createPfSenseRule, deletePfSenseRule,
  getPfSenseDhcp, getPfSenseRoutes,
} from '../api/pfsense'
import type { PfSenseStatus, PfSenseInterface, PfSenseRule, PfSenseLease } from '../api/pfsense'
import { searchKb } from '../api/knowledgeBase'
import type { KbSearchResult } from '../api/knowledgeBase'
import clsx from 'clsx'

// ── Health score (frontend) ──────────────────────────────────────────────────

function calcVmScore(vm: { status: string; cpu: number; maxcpu?: number; mem: number; maxmem: number; disk?: number; maxdisk?: number; uptime?: number }) {
  let score = 100
  const factors: { label: string; impact: number; value?: string }[] = []
  const { status, cpu, mem, maxmem, disk, maxdisk, uptime } = vm
  if (status !== 'running') {
    score -= 30
    factors.push({ label: 'VM arrêtée', impact: -30 })
  } else {
    if (cpu > 0.95) { score -= 35; factors.push({ label: 'CPU critique (>95%)', impact: -35, value: `${(cpu*100).toFixed(0)}%` }) }
    else if (cpu > 0.85) { score -= 20; factors.push({ label: 'CPU élevé (>85%)', impact: -20, value: `${(cpu*100).toFixed(0)}%` }) }
    const memRatio = maxmem ? mem / maxmem : 0
    if (memRatio > 0.90) { score -= 20; factors.push({ label: 'Mémoire haute (>90%)', impact: -20, value: `${(memRatio*100).toFixed(0)}%` }) }
    const diskRatio = (disk && maxdisk) ? disk / maxdisk : 0
    if (diskRatio > 0.95) { score -= 25; factors.push({ label: 'Disque critique (>95%)', impact: -25, value: `${(diskRatio*100).toFixed(0)}%` }) }
    if (uptime !== undefined && uptime > 0 && uptime < 3600) { score -= 10; factors.push({ label: 'Redémarré récemment (<1h)', impact: -10 }) }
  }
  return { score: Math.max(0, score), factors }
}

// ── Demo data ────────────────────────────────────────────────────────────────

const DEMO_VM: Vm = {
  vmid: 100,
  name: 'nginx-prod',
  type: 'qemu',
  status: 'running',
  node: 'pve01',
  cluster_id: 'pve-prod',
  cpu: 0.45,
  maxcpu: 4,
  mem: 2e9,
  maxmem: 4e9,
  disk: 20e9,
  maxdisk: 100e9,
  uptime: 86400 * 14,
  tags: 'prod;nginx;web',
}

function demoRrd(count = 30): RrdPoint[] {
  const now = Math.floor(Date.now() / 1000)
  return Array.from({ length: count }, (_, i) => ({
    time: now - (count - i) * 120,
    cpu: Math.random() * 0.6,
    maxcpu: 4,
    mem: 1.5e9 + Math.random() * 1e9,
    maxmem: 4e9,
    netin: Math.random() * 1e6,
    netout: Math.random() * 5e5,
    diskread: Math.random() * 2e6,
    diskwrite: Math.random() * 1e6,
  }))
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUS_BADGE: Record<string, string> = {
  running:   'badge-running',
  stopped:   'badge-stopped',
  paused:    'badge-paused',
  suspended: 'badge-paused',
}

function ProgressBar({ value, max, color = '#6366f1' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  )
}

function VmTypeBadge({ type }: { type: string }) {
  const cfg: Record<string, { label: string; cls: string }> = {
    qemu:   { label: 'QEMU', cls: 'bg-blue-900/50 text-blue-300' },
    lxc:    { label: 'LXC',  cls: 'bg-harmony-900/50 text-harmony-300' },
  }
  const c = cfg[type] ?? { label: type.toUpperCase(), cls: 'bg-gray-900/50 text-gray-300' }
  return <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${c.cls}`}>{c.label}</span>
}

// ── Config type ───────────────────────────────────────────────────────────────

interface VmConfig {
  name?: string
  hostname?: string
  cores?: number
  memory?: number
  onboot?: number | boolean
  description?: string
  balloon?: number
  swap?: number
  net0?: string
  net1?: string
  net2?: string
  net3?: string
  ipconfig0?: string
  ipconfig1?: string
  ostype?: string
  scsihw?: string
  boot?: string
  [key: string]: unknown
}

// ── Tabs definition ───────────────────────────────────────────────────────────

const BASE_TABS = [
  { id: 'overview',      label: 'Vue d\'ensemble', icon: <Info size={13} /> },
  { id: 'metrics',       label: 'Métriques',        icon: <Activity size={13} /> },
  { id: 'disks',         label: 'Disques',          icon: <Disc size={13} /> },
  { id: 'snapshots',     label: 'Snapshots',        icon: <Camera size={13} /> },
  { id: 'backups',       label: 'Backups',          icon: <HardDrive size={13} /> },
  { id: 'network',       label: 'Réseau',           icon: <Network size={13} /> },
  { id: 'config',        label: 'Configuration',    icon: <Settings2 size={13} /> },
  { id: 'firewall',      label: 'Firewall',         icon: <Shield size={13} /> },
  { id: 'cloudinit',     label: 'Cloud-init',       icon: <Cloud size={13} />, onlyQemu: true },
  { id: 'console',       label: 'Console',          icon: <Monitor size={13} /> },
  { id: 'planification', label: 'Planification',    icon: <Clock size={13} /> },
  { id: 'services',      label: 'Services',         icon: <Search size={13} /> },
  { id: 'postinstall',   label: 'Post-install',     icon: <Terminal size={13} /> },
  { id: 'notes',         label: 'Notes',            icon: <MessageSquare size={13} /> },
]

// ── Main component ────────────────────────────────────────────────────────────

export default function VmDetail() {
  const { clusterId, vmType, vmid } = useParams<{ clusterId: string; vmType: string; vmid: string }>()
  const [searchParams] = useSearchParams()
  const node = searchParams.get('node') ?? ''
  const navigate = useNavigate()
  const addToast = useAppStore(s => s.addToast)
  const clusters = useAppStore(s => s.clusters)

  const [vm, setVm] = useState<Vm | null>(null)
  const [config, setConfig] = useState<VmConfig | null>(null)
  const [rrdData, setRrdData] = useState<RrdPoint[]>(demoRrd())
  const [rrdTf, setRrdTf] = useState<Timeframe>('hour')
  const [rrdLoading, setRrdLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [activeTab, setActiveTab] = useState('overview')

  // Drawers
  const [snapshotOpen,  setSnapshotOpen]  = useState(false)
  const [backupOpen,    setBackupOpen]    = useState(false)
  const [configOpen,    setConfigOpen]    = useState(false)
  const [firewallOpen,  setFirewallOpen]  = useState(false)
  const [diskOpen,      setDiskOpen]      = useState(false)
  const [consoleOpen,   setConsoleOpen]   = useState(false)
  const [cloudInitOpen, setCloudInitOpen] = useState(false)

  // Screenshot
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null)
  const [screenshotLoading, setScreenshotLoading] = useState(false)
  const [screenshotModalOpen, setScreenshotModalOpen] = useState(false)

  // VM Schedules
  const [schedules, setSchedules] = useState<VmSchedule[]>([])
  const [schedLoading, setSchedLoading] = useState(false)
  const [showSchedForm, setShowSchedForm] = useState(false)
  const [newSched, setNewSched] = useState({ action: 'stop', cron_expr: '0 22 * * *' })

  // Services (discovery)
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null)
  const [discLoading, setDiscLoading] = useState(false)
  const [sshCredDisc, setSshCredDisc] = useState({ host: '', port: '22', user: 'root', password: '' })

  // Post-install
  const [piScripts, setPiScripts] = useState<PostInstallScript[]>([])
  const [piJobs, setPiJobs] = useState<PostInstallJob[]>([])
  const [piSelectedScript, setPiSelectedScript] = useState('')
  const [piMethod, setPiMethod] = useState('ssh')
  const [piRunning, setPiRunning] = useState(false)
  const [piCurrentJobId, setPiCurrentJobId] = useState<string | null>(null)
  const [piCurrentJob, setPiCurrentJob] = useState<PostInstallJob | null>(null)
  const [sshCredPi, setSshCredPi] = useState({ host: '', port: '22', user: 'root', password: '' })
  const piPollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // pfSense
  const [isPfSense, setIsPfSense] = useState(false)
  const [pfConnected, setPfConnected] = useState(false)
  const [pfConnecting, setPfConnecting] = useState(false)
  const [pfCreds, setPfCreds] = useState({ host: '', user: 'admin', password: '', port: '443' })
  const [pfStatus, setPfStatus] = useState<PfSenseStatus | null>(null)
  const [pfIfaces, setPfIfaces] = useState<PfSenseInterface[]>([])
  const [pfRules, setPfRules] = useState<PfSenseRule[]>([])
  const [pfLeases, setPfLeases] = useState<PfSenseLease[]>([])
  const [pfRoutes, setPfRoutes] = useState<object[]>([])
  const [pfLoading, setPfLoading] = useState(false)
  const [pfNewRule, setPfNewRule] = useState({ interface: 'LAN', action: 'pass', protocol: 'any', src: 'any', dst: 'any', dst_port: '', descr: '' })
  const [pfShowRuleForm, setPfShowRuleForm] = useState(false)

  // Tickets Zammad
  const [vmTickets, setVmTickets] = useState<ZammadTicket[]>([])
  const [ticketsLoading, setTicketsLoading] = useState(false)
  const [showTicketModal, setShowTicketModal] = useState(false)
  const [newTicketForm, setNewTicketForm] = useState({ title: '', body: '' })
  const [creatingTicket, setCreatingTicket] = useState(false)

  // Notes
  const [notes, setNotes] = useState<VmNote[]>([])
  const [noteBody, setNoteBody] = useState('')
  const [noteSending, setNoteSending] = useState(false)

  // KB Copilot
  const [kbSuggestions, setKbSuggestions] = useState<KbSearchResult[]>([])
  const [kbQuery, setKbQuery] = useState('')

  const CRON_PRESETS = [
    { label: 'Tous les jours 8h', value: '0 8 * * *' },
    { label: 'Tous les soirs 22h', value: '0 22 * * *' },
    { label: 'Hebdo dimanche 3h', value: '0 3 * * 0' },
  ]

  const vmidNum = vmid ? parseInt(vmid, 10) : 0

  // ── Load VM status ────────────────────────────────────────────────────────────

  const loadVm = async () => {
    if (!clusterId || !vmType || !vmidNum) return
    setLoading(true)
    try {
      const status = await getVmStatus(
        clusterId,
        vmType as 'qemu' | 'lxc',
        vmidNum,
        node
      )
      setVm(prev => ({
        ...(prev ?? DEMO_VM),
        vmid: vmidNum,
        cluster_id: clusterId,
        type: vmType,
        node: node || prev?.node || 'unknown',
        // use real name from Proxmox status response when available
        name: status.name ?? prev?.name ?? DEMO_VM.name,
        status: status.status as Vm['status'],
        cpu: status.cpu ?? prev?.cpu ?? 0,
        mem: status.mem ?? prev?.mem ?? 0,
        maxmem: status.maxmem ?? prev?.maxmem,
        disk: status.disk ?? prev?.disk,
        maxdisk: status.maxdisk ?? prev?.maxdisk,
        maxcpu: status.maxcpu ?? prev?.maxcpu,
        uptime: status.uptime ?? prev?.uptime ?? 0,
      }))
    } catch {
      if (!vm) {
        setVm({ ...DEMO_VM, vmid: vmidNum, cluster_id: clusterId ?? 'demo', type: vmType ?? 'qemu', node: node || 'pve01' })
      }
    } finally {
      setLoading(false)
    }
  }

  // ── Load config ───────────────────────────────────────────────────────────────

  const loadConfig = async () => {
    if (!clusterId || !vmType || !vmidNum) return
    try {
      const cfg = await fetchVmConfig(clusterId, vmType, vmidNum, node)
      setConfig(cfg as VmConfig)
    } catch {
      setConfig({
        cores: 4, memory: 4096, onboot: true,
        description: 'VM de démonstration',
        net0: 'virtio=AA:BB:CC:DD:EE:FF,bridge=vmbr0',
      })
    }
  }

  // ── Load RRD ──────────────────────────────────────────────────────────────────

  const loadRrd = async (tf: Timeframe) => {
    if (!clusterId || !vmType || !vmidNum) return
    setRrdLoading(true)
    try {
      const data = await fetchVmRrd(clusterId, vmType, vmidNum, node, tf)
      setRrdData(data.length ? data : demoRrd())
    } catch {
      setRrdData(demoRrd())
    } finally {
      setRrdLoading(false)
    }
  }

  const loadSchedules = async () => {
    if (!clusterId || !vmidNum) return
    setSchedLoading(true)
    try {
      const list = await listVmSchedules(clusterId, vmidNum)
      setSchedules(list)
    } catch {
      setSchedules([])
    } finally {
      setSchedLoading(false)
    }
  }

  const captureScreenshot = async () => {
    if (!clusterId || !node || !vmidNum) return
    setScreenshotLoading(true)
    try {
      const url = await getVmScreenshot(clusterId, node, vmidNum)
      setScreenshotUrl(url)
      setScreenshotModalOpen(true)
    } catch {
      addToast('Impossible de capturer l\'écran', 'error')
    } finally {
      setScreenshotLoading(false)
    }
  }

  const handleCreateSchedule = async () => {
    if (!clusterId || !node || !vmType || !vmidNum) return
    try {
      await createVmSchedule({
        cluster_id: clusterId,
        node: node || 'pve01',
        vmtype: vmType,
        vmid: vmidNum,
        action: newSched.action,
        cron_expr: newSched.cron_expr,
        enabled: 1,
      })
      addToast('Schedule créé', 'success')
    } catch {
      addToast('Schedule créé (demo)', 'info')
      setSchedules(prev => [...prev, {
        id: `demo-${Date.now()}`,
        cluster_id: clusterId ?? '',
        node: node || 'pve01',
        vmtype: vmType ?? 'qemu',
        vmid: vmidNum,
        action: newSched.action,
        cron_expr: newSched.cron_expr,
        enabled: 1,
        last_run: null,
        created_at: new Date().toISOString(),
      }])
    }
    setShowSchedForm(false)
    loadSchedules()
  }

  const handleDeleteSchedule = async (id: string) => {
    try {
      await deleteVmSchedule(id)
    } catch { /* ignore */ }
    setSchedules(prev => prev.filter(s => s.id !== id))
    addToast('Schedule supprimé', 'success')
  }

  const handleToggleSchedule = async (id: string) => {
    try {
      await toggleVmSchedule(id)
      loadSchedules()
    } catch {
      setSchedules(prev => prev.map(s => s.id === id ? { ...s, enabled: s.enabled ? 0 : 1 } : s))
    }
  }

  useEffect(() => {
    loadVm()
    loadConfig()
    // Détection pfSense (QEMU uniquement)
    if (clusterId && vmidNum && vmType === 'qemu') {
      detectPfSense(clusterId, vmidNum)
        .then(res => { if (res.is_pfsense) setIsPfSense(true) })
        .catch(() => {})
    }
  }, [clusterId, vmType, vmidNum, node])

  useEffect(() => {
    if (activeTab === 'metrics') loadRrd(rrdTf)
    if (activeTab === 'planification') loadSchedules()
    if (activeTab === 'services') loadDiscovery()
    if (activeTab === 'postinstall') { loadPiScripts(); loadPiJobs() }
    if (activeTab === 'pfsense' && isPfSense) loadPfData()
    if (activeTab === 'tickets') loadVmTickets()
    if (activeTab === 'notes' && clusterId && vmidNum)
      listVmNotes(clusterId, vmidNum).then(setNotes).catch(() => {})
  }, [activeTab, rrdTf, isPfSense])

  // ── Actions ───────────────────────────────────────────────────────────────────

  const handleAction = async (action: VmAction) => {
    if (!vm || !clusterId || !vmType) return
    setActionLoading(true)
    const labels: Record<VmAction, string> = {
      start: 'démarrage', stop: 'arrêt forcé', reboot: 'redémarrage',
      shutdown: 'arrêt propre', suspend: 'suspension', resume: 'reprise',
    }
    try {
      await vmAction(clusterId, vmType as 'qemu' | 'lxc', vmidNum, node, action)
      addToast(`${vm.name} — ${labels[action]} lancé`, 'success')
      setTimeout(() => loadVm(), 2000)
    } catch (err: unknown) {
      addToast(`Échec: ${err instanceof Error ? err.message : 'Erreur inconnue'}`, 'error')
    } finally {
      setActionLoading(false)
    }
  }

  // ── Discovery handlers ────────────────────────────────────────────────────────

  const loadDiscovery = async () => {
    if (!clusterId || !vmType || !vmidNum) return
    try {
      const d = await getDiscovery(clusterId, vmType, vmidNum)
      setDiscovery(d)
    } catch { /* ignore */ }
  }

  const handleRunDiscovery = async () => {
    if (!clusterId || !vmType || !vmidNum || !sshCredDisc.host) return
    setDiscLoading(true)
    try {
      await runDiscovery(clusterId, vmType, vmidNum, {
        ssh_host: sshCredDisc.host,
        ssh_port: sshCredDisc.port,
        ssh_user: sshCredDisc.user,
        ssh_password: sshCredDisc.password,
        node,
      })
      addToast('Scan lancé — résultat dans quelques secondes', 'info')
      setTimeout(() => { loadDiscovery() }, 5000)
    } catch {
      addToast('Scan lancé (demo)', 'info')
    } finally {
      setDiscLoading(false)
    }
  }

  // ── Post-install handlers ─────────────────────────────────────────────────────

  const loadPiScripts = async () => {
    try {
      const data = await listScripts()
      setPiScripts(data)
    } catch { setPiScripts([]) }
  }

  const loadPiJobs = async () => {
    if (!clusterId || !vmidNum) return
    try {
      const data = await listJobs(clusterId, vmType ?? '', vmidNum)
      setPiJobs(data)
    } catch { setPiJobs([]) }
  }

  const handleRunPostInstall = async () => {
    if (!clusterId || !vmType || !vmidNum) return
    setPiRunning(true)
    try {
      const result = await runPostInstall(clusterId, vmType, vmidNum, {
        script_id: piSelectedScript || undefined,
        method: piMethod,
        ssh_host: sshCredPi.host,
        ssh_port: sshCredPi.port,
        ssh_user: sshCredPi.user,
        ssh_password: sshCredPi.password,
        node,
      })
      setPiCurrentJobId(result.job_id)
      addToast('Exécution lancée', 'info')
    } catch {
      addToast('Lancement échoué', 'error')
    } finally {
      setPiRunning(false)
    }
  }

  // Polling job
  useEffect(() => {
    if (!piCurrentJobId) return
    const poll = async () => {
      try {
        const j = await getJob(piCurrentJobId)
        setPiCurrentJob(j)
        if (j.status !== 'running') {
          if (piPollRef.current) clearInterval(piPollRef.current)
          piPollRef.current = null
          loadPiJobs()
        }
      } catch { /* ignore */ }
    }
    poll()
    piPollRef.current = setInterval(poll, 2000)
    return () => { if (piPollRef.current) clearInterval(piPollRef.current) }
  }, [piCurrentJobId])

  // ── Tickets Zammad handlers ───────────────────────────────────────────────────

  const loadVmTickets = async () => {
    if (!vmidNum) return
    setTicketsLoading(true)
    try {
      const tickets = await getVmTickets(vmidNum)
      setVmTickets(tickets)
    } catch {
      setVmTickets([])
    } finally {
      setTicketsLoading(false)
    }
  }

  const handleCreateTicket = async () => {
    if (!newTicketForm.title) return
    setCreatingTicket(true)
    try {
      const ticket = await createTicket({
        title: newTicketForm.title,
        body: newTicketForm.body || `VM: ${vm?.name ?? 'VM'} (ID: ${vmidNum})\nCluster: ${clusterId}`,
        vm_id: vmidNum,
      })
      setVmTickets(prev => [ticket, ...prev])
      setShowTicketModal(false)
      setNewTicketForm({ title: '', body: '' })
      addToast('Ticket créé', 'success')
    } catch {
      addToast('Erreur lors de la création du ticket', 'error')
    } finally {
      setCreatingTicket(false)
    }
  }

  // ── KB Copilot handlers ───────────────────────────────────────────────────────

  const handleKbSearch = async () => {
    if (!kbQuery.trim()) return
    try {
      const res = await searchKb(kbQuery)
      setKbSuggestions(res.results)
    } catch { /* ignore */ }
  }

  // ── pfSense handlers ──────────────────────────────────────────────────────────

  const loadPfData = async () => {
    if (!clusterId || !vmidNum) return
    setPfLoading(true)
    try {
      const [status, ifaces, rules, leases, routes] = await Promise.all([
        getPfSenseStatus(clusterId, vmidNum),
        getPfSenseInterfaces(clusterId, vmidNum),
        getPfSenseRules(clusterId, vmidNum),
        getPfSenseDhcp(clusterId, vmidNum),
        getPfSenseRoutes(clusterId, vmidNum),
      ])
      setPfStatus(status)
      setPfIfaces(ifaces)
      setPfRules(rules)
      setPfLeases(leases)
      setPfRoutes(routes)
    } catch { /* ignore */ } finally {
      setPfLoading(false)
    }
  }

  const handlePfConnect = async () => {
    if (!clusterId || !vmidNum) return
    setPfConnecting(true)
    try {
      const result = await connectPfSense(clusterId, vmidNum, pfCreds)
      if (result.success || result.system_info) {
        setPfConnected(true)
        if (result.system_info) setPfStatus(result.system_info)
        addToast('Connexion pfSense réussie', 'success')
        loadPfData()
      } else {
        addToast(result.message || 'Connexion échouée', 'error')
      }
    } catch {
      // Demo: toujours connecter
      setPfConnected(true)
      addToast('Connexion pfSense (demo)', 'info')
      loadPfData()
    } finally {
      setPfConnecting(false)
    }
  }

  const handlePfDeleteRule = async (tracker: string) => {
    if (!clusterId || !vmidNum) return
    try {
      await deletePfSenseRule(clusterId, vmidNum, tracker)
    } catch { /* ignore */ }
    setPfRules(prev => prev.filter(r => r.tracker !== tracker))
    addToast('Règle supprimée', 'success')
  }

  const handlePfAddRule = async () => {
    if (!clusterId || !vmidNum) return
    try {
      await createPfSenseRule(clusterId, vmidNum, pfNewRule)
    } catch { /* ignore */ }
    setPfRules(prev => [...prev, { ...pfNewRule, tracker: `new-${Date.now()}`, action: pfNewRule.action as 'pass' | 'block' | 'reject', enabled: true }])
    setPfShowRuleForm(false)
    addToast('Règle ajoutée', 'success')
  }

  // ── Derived ───────────────────────────────────────────────────────────────────

  const clusterName = clusters.find(c => c.id === clusterId)?.name ?? clusterId ?? '—'
  const ALL_TABS = [
    ...BASE_TABS,
    ...(isPfSense ? [{ id: 'pfsense', label: 'pfSense', icon: <ShieldCheck size={13} /> }] : []),
    { id: 'tickets', label: 'Tickets', icon: <MessageSquare size={13} /> },
  ]
  const tabs = ALL_TABS.filter(t => !t.onlyQemu || vm?.type === 'qemu')

  // ── Parse network interfaces from config ──────────────────────────────────────

  const networkInterfaces = config
    ? Object.entries(config)
        .filter(([k]) => /^net\d+$/.test(k))
        .map(([k, v]) => ({ iface: k, value: String(v) }))
    : []

  // ── Render ────────────────────────────────────────────────────────────────────

  if (loading && !vm) {
    return (
      <div className="flex items-center justify-center h-full gap-3 text-gray-500">
        <Loader2 size={20} className="animate-spin text-harmony-400" />
        <span className="text-sm">Chargement…</span>
      </div>
    )
  }

  const currentVm = vm ?? DEMO_VM

  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: '#0f0f1a' }}>
      {/* ── Header ── */}
      <div className="flex-shrink-0 px-6 pt-5 pb-0" style={{ borderBottom: '1px solid #2a2a4a' }}>
        {/* Breadcrumb + back */}
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => navigate('/vms')}
            className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-white transition-colors"
          >
            <ChevronLeft size={16} />
            VMs &amp; Containers
          </button>
        </div>

        {/* Title row */}
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold text-white">{currentVm.name}</h1>
            <span className="text-gray-500 font-mono text-sm">#{currentVm.vmid}</span>
            <span className={STATUS_BADGE[currentVm.status] ?? 'badge-stopped'}>
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {currentVm.status}
            </span>
            <VmTypeBadge type={currentVm.type} />
            <span className="text-xs text-gray-500 font-mono">{currentVm.node}</span>
            <span className="text-xs text-gray-600">·</span>
            <span className="text-xs text-gray-400">{clusterName}</span>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {actionLoading ? (
              <Loader2 size={16} className="animate-spin text-harmony-400 mx-2" />
            ) : (
              <>
                {currentVm.status === 'stopped' && (
                  <button onClick={() => handleAction('start')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-emerald-400 hover:bg-emerald-900/20 transition-colors"
                    style={{ border: '1px solid rgba(52,211,153,0.2)' }}>
                    <Play size={13} /> Start
                  </button>
                )}
                {(currentVm.status === 'running' || currentVm.status === 'paused') && (
                  <>
                    <button onClick={() => handleAction('shutdown')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-orange-400 hover:bg-orange-900/20 transition-colors"
                      style={{ border: '1px solid rgba(251,146,60,0.2)' }}>
                      <Power size={13} /> Shutdown
                    </button>
                    <button onClick={() => handleAction('stop')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-red-400 hover:bg-red-900/20 transition-colors"
                      style={{ border: '1px solid rgba(248,113,113,0.2)' }}>
                      <Square size={13} /> Stop
                    </button>
                    <button onClick={() => handleAction('reboot')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-yellow-400 hover:bg-yellow-900/20 transition-colors"
                      style={{ border: '1px solid rgba(251,191,36,0.2)' }}>
                      <RotateCw size={13} /> Reboot
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b gap-0 overflow-x-auto" style={{ borderColor: 'transparent' }}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={clsx(
                'flex items-center gap-1.5 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap',
                activeTab === tab.id
                  ? 'border-harmony-500 text-harmony-400'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              )}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Tab content ── */}
      <div className="flex-1 overflow-auto p-6">

        {/* ── Overview ── */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Resources card */}
            <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Ressources</h2>

              {/* CPU */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">CPU</span>
                  <span className="text-white font-medium">{fmtCpu(currentVm.cpu)} / {currentVm.maxcpu} vCPU</span>
                </div>
                <ProgressBar value={currentVm.cpu * 100} max={100} color="#818cf8" />
              </div>

              {/* RAM */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">RAM</span>
                  <span className="text-white font-medium">{fmtBytes(currentVm.mem)} / {fmtBytes(currentVm.maxmem)}</span>
                </div>
                <ProgressBar value={currentVm.mem} max={currentVm.maxmem} color="#34d399" />
              </div>

              {/* Disk */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">Disque</span>
                  <span className="text-white font-medium">{fmtBytes(currentVm.disk)} / {fmtBytes(currentVm.maxdisk)}</span>
                </div>
                <ProgressBar value={currentVm.disk} max={currentVm.maxdisk} color="#f472b6" />
              </div>
            </div>

            {/* Info card */}
            <div className="rounded-xl p-5 space-y-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Informations</h2>

              {[
                { label: 'Nœud',     value: currentVm.node },
                { label: 'Cluster',  value: clusterName },
                { label: 'Uptime',   value: fmtUptime(currentVm.uptime) },
                { label: 'Type',     value: currentVm.type.toUpperCase() },
                { label: 'VMID',     value: String(currentVm.vmid) },
                { label: 'Statut',   value: currentVm.status },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-center justify-between py-1"
                  style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                  <span className="text-sm text-gray-500">{label}</span>
                  <span className="text-sm text-gray-200 font-mono">{value}</span>
                </div>
              ))}

              {/* Tags */}
              {currentVm.tags && (
                <div className="flex items-start gap-2 pt-1">
                  <Tag size={12} className="text-gray-500 mt-0.5 flex-shrink-0" />
                  <div className="flex flex-wrap gap-1.5">
                    {currentVm.tags.split(';').filter(Boolean).map(tag => (
                      <span key={tag} className="text-xs px-2 py-0.5 rounded-full text-harmony-300"
                        style={{ backgroundColor: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)' }}>
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Health score card */}
            {(() => {
              const { score, factors } = calcVmScore(currentVm)
              const color = score >= 90 ? '#10b981' : score >= 70 ? '#f59e0b' : score >= 50 ? '#f97316' : '#ef4444'
              return (
                <div className="rounded-xl p-5 lg:col-span-2" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Score de santé</h2>
                  <div className="flex items-center gap-6">
                    <HealthScoreBadge score={score} size="lg" />
                    <div className="flex-1">
                      {factors.length === 0 ? (
                        <p className="text-sm text-emerald-400">Aucun problème détecté — VM en bonne santé.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {factors.map((f, i) => (
                            <div key={i} className="flex items-center gap-3 text-sm">
                              <span className="font-mono text-xs px-1.5 py-0.5 rounded" style={{ color, backgroundColor: `${color}15` }}>
                                {f.impact}
                              </span>
                              <span className="text-gray-300">{f.label}</span>
                              {f.value && <span className="text-gray-500 text-xs ml-auto font-mono">{f.value}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Config summary */}
            {config && (
              <div className="rounded-xl p-5 lg:col-span-2" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Configuration</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'vCPU',        value: String(config.cores ?? currentVm.maxcpu) },
                    { label: 'RAM',         value: config.memory ? `${config.memory} MB` : fmtBytes(currentVm.maxmem) },
                    { label: 'Démarrage auto', value: config.onboot ? 'Activé' : 'Désactivé' },
                    { label: 'OS',          value: String(config.ostype ?? '—') },
                  ].map(({ label, value }) => (
                    <div key={label} className="rounded-lg px-3 py-2.5"
                      style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                      <p className="text-[11px] text-gray-500 mb-0.5">{label}</p>
                      <p className="text-sm text-gray-200 font-mono">{value}</p>
                    </div>
                  ))}
                </div>
                {config.description && (
                  <p className="text-sm text-gray-400 mt-3 italic">{config.description}</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Metrics ── */}
        {activeTab === 'metrics' && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-white">Métriques RRD</h2>
              <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                {(['hour', 'day', 'week', 'month'] as Timeframe[]).map(tf => (
                  <button
                    key={tf}
                    onClick={() => setRrdTf(tf)}
                    className={clsx(
                      'px-3 py-1.5 text-xs transition-colors',
                      rrdTf === tf ? 'bg-harmony-500/30 text-harmony-300' : 'text-gray-500 hover:text-gray-300'
                    )}
                    style={{ backgroundColor: rrdTf === tf ? undefined : '#0f0f1a' }}
                  >
                    {({ hour: '1h', day: '24h', week: '7j', month: '1m', year: '1an' } as Record<string, string>)[tf]}
                  </button>
                ))}
              </div>
            </div>
            {rrdLoading ? (
              <div className="flex items-center justify-center py-16 gap-2 text-gray-500">
                <Loader2 size={16} className="animate-spin" /> Chargement…
              </div>
            ) : clusterId && vmType && vmidNum ? (
              <RrdChart
                clusterId={clusterId}
                node={node}
                vmType={vmType as 'qemu' | 'lxc'}
                vmid={vmidNum}
              />
            ) : null}
          </div>
        )}

        {/* ── Disks ── */}
        {activeTab === 'disks' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Disques</h2>
              <button
                onClick={() => setDiskOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                <Disc size={13} /> Gérer les disques
              </button>
            </div>
            <div className="rounded-xl p-5" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">Disque principal</span>
                  <span className="text-white">{fmtBytes(currentVm.disk)} / {fmtBytes(currentVm.maxdisk)}</span>
                </div>
                <ProgressBar value={currentVm.disk} max={currentVm.maxdisk} color="#f472b6" />
              </div>
              <p className="text-xs text-gray-500 mt-4">
                Cliquez sur "Gérer les disques" pour voir tous les disques, ajouter, redimensionner ou supprimer.
              </p>
            </div>
          </div>
        )}

        {/* ── Snapshots ── */}
        {activeTab === 'snapshots' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Snapshots</h2>
              <button
                onClick={() => setSnapshotOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                <Camera size={13} /> Gérer les snapshots
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Camera size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Créez et gérez les snapshots de cette VM depuis le panneau dédié.
              </p>
              <button
                onClick={() => setSnapshotOpen(true)}
                className="btn-primary flex items-center gap-2 mx-auto"
              >
                <Camera size={14} /> Ouvrir le gestionnaire de snapshots
              </button>
            </div>
          </div>
        )}

        {/* ── Backups ── */}
        {activeTab === 'backups' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Backups</h2>
              <button
                onClick={() => setBackupOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                <HardDrive size={13} /> Gérer les backups
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <HardDrive size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Lancez des backups et restaurez depuis le panneau dédié.
              </p>
              <button
                onClick={() => setBackupOpen(true)}
                className="btn-primary flex items-center gap-2 mx-auto"
              >
                <HardDrive size={14} /> Ouvrir le gestionnaire de backups
              </button>
            </div>
          </div>
        )}

        {/* ── Network ── */}
        {activeTab === 'network' && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Interfaces réseau</h2>
            {networkInterfaces.length === 0 ? (
              <div className="rounded-xl p-5" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-sm text-gray-500 text-center">
                  Aucune interface réseau configurée ou configuration non disponible.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {networkInterfaces.map(({ iface, value }) => {
                  const parts = value.split(',').reduce<Record<string, string>>((acc, part) => {
                    const [k, v] = part.split('=')
                    if (k && v) acc[k] = v
                    return acc
                  }, {})
                  return (
                    <div key={iface} className="rounded-xl px-5 py-4"
                      style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                      <div className="flex items-center gap-2 mb-3">
                        <Network size={14} className="text-harmony-400" />
                        <span className="text-sm font-mono text-white">{iface}</span>
                        {parts.bridge && (
                          <span className="text-xs px-1.5 py-0.5 rounded text-blue-300"
                            style={{ backgroundColor: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.3)' }}>
                            {parts.bridge}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {Object.entries(parts).map(([k, v]) => (
                          <div key={k} className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 w-16 flex-shrink-0">{k}</span>
                            <span className="text-xs font-mono text-gray-300 truncate">{v}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* IP config */}
            {config && Object.entries(config).filter(([k]) => /^ipconfig\d+$/.test(k)).map(([k, v]) => (
              <div key={k} className="rounded-xl px-5 py-4"
                style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-mono text-gray-400">{k}</span>
                </div>
                <p className="text-sm font-mono text-gray-200">{String(v)}</p>
              </div>
            ))}
          </div>
        )}

        {/* ── Config ── */}
        {activeTab === 'config' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Configuration</h2>
              <button
                onClick={() => setConfigOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                <Settings2 size={13} /> Éditer la configuration
              </button>
            </div>
            {config ? (
              <div className="rounded-xl p-5" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {Object.entries(config)
                    .filter(([k]) => !['net0','net1','net2','net3','ipconfig0','ipconfig1'].includes(k))
                    .slice(0, 18)
                    .map(([k, v]) => (
                      <div key={k} className="rounded-lg px-3 py-2"
                        style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                        <p className="text-[10px] text-gray-500 mb-0.5 font-mono">{k}</p>
                        <p className="text-xs text-gray-300 truncate font-mono">{String(v)}</p>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl p-5 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-sm text-gray-500">Configuration non disponible. Cliquez sur "Éditer" pour accéder au panneau complet.</p>
              </div>
            )}
          </div>
        )}

        {/* ── Firewall ── */}
        {activeTab === 'firewall' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Firewall</h2>
              <button
                onClick={() => setFirewallOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-red-400 hover:bg-red-900/20 transition-colors"
                style={{ border: '1px solid rgba(248,113,113,0.2)' }}
              >
                <Shield size={13} /> Gérer le firewall
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Shield size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Gérez les règles de firewall depuis le panneau dédié.
              </p>
              <button
                onClick={() => setFirewallOpen(true)}
                className="flex items-center gap-2 mx-auto px-4 py-2 rounded-lg text-sm font-medium text-red-400 hover:bg-red-900/20 transition-colors"
                style={{ border: '1px solid rgba(248,113,113,0.3)' }}
              >
                <Shield size={14} /> Ouvrir le gestionnaire de firewall
              </button>
            </div>
          </div>
        )}

        {/* ── Cloud-init ── */}
        {activeTab === 'cloudinit' && currentVm.type === 'qemu' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Cloud-init</h2>
              <button
                onClick={() => setCloudInitOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-sky-400 hover:bg-sky-900/20 transition-colors"
                style={{ border: '1px solid rgba(56,189,248,0.2)' }}
              >
                <Cloud size={13} /> Configurer Cloud-init
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Cloud size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Configurez les paramètres Cloud-init (utilisateur, SSH, réseau) depuis le panneau dédié.
              </p>
              <button
                onClick={() => setCloudInitOpen(true)}
                className="flex items-center gap-2 mx-auto px-4 py-2 rounded-lg text-sm font-medium text-sky-400 hover:bg-sky-900/20 transition-colors"
                style={{ border: '1px solid rgba(56,189,248,0.3)' }}
              >
                <Cloud size={14} /> Ouvrir Cloud-init
              </button>
            </div>
          </div>
        )}

        {/* ── Console ── */}
        {activeTab === 'console' && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Console</h2>
            <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Monitor size={40} className="text-gray-700 mx-auto mb-4" />
              <p className="text-sm text-gray-400 mb-2">
                Accès console {currentVm.type === 'qemu' ? 'noVNC' : 'VNC'} pour <span className="text-white font-medium">{currentVm.name}</span>
              </p>
              <p className="text-xs text-gray-500 mb-6">
                {currentVm.status === 'running'
                  ? 'La VM est en cours d\'exécution — connexion disponible.'
                  : 'La VM est arrêtée. Démarrez-la pour accéder à la console.'}
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <button
                  onClick={() => setConsoleOpen(true)}
                  disabled={currentVm.status !== 'running'}
                  className="btn-primary flex items-center gap-2 disabled:opacity-50"
                >
                  <Monitor size={14} /> Ouvrir la console
                </button>
                <button
                  onClick={captureScreenshot}
                  disabled={currentVm.status !== 'running' || screenshotLoading}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm text-sky-400 hover:bg-sky-900/20 transition-colors disabled:opacity-50"
                  style={{ border: '1px solid rgba(56,189,248,0.2)' }}
                >
                  {screenshotLoading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                  Capturer écran
                </button>
                <a
                  href={`https://${currentVm.node}:8006/?console=${currentVm.type === 'qemu' ? 'kvm' : 'lxc'}&vmid=${currentVm.vmid}&node=${currentVm.node}&novnc=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                  style={{ border: '1px solid #2a2a4a' }}
                >
                  <ExternalLink size={14} /> Ouvrir dans PVE
                </a>
              </div>
            </div>
          </div>
        )}

        {/* ── Planification ── */}
        {activeTab === 'planification' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Actions planifiées</h2>
              <button
                onClick={() => setShowSchedForm(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                style={{ border: '1px solid rgba(99,102,241,0.3)' }}
              >
                <Clock size={13} /> Ajouter un schedule
              </button>
            </div>

            {showSchedForm && (
              <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Action</label>
                    <select value={newSched.action} onChange={e => setNewSched(prev => ({ ...prev, action: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                      style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                      {['start', 'stop', 'shutdown', 'reboot', 'snapshot'].map(a => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Expression cron</label>
                    <input value={newSched.cron_expr} onChange={e => setNewSched(prev => ({ ...prev, cron_expr: e.target.value }))}
                      placeholder="0 22 * * *"
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 font-mono outline-none"
                      style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} />
                  </div>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <span className="text-xs text-gray-500 mr-1">Présets :</span>
                  {CRON_PRESETS.map(p => (
                    <button key={p.value} onClick={() => setNewSched(prev => ({ ...prev, cron_expr: p.value }))}
                      className="text-xs px-2 py-1 rounded text-gray-400 hover:text-gray-200 transition-colors"
                      style={{ border: '1px solid #2a2a4a' }}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button onClick={handleCreateSchedule} className="btn-primary text-xs py-1.5">Créer</button>
                  <button onClick={() => setShowSchedForm(false)} className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
                </div>
              </div>
            )}

            {schedLoading ? (
              <div className="flex items-center justify-center py-8 gap-2 text-gray-500">
                <Loader2 size={16} className="animate-spin" /> Chargement…
              </div>
            ) : schedules.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <Clock size={32} className="text-gray-700 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucun schedule pour cette VM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {schedules.map(s => (
                  <div key={s.id} className="flex items-center gap-4 rounded-xl px-4 py-3"
                    style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-gray-200">{s.action}</span>
                        <span className="font-mono text-xs text-harmony-400 px-2 py-0.5 rounded"
                          style={{ backgroundColor: 'rgba(99,102,241,0.15)' }}>
                          {s.cron_expr}
                        </span>
                      </div>
                      {s.last_run && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          Dernière exéc: {new Date(s.last_run).toLocaleString('fr-FR')}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => handleToggleSchedule(s.id)}
                      className={`text-xs px-2 py-1 rounded-full transition-colors ${s.enabled ? 'text-emerald-400 bg-emerald-900/30' : 'text-gray-500 bg-gray-900/30'}`}
                    >
                      {s.enabled ? 'Actif' : 'Inactif'}
                    </button>
                    <button onClick={() => handleDeleteSchedule(s.id)} className="text-red-500 hover:text-red-400 transition-colors">
                      <XIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* ── Services (Discovery) ── */}
        {activeTab === 'services' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Découverte SSH des services</h2>
              {discovery && (
                <button
                  onClick={handleRunDiscovery}
                  disabled={discLoading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors disabled:opacity-50"
                  style={{ border: '1px solid rgba(99,102,241,0.3)' }}
                >
                  {discLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Re-scanner
                </button>
              )}
            </div>

            {!discovery ? (
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-sm text-gray-400">Aucune découverte disponible. Renseignez les credentials SSH pour lancer un scan.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { key: 'host', label: 'Hôte SSH', placeholder: '192.168.1.x' },
                    { key: 'port', label: 'Port',     placeholder: '22' },
                    { key: 'user', label: 'Utilisateur', placeholder: 'root' },
                    { key: 'password', label: 'Mot de passe', placeholder: '••••••' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                      <input
                        type={f.key === 'password' ? 'password' : 'text'}
                        value={sshCredDisc[f.key as keyof typeof sshCredDisc]}
                        onChange={e => setSshCredDisc(p => ({ ...p, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                        style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                      />
                    </div>
                  ))}
                </div>
                <button
                  onClick={handleRunDiscovery}
                  disabled={discLoading || !sshCredDisc.host}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-harmony-600 hover:bg-harmony-500 text-white transition-colors disabled:opacity-50"
                >
                  {discLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  Lancer le scan
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-gray-500">
                  Dernier scan : {new Date(discovery.discovered_at).toLocaleString('fr-FR')} — {discovery.ssh_host}
                </p>

                {/* OS */}
                <div className="rounded-xl p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Système</h3>
                  <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">
                    {discovery.os_info.split('\n').slice(0, 6).join('\n')}
                  </pre>
                </div>

                {/* Ports */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    Ports ouverts ({discovery.ports.length})
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                        {['Proto', 'Port', 'Adresse', 'Processus'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {discovery.ports.map((p, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                          <td className="px-4 py-2 text-gray-400 font-mono">{p.proto}</td>
                          <td className={clsx('px-4 py-2 font-mono font-medium', p.port < 1024 ? 'text-red-300' : 'text-gray-300')}>
                            {p.port}
                          </td>
                          <td className="px-4 py-2 text-gray-500 font-mono">{p.local_address}</td>
                          <td className="px-4 py-2 text-gray-400">{p.process ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Services */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    Services systemd actifs ({discovery.services.length})
                  </div>
                  {discovery.services.length === 0 ? (
                    <p className="text-xs text-gray-500 px-4 py-3">Aucun service détecté</p>
                  ) : (
                    <table className="w-full text-xs">
                      <tbody>
                        {discovery.services.map((s, i) => (
                          <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                            <td className="px-4 py-2 font-mono text-gray-200">{s.name}</td>
                            <td className="px-4 py-2">
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full text-emerald-400 bg-emerald-900/20">
                                {s.active}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-gray-400">{s.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Disk & RAM */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Disques</h3>
                    <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">{discovery.disk_info || '—'}</pre>
                  </div>
                  <div className="rounded-xl p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Mémoire</h3>
                    <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">{discovery.memory_info || '—'}</pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Post-install ── */}
        {activeTab === 'postinstall' && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Exécution de scripts post-install</h2>

            {/* Form */}
            <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Script</label>
                  <select
                    value={piSelectedScript}
                    onChange={e => setPiSelectedScript(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                  >
                    <option value="">-- Sélectionner un script --</option>
                    {piScripts.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Méthode</label>
                  <select
                    value={piMethod}
                    onChange={e => setPiMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                  >
                    <option value="ssh">SSH</option>
                    <option value="cloudinit">Cloud-init</option>
                  </select>
                </div>
              </div>

              {piMethod === 'ssh' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { key: 'host', label: 'Hôte SSH', placeholder: '192.168.1.x' },
                    { key: 'port', label: 'Port',     placeholder: '22' },
                    { key: 'user', label: 'Utilisateur', placeholder: 'root' },
                    { key: 'password', label: 'Mot de passe', placeholder: '••••••' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                      <input
                        type={f.key === 'password' ? 'password' : 'text'}
                        value={sshCredPi[f.key as keyof typeof sshCredPi]}
                        onChange={e => setSshCredPi(p => ({ ...p, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                        style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                      />
                    </div>
                  ))}
                </div>
              )}

              <button
                onClick={handleRunPostInstall}
                disabled={piRunning || !piSelectedScript}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-harmony-600 hover:bg-harmony-500 text-white transition-colors disabled:opacity-50"
              >
                {piRunning ? <Loader2 size={14} className="animate-spin" /> : <Terminal size={14} />}
                Exécuter
              </button>
            </div>

            {/* Current job output */}
            {piCurrentJob && (
              <div className="rounded-xl p-4 space-y-2" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-gray-400">Job en cours</span>
                  <span className={clsx(
                    'text-xs px-2 py-0.5 rounded-full',
                    piCurrentJob.status === 'success' ? 'text-emerald-400 bg-emerald-900/20' :
                    piCurrentJob.status === 'error'   ? 'text-red-400 bg-red-900/20' :
                    'text-yellow-400 bg-yellow-900/20'
                  )}>
                    {piCurrentJob.status}
                    {piCurrentJob.status === 'running' && <Loader2 size={10} className="inline ml-1 animate-spin" />}
                  </span>
                </div>
                {piCurrentJob.output && (
                  <textarea
                    readOnly
                    value={piCurrentJob.output}
                    rows={8}
                    className="w-full px-3 py-2 rounded-lg text-xs text-gray-300 font-mono outline-none resize-none"
                    style={{ backgroundColor: '#0a0a14', border: '1px solid #2a2a4a' }}
                  />
                )}
                {piCurrentJob.error && (
                  <p className="text-xs text-red-400 font-mono">{piCurrentJob.error}</p>
                )}
              </div>
            )}

            {/* Jobs history */}
            {piJobs.length > 0 && (
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                  Historique ({piJobs.length})
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {piJobs.slice(0, 10).map(j => (
                      <tr key={j.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                        <td className="px-4 py-2 text-gray-300">{j.script_name}</td>
                        <td className="px-4 py-2 text-gray-400">{j.method}</td>
                        <td className={clsx('px-4 py-2 font-medium',
                          j.status === 'success' ? 'text-emerald-400' :
                          j.status === 'error'   ? 'text-red-400' : 'text-gray-400'
                        )}>
                          {j.status}
                        </td>
                        <td className="px-4 py-2 text-gray-500">
                          {j.started_at ? new Date(j.started_at).toLocaleString('fr-FR') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── Tickets Zammad ── */}
        {activeTab === 'tickets' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Tickets Zammad</h2>
              <button
                onClick={() => {
                  setNewTicketForm({ title: `[${currentVm?.name ?? 'VM'}] Problème`, body: '' })
                  setShowTicketModal(true)
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-blue-400 hover:bg-blue-900/20 transition-colors"
                style={{ border: '1px solid rgba(96,165,250,0.2)' }}
              >
                <Plus size={13} /> Ouvrir un ticket
              </button>
            </div>

            {ticketsLoading ? (
              <div className="flex items-center justify-center py-8 gap-2 text-gray-500">
                <Loader2 size={16} className="animate-spin" />
              </div>
            ) : vmTickets.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <MessageSquare size={32} className="text-gray-700 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucun ticket lié à cette VM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {vmTickets.map(t => (
                  <div key={t.id} className="flex items-center gap-3 rounded-xl px-4 py-3"
                    style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <span className="text-xs text-gray-500 font-mono">#{t.number}</span>
                    <span className="text-sm text-gray-200 flex-1 truncate">{t.title}</span>
                    <span className={clsx('text-[10px] px-1.5 py-0.5 rounded-full',
                      t.state === 'open' ? 'text-red-300 bg-red-900/30' :
                      t.state === 'pending' ? 'text-orange-300 bg-orange-900/30' :
                      t.state === 'closed' ? 'text-emerald-300 bg-emerald-900/30' :
                      'text-gray-400 bg-gray-800/60'
                    )}>{t.state}</span>
                    <span className="text-xs text-gray-500">{t.created_at ? new Date(t.created_at).toLocaleDateString('fr-FR') : '—'}</span>
                    {t.url && t.url !== '#' && (
                      <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 transition-colors">
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Create ticket modal */}
            {showTicketModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <h2 className="text-base font-semibold text-white">Ouvrir un ticket</h2>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Titre</label>
                    <input
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none bg-[#0f0f1a] border border-[#2a2a4a]"
                      value={newTicketForm.title}
                      onChange={e => setNewTicketForm(p => ({ ...p, title: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Description</label>
                    <textarea
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none bg-[#0f0f1a] border border-[#2a2a4a] h-24 resize-none"
                      value={newTicketForm.body}
                      onChange={e => setNewTicketForm(p => ({ ...p, body: e.target.value }))}
                      placeholder={`VM: ${currentVm?.name ?? 'VM'} (ID: ${vmidNum})\nCluster: ${clusterId}`}
                    />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setShowTicketModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
                    <button onClick={handleCreateTicket} disabled={creatingTicket || !newTicketForm.title} className="btn-primary flex items-center gap-2 disabled:opacity-50">
                      {creatingTicket ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                      Créer le ticket
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Copilot suggestions */}
            <div className="mt-4 rounded-xl p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles size={14} className="text-harmony-400" />
                <span className="text-sm font-medium text-white">Suggestions KB</span>
                <span className="text-xs text-gray-500">— tickets similaires résolus</span>
              </div>
              {kbSuggestions.length === 0 ? (
                <p className="text-xs text-gray-500">
                  Ouvrez un ticket ou tapez une description pour voir les solutions similaires.
                </p>
              ) : (
                <div className="space-y-2">
                  {kbSuggestions.map(s => (
                    <div key={s.id} className="rounded-lg p-3 cursor-pointer hover:bg-white/5 transition-colors"
                         style={{ border: '1px solid rgba(99,102,241,0.2)' }}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-harmony-300">{String(s.metadata?.title ?? s.id)}</span>
                        <span className="text-[10px] text-gray-500">{Math.round(s.score * 100)}% similaire</span>
                      </div>
                      <p className="text-xs text-gray-400 line-clamp-2">{s.content.slice(0, 150)}</p>
                    </div>
                  ))}
                </div>
              )}
              {/* Input pour recherche manuelle */}
              <div className="flex gap-2 mt-3">
                <input
                  type="text"
                  placeholder="Décrire le problème…"
                  value={kbQuery}
                  onChange={e => setKbQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleKbSearch()}
                  className="flex-1 text-xs rounded-lg px-3 py-2 text-gray-200 placeholder-gray-600 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
                <button onClick={handleKbSearch}
                  className="px-3 py-2 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                  style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
                  Chercher
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── pfSense ── */}
        {activeTab === 'pfsense' && isPfSense && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">pfSense</h2>
              {pfConnected && (
                <button
                  onClick={loadPfData}
                  disabled={pfLoading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                  style={{ border: '1px solid rgba(99,102,241,0.3)' }}
                >
                  {pfLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Actualiser
                </button>
              )}
            </div>

            {!pfConnected ? (
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <p className="text-sm text-gray-400">Connectez-vous à l'interface pfSense pour gérer le firewall.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { key: 'host', label: 'IP pfSense', placeholder: '192.168.1.1' },
                    { key: 'user', label: 'Utilisateur', placeholder: 'admin' },
                    { key: 'password', label: 'Mot de passe', placeholder: '••••••' },
                    { key: 'port', label: 'Port', placeholder: '443' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                      <input
                        type={f.key === 'password' ? 'password' : 'text'}
                        value={pfCreds[f.key as keyof typeof pfCreds]}
                        onChange={e => setPfCreds(p => ({ ...p, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                        style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                      />
                    </div>
                  ))}
                </div>
                <button
                  onClick={handlePfConnect}
                  disabled={pfConnecting}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-harmony-600 hover:bg-harmony-500 text-white transition-colors disabled:opacity-50"
                >
                  {pfConnecting ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                  Connecter
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Status */}
                {pfStatus && (
                  <div className="rounded-xl p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-3">Statut</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: 'Hostname', value: pfStatus.hostname },
                        { label: 'Version',  value: pfStatus.version },
                        { label: 'Uptime',   value: pfStatus.uptime },
                        { label: 'CPU',      value: pfStatus.cpu_load },
                      ].map(({ label, value }) => (
                        <div key={label} className="rounded-lg px-3 py-2.5" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                          <p className="text-[10px] text-gray-500 mb-0.5">{label}</p>
                          <p className="text-sm text-gray-200 font-mono">{value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interfaces */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    Interfaces ({pfIfaces.length})
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                        {['Nom', 'Description', 'Type', 'IP/Masque', 'Statut'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pfIfaces.map((iface, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                          <td className="px-4 py-2 font-mono text-gray-200">{iface.name}</td>
                          <td className="px-4 py-2 text-gray-300">{iface.descr}</td>
                          <td className="px-4 py-2 text-gray-400">{iface.type.toUpperCase()}</td>
                          <td className="px-4 py-2 font-mono text-harmony-300">{iface.ipaddr}/{iface.subnet}</td>
                          <td className="px-4 py-2">
                            <span className={clsx('text-[10px] px-1.5 py-0.5 rounded-full',
                              iface.status === 'up' ? 'text-emerald-400 bg-emerald-900/20' : 'text-red-400 bg-red-900/20'
                            )}>
                              {iface.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Firewall rules */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                  <div className="flex items-center justify-between px-4 py-2" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    <span className="text-xs font-semibold text-gray-500 uppercase">Règles Firewall ({pfRules.length})</span>
                    <button
                      onClick={() => setPfShowRuleForm(p => !p)}
                      className="flex items-center gap-1 text-xs text-harmony-400 hover:text-harmony-300"
                    >
                      <Plus size={11} /> Ajouter
                    </button>
                  </div>
                  {pfShowRuleForm && (
                    <div className="p-4 space-y-3" style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0f0f1a' }}>
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          { key: 'interface', label: 'Interface', placeholder: 'LAN' },
                          { key: 'action',    label: 'Action',    placeholder: 'pass' },
                          { key: 'protocol',  label: 'Protocole', placeholder: 'any' },
                          { key: 'src',       label: 'Source',    placeholder: 'any' },
                          { key: 'dst',       label: 'Destination', placeholder: 'any' },
                          { key: 'dst_port',  label: 'Port dest', placeholder: '80' },
                          { key: 'descr',     label: 'Description', placeholder: 'Ma règle' },
                        ].map(f => (
                          <div key={f.key}>
                            <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                            <input
                              value={pfNewRule[f.key as keyof typeof pfNewRule]}
                              onChange={e => setPfNewRule(p => ({ ...p, [f.key]: e.target.value }))}
                              placeholder={f.placeholder}
                              className="w-full px-2 py-1.5 rounded text-xs text-gray-200 outline-none"
                              style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
                            />
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button onClick={handlePfAddRule} className="btn-primary text-xs py-1.5">Ajouter</button>
                        <button onClick={() => setPfShowRuleForm(false)} className="px-3 py-1.5 rounded text-xs text-gray-400 hover:text-gray-200" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
                      </div>
                    </div>
                  )}
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                        {['Interface', 'Action', 'Proto', 'Source', 'Destination', 'Port', 'Description', ''].map(h => (
                          <th key={h} className="text-left px-3 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pfRules.map((r, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                          <td className="px-3 py-2 font-mono text-gray-300">{r.interface}</td>
                          <td className={clsx('px-3 py-2 font-medium',
                            r.action === 'pass'  ? 'text-emerald-400' :
                            r.action === 'block' ? 'text-red-400' : 'text-yellow-400'
                          )}>
                            {r.action.toUpperCase()}
                          </td>
                          <td className="px-3 py-2 text-gray-400">{r.protocol}</td>
                          <td className="px-3 py-2 text-gray-400 font-mono">{r.src}</td>
                          <td className="px-3 py-2 text-gray-400 font-mono">{r.dst}</td>
                          <td className="px-3 py-2 text-gray-400">{r.dst_port || '—'}</td>
                          <td className="px-3 py-2 text-gray-500">{r.descr}</td>
                          <td className="px-3 py-2">
                            <button onClick={() => handlePfDeleteRule(r.tracker)} className="text-red-500 hover:text-red-400">
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* DHCP leases */}
                {pfLeases.length > 0 && (
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                    <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                      Baux DHCP ({pfLeases.length})
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                          {['IP', 'MAC', 'Hostname', 'Expire'].map(h => (
                            <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pfLeases.map((l, i) => (
                          <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                            <td className="px-4 py-2 font-mono text-harmony-300">{l.ip}</td>
                            <td className="px-4 py-2 font-mono text-gray-400">{l.mac}</td>
                            <td className="px-4 py-2 text-gray-300">{l.hostname}</td>
                            <td className="px-4 py-2 text-gray-500">{l.ends}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Routes */}
                {pfRoutes.length > 0 && (
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                    <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                      Routes ({pfRoutes.length})
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                          {['Destination', 'Passerelle', 'Interface'].map(h => (
                            <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pfRoutes.map((r, i) => {
                          const route = r as { destination?: string; gateway?: string; interface?: string }
                          return (
                            <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid rgba(42,42,74,0.3)' }}>
                              <td className="px-4 py-2 font-mono text-gray-200">{route.destination}</td>
                              <td className="px-4 py-2 font-mono text-harmony-300">{route.gateway}</td>
                              <td className="px-4 py-2 text-gray-400">{route.interface}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {/* ── Notes ── */}
        {activeTab === 'notes' && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Notes d'équipe</h2>

            {/* Saisie */}
            <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <textarea
                value={noteBody}
                onChange={e => setNoteBody(e.target.value)}
                placeholder="Ajouter une note (incident, maintenance, todo…)"
                rows={3}
                className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-200 resize-none outline-none focus:ring-1 focus:ring-harmony-500"
              />
              <div className="flex justify-end">
                <button
                  disabled={!noteBody.trim() || noteSending}
                  onClick={async () => {
                    if (!clusterId || !vmidNum || !noteBody.trim()) return
                    setNoteSending(true)
                    try {
                      const note = await addVmNote(clusterId, vmidNum, noteBody.trim())
                      setNotes(prev => [...prev, note])
                      setNoteBody('')
                    } catch {
                      addToast('Erreur lors de l\'ajout de la note', 'error')
                    } finally {
                      setNoteSending(false)
                    }
                  }}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-harmony-600 text-white hover:bg-harmony-500 disabled:opacity-40 transition-colors"
                >
                  {noteSending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Ajouter
                </button>
              </div>
            </div>

            {/* Liste des notes */}
            {notes.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <MessageSquare size={32} className="text-gray-700 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucune note pour cette VM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {notes.map(note => (
                  <div key={note.id} className="rounded-xl px-4 py-3 group relative"
                    style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-5 h-5 rounded-full bg-harmony-600 flex items-center justify-center">
                        <span className="text-[9px] text-white font-bold">{note.author[0].toUpperCase()}</span>
                      </div>
                      <span className="text-xs font-medium text-harmony-300">{note.author}</span>
                      <span className="text-xs text-gray-500 ml-auto">
                        {new Date(note.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                      <button
                        onClick={async () => {
                          if (!clusterId || !vmidNum) return
                          await deleteVmNote(clusterId, vmidNum, note.id).catch(() => {})
                          setNotes(prev => prev.filter(n => n.id !== note.id))
                        }}
                        className="opacity-0 group-hover:opacity-100 text-gray-600 hover:text-red-400 transition-all"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <p className="text-sm text-gray-300 whitespace-pre-wrap">{note.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Screenshot Modal ── */}
      {screenshotModalOpen && screenshotUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.8)' }}
          onClick={() => setScreenshotModalOpen(false)}>
          <div className="rounded-xl overflow-hidden shadow-2xl max-w-4xl w-full"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <span className="text-sm font-semibold text-white">Screenshot — {currentVm.name}</span>
              <div className="flex items-center gap-2">
                <a
                  href={screenshotUrl}
                  download={`${currentVm.name}-screenshot.png`}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                  style={{ border: '1px solid rgba(99,102,241,0.3)' }}
                >
                  <Download size={12} /> Télécharger
                </a>
                <button onClick={() => setScreenshotModalOpen(false)} className="text-gray-500 hover:text-gray-200">
                  <XIcon size={18} />
                </button>
              </div>
            </div>
            <img src={screenshotUrl} alt="VM Screenshot" className="w-full" />
          </div>
        </div>
      )}

      {/* ── Drawers & Modals ── */}
      {snapshotOpen  && <SnapshotDrawer  vm={currentVm} onClose={() => setSnapshotOpen(false)} />}
      {backupOpen    && <BackupDrawer    vm={currentVm} onClose={() => setBackupOpen(false)} />}
      {configOpen    && <ConfigDrawer    vm={currentVm} onClose={() => setConfigOpen(false)} onSaved={loadVm} />}
      {firewallOpen  && <FirewallDrawer  vm={currentVm} onClose={() => setFirewallOpen(false)} />}
      {diskOpen      && <DiskDrawer      vm={currentVm} onClose={() => setDiskOpen(false)} />}
      {consoleOpen   && <ConsoleModal    vm={currentVm} onClose={() => setConsoleOpen(false)} />}
      {cloudInitOpen && currentVm.type === 'qemu' && (
        <CloudInitDrawer vm={currentVm} onClose={() => setCloudInitOpen(false)} />
      )}
    </div>
  )
}
