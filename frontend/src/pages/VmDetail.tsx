import { Segmented } from '../components/ui/Segmented'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { canChange } from '../store/roles'
import { VmHeader } from '../components/vm/VmHeader'
import { VmSummary } from '../components/vm/VmSummary'
import {
  Loader2, Settings2, Shield,
  Disc, Cloud, ExternalLink,
  Network, Search, Terminal, ShieldCheck, RefreshCw, Trash2, Plus, MessageSquare, Sparkles
} from '../components/ui/icon'
import { listVmNotes, addVmNote, deleteVmNote } from '../api/vmNotes'
import type { VmNote } from '../api/vmNotes'
import { getVmTickets, createTicket } from '../api/zammad'
import type { ZammadTicket } from '../api/zammad'
import { SchedulePanel } from '../components/schedules/SchedulePanel'
import { useAppStore } from '../store/appStore'
import { vmAction, getVmStatus } from '../api/actions'
import { mergeVmStatus } from '../utils/vmStatus'
import type { VmAction } from '../api/actions'
import { fetchVmRrd } from '../api/rrd'
import type { RrdPoint, Timeframe } from '../api/rrd'
import { fmtBytes } from '../utils/format'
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

const BASE_TABS: { id: string; label: string; onlyQemu?: boolean }[] = [
  { id: 'overview',      label: 'Résumé' },
  { id: 'metrics',       label: 'Métriques' },
  { id: 'disks',         label: 'Disques' },
  { id: 'network',       label: 'Réseau' },
  { id: 'backups',       label: 'Sauvegardes et snapshots' },
  { id: 'firewall',      label: 'Pare-feu' },
  { id: 'config',        label: 'Configuration' },
  { id: 'cloudinit',     label: 'Cloud-init', onlyQemu: true },
  { id: 'planification', label: 'Tâches planifiées' },
  { id: 'services',      label: 'Services' },
  { id: 'postinstall',   label: 'Scripts post-install' },
  { id: 'notes',         label: 'Notes' },
]
/** Onglets toujours visibles ; les autres rubriques passent par « Plus » */
const MAIN_TABS = ['overview', 'metrics', 'disks', 'network', 'backups', 'firewall', 'config']

// ── Main component ────────────────────────────────────────────────────────────

export default function VmDetail() {
  const { clusterId, vmType, vmid } = useParams<{ clusterId: string; vmType: string; vmid: string }>()
  const [searchParams] = useSearchParams()
  const node = searchParams.get('node') ?? ''
  const addToast = useAppStore(s => s.addToast)
  const clusters = useAppStore(s => s.clusters)
  const acts = canChange(useAuthStore(s => s.user))

  const [vm, setVm] = useState<Vm | null>(null)
  const [config, setConfig] = useState<VmConfig | null>(null)
  const [rrdData, setRrdData] = useState<RrdPoint[]>([])
  const [rrdTf, setRrdTf] = useState<Timeframe>('hour')
  const [rrdLoading, setRrdLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [vmError, setVmError] = useState<string | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [rrdError, setRrdError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<VmAction | null>(null)
  const [activeTab, setActiveTab] = useState('overview')

  // Drawers
  const [snapshotOpen,  setSnapshotOpen]  = useState(false)
  const [backupOpen,    setBackupOpen]    = useState(false)
  const [configOpen,    setConfigOpen]    = useState(false)
  const [firewallOpen,  setFirewallOpen]  = useState(false)
  const [diskOpen,      setDiskOpen]      = useState(false)
  const [consoleOpen,   setConsoleOpen]   = useState(false)
  const [cloudInitOpen, setCloudInitOpen] = useState(false)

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
      setVm(prev => mergeVmStatus(prev, { vmid: vmidNum, cluster_id: clusterId, type: vmType, node }, status))
      setVmError(null)
    } catch (e) {
      setVmError(errorMessage(e))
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
      setConfigError(null)
    } catch (e) {
      setConfig(null)
      setConfigError(errorMessage(e))
    }
  }

  // ── Load RRD ──────────────────────────────────────────────────────────────────

  const loadRrd = async (tf: Timeframe) => {
    if (!clusterId || !vmType || !vmidNum) return
    setRrdLoading(true)
    try {
      setRrdData(await fetchVmRrd(clusterId, vmType, vmidNum, node, tf))
      setRrdError(null)
    } catch (e) {
      setRrdData([])
      setRrdError(errorMessage(e))
    } finally {
      setRrdLoading(false)
    }
  }

  useEffect(() => {
    // Another VM: nothing of the previous one may remain on screen
    setVm(null)
    setConfig(null)
    setRrdData([])
    loadVm()
    loadConfig()
    // Détection pfSense (QEMU uniquement)
    if (clusterId && vmidNum && vmType === 'qemu') {
      detectPfSense(clusterId, vmidNum)
        .then(res => { if (res.is_pfsense) setIsPfSense(true) })
        .catch(e => addToast(`Détection pfSense impossible : ${errorMessage(e)}`, 'error'))
    }
  }, [clusterId, vmType, vmidNum, node])

  useEffect(() => {
    if (activeTab === 'metrics') loadRrd(rrdTf)
    if (activeTab === 'services') loadDiscovery()
    if (activeTab === 'postinstall') { loadPiScripts(); loadPiJobs() }
    if (activeTab === 'pfsense' && isPfSense) loadPfData()
    if (activeTab === 'tickets') loadVmTickets()
    if (activeTab === 'notes' && clusterId && vmidNum)
      listVmNotes(clusterId, vmidNum).then(setNotes).catch(e => addToast(`Notes illisibles : ${errorMessage(e)}`, 'error'))
  }, [activeTab, rrdTf, isPfSense])

  // ── Actions ───────────────────────────────────────────────────────────────────

  const handleAction = async (action: VmAction) => {
    if (!vm || !clusterId || !vmType) return
    setPendingAction(action)
    try {
      await vmAction(clusterId, vmType as 'qemu' | 'lxc', vmidNum, node, action)
      // Proxmox a accepté la tâche : on relit l'état quand elle a eu le temps d'avancer
      setTimeout(async () => { await loadVm(); setPendingAction(null) }, 3000)
    } catch (err: unknown) {
      setPendingAction(null)
      addToast(`${vm.name} : ${errorMessage(err)}`, 'error')
    }
  }

  // ── Discovery handlers ────────────────────────────────────────────────────────

  const loadDiscovery = async () => {
    if (!clusterId || !vmType || !vmidNum) return
    try {
      const d = await getDiscovery(clusterId, vmType, vmidNum)
      setDiscovery(d)
    } catch (e) {
      addToast(`Services illisibles : ${errorMessage(e)}`, 'error')
    }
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
      addToast('Scan lancé, résultat dans quelques secondes', 'info')
      setTimeout(() => { loadDiscovery() }, 5000)
    } catch (e) {
      addToast(`Scan non lancé : ${errorMessage(e)}`, 'error')
    } finally {
      setDiscLoading(false)
    }
  }

  // ── Post-install handlers ─────────────────────────────────────────────────────

  const loadPiScripts = async () => {
    try {
      const data = await listScripts()
      setPiScripts(data)
    } catch (e) { setPiScripts([]); addToast(`Scripts illisibles : ${errorMessage(e)}`, 'error') }
  }

  const loadPiJobs = async () => {
    if (!clusterId || !vmidNum) return
    try {
      const data = await listJobs(clusterId, vmType ?? '', vmidNum)
      setPiJobs(data)
    } catch (e) { setPiJobs([]); addToast(`Exécutions illisibles : ${errorMessage(e)}`, 'error') }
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
    } catch (e) {
      addToast(`Script non lancé : ${errorMessage(e)}`, 'error')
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
    } catch (e) {
      setVmTickets([])
      addToast(`Tickets illisibles : ${errorMessage(e)}`, 'error')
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
    } catch (e) {
      addToast(`Ticket non créé : ${errorMessage(e)}`, 'error')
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
    } catch (e) {
      addToast(`Recherche impossible : ${errorMessage(e)}`, 'error')
    }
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
    } catch (e) {
      addToast(`pfSense illisible : ${errorMessage(e)}`, 'error')
    } finally {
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
    } catch (e) {
      addToast(`Connexion pfSense échouée : ${errorMessage(e)}`, 'error')
    } finally {
      setPfConnecting(false)
    }
  }

  const handlePfDeleteRule = async (tracker: string) => {
    if (!clusterId || !vmidNum) return
    try {
      await deletePfSenseRule(clusterId, vmidNum, tracker)
      setPfRules(prev => prev.filter(r => r.tracker !== tracker))
      addToast('Règle supprimée', 'success')
    } catch (e) {
      addToast(`Règle non supprimée : ${errorMessage(e)}`, 'error')
    }
  }

  const handlePfAddRule = async () => {
    if (!clusterId || !vmidNum) return
    try {
      await createPfSenseRule(clusterId, vmidNum, pfNewRule)
      setPfShowRuleForm(false)
      addToast('Règle ajoutée', 'success')
      loadPfData()
    } catch (e) {
      addToast(`Règle non ajoutée : ${errorMessage(e)}`, 'error')
    }
  }

  // ── Derived ───────────────────────────────────────────────────────────────────

  const clusterName = clusters.find(c => c.id === clusterId)?.name ?? clusterId ?? ''
  const ALL_TABS = [
    ...BASE_TABS,
    ...(isPfSense ? [{ id: 'pfsense', label: 'pfSense' }] : []),
    { id: 'tickets', label: 'Tickets' },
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
      <div className="px-4 pt-5 md:px-6 md:pt-8" style={{ fontSize: 14, color: 'var(--mut)' }}>
        <span className="spin" aria-hidden="true" /> Lecture de la machine…
      </div>
    )
  }

  if (!vm) {
    return (
      <div className="px-4 pt-5 md:px-6 md:pt-8 flex flex-col" style={{ gap: 16 }}>
        <div style={{ fontSize: 14, color: 'var(--mut)' }}><Link to="/vms">Machines</Link> / {vmid}</div>
        <LoadError message={vmError} />
      </div>
    )
  }

  const currentVm = vm
  const extra = tabs.filter(t => !MAIN_TABS.includes(t.id))
  const shownTabs = [...tabs.filter(t => MAIN_TABS.includes(t.id)), ...extra.filter(t => t.id === activeTab)]
  const proxmoxUrl = `https://${clusters.find(c => c.id === clusterId)?.host ?? currentVm.node}:8006/?console=${currentVm.type === 'qemu' ? 'kvm' : 'lxc'}&vmid=${currentVm.vmid}&node=${currentVm.node}&novnc=1`

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-5 md:px-6 md:pt-8 flex flex-col" style={{ gap: 24 }}>
        <VmHeader vm={currentVm} config={config} clusterName={clusterName} canAct={acts}
          running={pendingAction} onAction={handleAction} onConsole={() => setConsoleOpen(true)}
          sections={extra.map(t => ({ id: t.id, label: t.label }))} onSection={setActiveTab} proxmoxUrl={proxmoxUrl} />

        <div role="tablist" className="flex overflow-x-auto" style={{ gap: 28, borderBottom: '1px solid var(--line)' }}>
          {shownTabs.map(tab => (
            <button key={tab.id} type="button" role="tab" className="tab" aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Tab content ── */}
      <div className="flex-1 px-4 pt-6 pb-16 md:px-6" >
        <LoadError message={vmError ?? configError ?? (activeTab === 'metrics' ? rrdError : null)} />

        {activeTab === 'overview' && clusterId && (
          <VmSummary vm={currentVm} config={config} clusterId={clusterId}
            onBackups={() => setBackupOpen(true)} onSnapshots={() => setSnapshotOpen(true)}
            onEdit={acts ? () => setConfigOpen(true) : undefined} />
        )}

        {/* ── Metrics ── */}
        {activeTab === 'metrics' && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-white">Métriques RRD</h2>
                <Segmented label="Période" value={rrdTf} onChange={setRrdTf} options={[
                { value: 'hour', label: '1 h' }, { value: 'day', label: '24 h' }, { value: 'week', label: '7 j' }, { value: 'month', label: '1 mois' },
              ] as { value: Timeframe; label: string }[]} />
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
          <div className="flex flex-col" style={{ gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Disques</h2>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink2)', lineHeight: 1.5 }}>
              {currentVm.disk && currentVm.maxdisk
                ? `${fmtBytes(currentVm.disk)} utilisés sur ${fmtBytes(currentVm.maxdisk)}.`
                : `Taille totale : ${fmtBytes(currentVm.maxdisk)}. L'espace utilisé n'est connu que si l'agent invité répond.`}
            </p>
            <div><button type="button" className="btn" onClick={() => setDiskOpen(true)}>Voir et modifier les disques</button></div>
          </div>
        )}

        {/* ── Sauvegardes et snapshots ── */}
        {activeTab === 'backups' && (
          <div className="flex flex-col" style={{ gap: 32 }}>
            <section className="flex flex-col" style={{ gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Sauvegardes</h2>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink2)', lineHeight: 1.5 }}>
                Lancer une sauvegarde, voir celles qui existent sur chaque stockage et en restaurer une.
              </p>
              <div><button type="button" className="btn" onClick={() => setBackupOpen(true)}>Ouvrir les sauvegardes</button></div>
            </section>
            <section className="flex flex-col" style={{ gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Snapshots</h2>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink2)', lineHeight: 1.5 }}>
                Un snapshot fige l'état des disques pour y revenir vite, par exemple avant une mise à jour. Il reste sur le même stockage que la machine : ce n'est pas une sauvegarde.
              </p>
              <div><button type="button" className="btn" onClick={() => setSnapshotOpen(true)}>Ouvrir les snapshots</button></div>
            </section>
          </div>
        )}

        {/* ── Network ── */}
        {activeTab === 'network' && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Interfaces réseau</h2>
            {networkInterfaces.length === 0 ? (
              <div className="rounded-xl p-5" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                      style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                      <div className="flex items-center gap-2 mb-3">
                        <Network size={14} className="text-harmony-400" />
                        <span className="text-sm font-mono text-white">{iface}</span>
                        {parts.bridge && (
                          <span className="text-xs px-1.5 py-0.5 rounded text-blue-300"
                            style={{ backgroundColor: 'color-mix(in srgb, var(--acc) 15%, transparent)', border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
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
                style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}
              >
                <Settings2 size={13} /> Éditer la configuration
              </button>
            </div>
            {config ? (
              <div className="rounded-xl p-5" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {Object.entries(config)
                    .filter(([k]) => !['net0','net1','net2','net3','ipconfig0','ipconfig1'].includes(k))
                    .slice(0, 18)
                    .map(([k, v]) => (
                      <div key={k} className="rounded-lg px-3 py-2"
                        style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
                        <p className="text-[10px] text-gray-500 mb-0.5 font-mono">{k}</p>
                        <p className="text-xs text-gray-300 truncate font-mono">{String(v)}</p>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl p-5 text-center" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                style={{ border: '1px solid color-mix(in srgb, var(--err) 20%, transparent)' }}
              >
                <Shield size={13} /> Gérer le firewall
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <Shield size={32} className="text-gray-600 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Gérez les règles de firewall depuis le panneau dédié.
              </p>
              <button
                onClick={() => setFirewallOpen(true)}
                className="flex items-center gap-2 mx-auto px-4 py-2 rounded-lg text-sm font-medium text-red-400 hover:bg-red-900/20 transition-colors"
                style={{ border: '1px solid color-mix(in srgb, var(--err) 30%, transparent)' }}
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
                style={{ border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}
              >
                <Cloud size={13} /> Configurer Cloud-init
              </button>
            </div>
            <div className="rounded-xl p-5 text-center" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <Cloud size={32} className="text-gray-600 mx-auto mb-3" />
              <p className="text-sm text-gray-400 mb-4">
                Configurez les paramètres Cloud-init (utilisateur, SSH, réseau) depuis le panneau dédié.
              </p>
              <button
                onClick={() => setCloudInitOpen(true)}
                className="flex items-center gap-2 mx-auto px-4 py-2 rounded-lg text-sm font-medium text-sky-400 hover:bg-sky-900/20 transition-colors"
                style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}
              >
                <Cloud size={14} /> Ouvrir Cloud-init
              </button>
            </div>
          </div>
        )}

        {/* ── Planification ── */}
        {activeTab === 'planification' && clusterId && (
          <SchedulePanel target={{ clusterId, vmid: vmidNum }} />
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
                  style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}
                >
                  {discLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Re-scanner
                </button>
              )}
            </div>

            {!discovery ? (
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                        className="field w-full"
                      />
                    </div>
                  ))}
                </div>
                <button
                  onClick={handleRunDiscovery}
                  disabled={discLoading || !sshCredDisc.host}
                  className="btn bp"
                >
                  {discLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  Lancer le scan
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-gray-500">
                  Dernier scan : {new Date(discovery.discovered_at).toLocaleString('fr-FR')}, {discovery.ssh_host}
                </p>

                {/* OS */}
                <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                  <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Système</h3>
                  <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">
                    {discovery.os_info.split('\n').slice(0, 6).join('\n')}
                  </pre>
                </div>

                {/* Ports */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                    Ports ouverts ({discovery.ports.length})
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                        {['Proto', 'Port', 'Adresse', 'Processus'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {discovery.ports.map((p, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
                          <td className="px-4 py-2 text-gray-400 font-mono">{p.proto}</td>
                          <td className={clsx('px-4 py-2 font-mono font-medium', p.port < 1024 ? 'text-red-300' : 'text-gray-300')}>
                            {p.port}
                          </td>
                          <td className="px-4 py-2 text-gray-500 font-mono">{p.local_address}</td>
                          <td className="px-4 py-2 text-gray-400">{p.process ?? ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Services */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                    Services systemd actifs ({discovery.services.length})
                  </div>
                  {discovery.services.length === 0 ? (
                    <p className="text-xs text-gray-500 px-4 py-3">Aucun service détecté</p>
                  ) : (
                    <table className="w-full text-xs">
                      <tbody>
                        {discovery.services.map((s, i) => (
                          <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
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
                  <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Disques</h3>
                    <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">{discovery.disk_info || ''}</pre>
                  </div>
                  <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Mémoire</h3>
                    <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">{discovery.memory_info || ''}</pre>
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
            <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Script</label>
                  <select
                    value={piSelectedScript}
                    onChange={e => setPiSelectedScript(e.target.value)}
                    className="field w-full"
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
                    className="field w-full"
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
                        className="field w-full"
                      />
                    </div>
                  ))}
                </div>
              )}

              <button
                onClick={handleRunPostInstall}
                disabled={piRunning || !piSelectedScript}
                className="btn bp"
              >
                {piRunning ? <Loader2 size={14} className="animate-spin" /> : <Terminal size={14} />}
                Exécuter
              </button>
            </div>

            {/* Current job output */}
            {piCurrentJob && (
              <div className="rounded-xl p-4 space-y-2" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                    className="field-area w-full font-mono resize-none"
                  />
                )}
                {piCurrentJob.error && (
                  <p className="text-xs text-red-400 font-mono">{piCurrentJob.error}</p>
                )}
              </div>
            )}

            {/* Jobs history */}
            {piJobs.length > 0 && (
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                  Historique ({piJobs.length})
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {piJobs.slice(0, 10).map(j => (
                      <tr key={j.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
                        <td className="px-4 py-2 text-gray-300">{j.script_name}</td>
                        <td className="px-4 py-2 text-gray-400">{j.method}</td>
                        <td className={clsx('px-4 py-2 font-medium',
                          j.status === 'success' ? 'text-emerald-400' :
                          j.status === 'error'   ? 'text-red-400' : 'text-gray-400'
                        )}>
                          {j.status}
                        </td>
                        <td className="px-4 py-2 text-gray-500">
                          {j.started_at ? new Date(j.started_at).toLocaleString('fr-FR') : ''}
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
                style={{ border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}
              >
                <Plus size={13} /> Ouvrir un ticket
              </button>
            </div>

            {ticketsLoading ? (
              <div className="flex items-center justify-center py-8 gap-2 text-gray-500">
                <Loader2 size={16} className="animate-spin" />
              </div>
            ) : vmTickets.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                <MessageSquare size={32} className="text-gray-600 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucun ticket lié à cette VM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {vmTickets.map(t => (
                  <div key={t.id} className="flex items-center gap-3 rounded-xl px-4 py-3"
                    style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                    <span className="text-xs text-gray-500 font-mono">#{t.number}</span>
                    <span className="text-sm text-gray-200 flex-1 truncate">{t.title}</span>
                    <span className={clsx('text-[10px] px-1.5 py-0.5 rounded-full',
                      t.state === 'open' ? 'text-red-300 bg-red-900/30' :
                      t.state === 'pending' ? 'text-orange-300 bg-orange-900/30' :
                      t.state === 'closed' ? 'text-emerald-300 bg-emerald-900/30' :
                      'text-gray-400 bg-gray-800/60'
                    )}>{t.state}</span>
                    <span className="text-xs text-gray-500">{t.created_at ? new Date(t.created_at).toLocaleDateString('fr-FR') : ''}</span>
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
                <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                  <h2 className="text-base font-semibold text-white">Ouvrir un ticket</h2>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Titre</label>
                    <input
                      className="field w-full"
                      value={newTicketForm.title}
                      onChange={e => setNewTicketForm(p => ({ ...p, title: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Description</label>
                    <textarea
                      className="field-area w-full resize-none"
                      value={newTicketForm.body}
                      onChange={e => setNewTicketForm(p => ({ ...p, body: e.target.value }))}
                      placeholder={`VM: ${currentVm?.name ?? 'VM'} (ID: ${vmidNum})\nCluster: ${clusterId}`}
                    />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setShowTicketModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid var(--line)' }}>Annuler</button>
                    <button onClick={handleCreateTicket} disabled={creatingTicket || !newTicketForm.title} className="btn bp">
                      {creatingTicket ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                      Créer le ticket
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Copilot suggestions */}
            <div className="mt-4 rounded-xl p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles size={14} className="text-harmony-400" />
                <span className="text-sm font-medium text-white">Suggestions KB</span>
                <span className="text-xs text-gray-500">tickets similaires résolus</span>
              </div>
              {kbSuggestions.length === 0 ? (
                <p className="text-xs text-gray-500">
                  Ouvrez un ticket ou tapez une description pour voir les solutions similaires.
                </p>
              ) : (
                <div className="space-y-2">
                  {kbSuggestions.map(s => (
                    <div key={s.id} className="rounded-lg p-3 cursor-pointer hover:bg-white/5 transition-colors"
                         style={{ border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}>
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
                  className="field flex-1"
                />
                <button onClick={handleKbSearch}
                  className="px-3 py-2 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                  style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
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
                  style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}
                >
                  {pfLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Actualiser
                </button>
              )}
            </div>

            {!pfConnected ? (
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
                        className="field w-full"
                      />
                    </div>
                  ))}
                </div>
                <button
                  onClick={handlePfConnect}
                  disabled={pfConnecting}
                  className="btn bp"
                >
                  {pfConnecting ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                  Connecter
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Status */}
                {pfStatus && (
                  <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase mb-3">Statut</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: 'Hostname', value: pfStatus.hostname },
                        { label: 'Version',  value: pfStatus.version },
                        { label: 'Uptime',   value: pfStatus.uptime },
                        { label: 'CPU',      value: pfStatus.cpu_load },
                      ].map(({ label, value }) => (
                        <div key={label} className="rounded-lg px-3 py-2.5" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
                          <p className="text-[10px] text-gray-500 mb-0.5">{label}</p>
                          <p className="text-sm text-gray-200 font-mono">{value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interfaces */}
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                    Interfaces ({pfIfaces.length})
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                        {['Nom', 'Description', 'Type', 'IP/Masque', 'Statut'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pfIfaces.map((iface, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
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
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between px-4 py-2" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                    <span className="text-xs font-semibold text-gray-500 uppercase">Règles Firewall ({pfRules.length})</span>
                    <button
                      onClick={() => setPfShowRuleForm(p => !p)}
                      className="flex items-center gap-1 text-xs text-harmony-400 hover:text-harmony-300"
                    >
                      <Plus size={11} /> Ajouter
                    </button>
                  </div>
                  {pfShowRuleForm && (
                    <div className="p-4 space-y-3" style={{ borderBottom: '1px solid var(--line)', backgroundColor: 'var(--bg)' }}>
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
                              className="field w-full"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button onClick={handlePfAddRule} className="btn bp">Ajouter</button>
                        <button onClick={() => setPfShowRuleForm(false)} className="px-3 py-1.5 rounded text-xs text-gray-400 hover:text-gray-200" style={{ border: '1px solid var(--line)' }}>Annuler</button>
                      </div>
                    </div>
                  )}
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                        {['Interface', 'Action', 'Proto', 'Source', 'Destination', 'Port', 'Description', ''].map(h => (
                          <th key={h} className="text-left px-3 py-2 text-xs text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pfRules.map((r, i) => (
                        <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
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
                          <td className="px-3 py-2 text-gray-400">{r.dst_port || ''}</td>
                          <td className="px-3 py-2 text-gray-500">{r.descr}</td>
                          <td className="px-3 py-2">
                            <button aria-label="Supprimer" onClick={() => handlePfDeleteRule(r.tracker)} className="text-red-500 hover:text-red-400">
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
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                    <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                      Baux DHCP ({pfLeases.length})
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                          {['IP', 'MAC', 'Hostname', 'Expire'].map(h => (
                            <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pfLeases.map((l, i) => (
                          <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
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
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                    <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase" style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                      Routes ({pfRoutes.length})
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                          {['Destination', 'Passerelle', 'Interface'].map(h => (
                            <th key={h} className="text-left px-4 py-2 text-xs text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pfRoutes.map((r, i) => {
                          const route = r as { destination?: string; gateway?: string; interface?: string }
                          return (
                            <tr key={i} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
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
            <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <textarea
                value={noteBody}
                onChange={e => setNoteBody(e.target.value)}
                placeholder="Ajouter une note (incident, maintenance, todo…)"
                rows={3}
                className="field-area w-full resize-none"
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
                  className="btn bp"
                >
                  {noteSending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Ajouter
                </button>
              </div>
            </div>

            {/* Liste des notes */}
            {notes.length === 0 ? (
              <div className="rounded-xl p-8 text-center" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                <MessageSquare size={32} className="text-gray-600 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucune note pour cette VM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {notes.map(note => (
                  <div key={note.id} className="rounded-xl px-4 py-3 group relative"
                    style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-5 h-5 rounded-full bg-harmony-600 flex items-center justify-center">
                        <span className="text-[9px] text-white font-bold">{note.author[0].toUpperCase()}</span>
                      </div>
                      <span className="text-xs font-medium text-harmony-300">{note.author}</span>
                      <span className="text-xs text-gray-500 ml-auto">
                        {new Date(note.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                      <button aria-label="Supprimer"
                        onClick={async () => {
                          if (!clusterId || !vmidNum) return
                          try {
                            await deleteVmNote(clusterId, vmidNum, note.id)
                            setNotes(prev => prev.filter(n => n.id !== note.id))
                          } catch (e) {
                            addToast(`Note non supprimée : ${errorMessage(e)}`, 'error')
                          }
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
