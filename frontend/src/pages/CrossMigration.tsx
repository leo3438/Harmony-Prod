import { useState, useEffect, useCallback } from 'react'
import {
  Shuffle, ChevronRight, ChevronLeft, Plus, Trash2,
  CheckCircle2, XCircle, Clock, Loader2, AlertTriangle, RefreshCw,
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { HypervisorBadge } from '../components/ui/HypervisorBadge'
import type { HypervisorType } from '../api/types'
import {
  listMigrationJobs,
  createMigrationJob,
  getMigrationJob,
  deleteMigrationJob,
} from '../api/crossmigration'
import type { CrossMigrationJob, MigrationStep, StepStatus, CreateMigrationPayload } from '../api/crossmigration'

// ─── Demo data ───────────────────────────────────────────────────────────────

const DEMO_JOBS: CrossMigrationJob[] = [
  {
    id: 'mig-1',
    status: 'done',
    source_cluster: 'vmware-prod',
    source_vmid: 'vm-42',
    source_node: 'esxi-01',
    source_type: 'vmware',
    target_cluster: 'pve-prod',
    target_vmid: 150,
    target_node: 'pve',
    target_storage: 'local-lvm',
    strategy: 'vmware_to_proxmox',
    network_mapping: { 'vSwitch0': 'vmbr0' },
    options: { start_after: true },
    steps: [
      { name: 'stop_vm',       status: 'done', message: 'VM arrêtée',             created_at: '...', updated_at: '...' },
      { name: 'get_vm_info',   status: 'done', message: '4 vCPU, 8192MB RAM',     created_at: '...', updated_at: '...' },
      { name: 'transfer_disk', status: 'done', message: 'Disque 32GB transféré',  created_at: '...', updated_at: '...' },
      { name: 'convert_disk',  status: 'done', message: 'VMDK → QCOW2',           created_at: '...', updated_at: '...' },
      { name: 'create_vm',     status: 'done', message: 'VM #150 créée',          created_at: '...', updated_at: '...' },
      { name: 'import_disk',   status: 'done', message: 'Disque importé',         created_at: '...', updated_at: '...' },
      { name: 'configure_boot',status: 'done', message: 'Boot configuré',         created_at: '...', updated_at: '...' },
      { name: 'start_vm',      status: 'done', message: 'VM démarrée',            created_at: '...', updated_at: '...' },
    ],
    created_at: new Date(Date.now() - 3600000).toISOString(),
    updated_at: new Date(Date.now() - 3000000).toISOString(),
  },
  {
    id: 'mig-2',
    status: 'running',
    source_cluster: 'kvm-infra',
    source_vmid: 'ubuntu-web',
    source_node: 'kvm-host-01',
    source_type: 'libvirt',
    target_cluster: 'pve-prod',
    target_vmid: 151,
    target_node: 'pve',
    target_storage: 'local-lvm',
    strategy: 'kvm_to_proxmox',
    network_mapping: { 'br0': 'vmbr0' },
    options: { start_after: false },
    steps: [
      { name: 'stop_vm',       status: 'done',    message: 'VM arrêtée',                                          created_at: '...', updated_at: '...' },
      { name: 'get_disk_info', status: 'done',    message: '/var/lib/libvirt/images/ubuntu-web.qcow2',            created_at: '...', updated_at: '...' },
      { name: 'transfer_disk', status: 'running', message: 'Transfert en cours...',                               created_at: '...', updated_at: '...' },
      { name: 'convert_disk',  status: 'pending', message: '',                                                    created_at: '...', updated_at: '...' },
      { name: 'create_vm',     status: 'pending', message: '',                                                    created_at: '...', updated_at: '...' },
      { name: 'import_disk',   status: 'pending', message: '',                                                    created_at: '...', updated_at: '...' },
    ],
    created_at: new Date(Date.now() - 600000).toISOString(),
    updated_at: new Date(Date.now() - 30000).toISOString(),
  },
]

// ─── Step labels ──────────────────────────────────────────────────────────────

const STEP_LABELS: Record<string, string> = {
  stop_vm:       'Arrêt VM source',
  get_vm_info:   'Lecture configuration',
  get_disk_info: 'Détection disques',
  get_disk_paths:'Chemins disques',
  transfer_disk: 'Transfert disque',
  convert_disk:  'Conversion format',
  export_vm:     'Export VM',
  extract_disk:  'Extraction disque',
  create_vm:     'Création VM cible',
  import_disk:   'Import disque',
  configure_boot:'Configuration boot',
  configure:     'Configuration réseau',
  cleanup:       'Nettoyage fichiers',
  cleanup_pve:   'Nettoyage PVE',
  create_domain: 'Définition domaine KVM',
  start_vm:      'Démarrage VM',
}

// ─── Strategy detection ───────────────────────────────────────────────────────

function detectStrategy(sourceType: string, targetType: string): string {
  if (sourceType === 'vmware' && targetType === 'proxmox') return 'vmware_to_proxmox'
  if (sourceType === 'libvirt' && targetType === 'proxmox') return 'kvm_to_proxmox'
  if (sourceType === 'proxmox' && targetType === 'libvirt') return 'proxmox_to_kvm'
  if (sourceType === 'xcpng' && targetType === 'proxmox') return 'xcpng_to_proxmox'
  return 'unknown'
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: CrossMigrationJob['status'] }) {
  const cfg = {
    pending: { label: 'En attente', color: '#9ca3af', bg: 'rgba(156,163,175,0.15)' },
    running: { label: 'En cours',   color: '#3b82f6', bg: 'rgba(59,130,246,0.15)' },
    done:    { label: 'Terminé',    color: '#22c55e', bg: 'rgba(34,197,94,0.15)'  },
    error:   { label: 'Erreur',     color: '#ef4444', bg: 'rgba(239,68,68,0.15)'  },
  }[status] ?? { label: status, color: '#9ca3af', bg: 'rgba(156,163,175,0.15)' }

  return (
    <span
      className="text-[11px] font-semibold px-2 py-0.5 rounded inline-flex items-center gap-1"
      style={{ color: cfg.color, backgroundColor: cfg.bg }}
    >
      {status === 'running' && <Loader2 size={10} className="animate-spin" />}
      {cfg.label}
    </span>
  )
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === 'done')    return <CheckCircle2 size={16} className="text-green-400 flex-shrink-0" />
  if (status === 'error')   return <XCircle      size={16} className="text-red-400 flex-shrink-0" />
  if (status === 'running') return <Loader2      size={16} className="text-blue-400 animate-spin flex-shrink-0" />
  return <Clock size={16} className="text-gray-500 flex-shrink-0" />
}

function ProgressBar({ steps }: { steps: MigrationStep[] }) {
  if (!steps.length) return null
  const done = steps.filter(s => s.status === 'done').length
  const pct = Math.round((done / steps.length) * 100)
  return (
    <div className="flex items-center gap-2 text-xs text-gray-400">
      <div className="flex-1 h-1.5 rounded-full bg-gray-700">
        <div
          className="h-1.5 rounded-full bg-blue-500 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-14 text-right">{done}/{steps.length}</span>
    </div>
  )
}

// ─── Job detail panel ─────────────────────────────────────────────────────────

function JobDetail({ job }: { job: CrossMigrationJob }) {
  return (
    <div className="mt-3 pl-4 border-l border-gray-700 space-y-1.5">
      {job.error && (
        <div className="flex items-start gap-2 text-red-400 text-xs bg-red-900/20 rounded p-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <span>{job.error}</span>
        </div>
      )}
      {job.steps.map((step, i) => (
        <div key={i} className="flex items-start gap-2 text-sm">
          <StepIcon status={step.status} />
          <div className="flex-1 min-w-0">
            <span className="text-gray-200">{STEP_LABELS[step.name] ?? step.name}</span>
            {step.message && (
              <span className="text-gray-500 text-xs ml-2">{step.message}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Jobs list ────────────────────────────────────────────────────────────────

function JobsList({
  jobs,
  onDelete,
  onRefresh,
}: {
  jobs: CrossMigrationJob[]
  onDelete: (id: string) => void
  onRefresh: () => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const clusters = useAppStore(s => s.clusters)

  const getClusterType = (id: string): HypervisorType => {
    const c = clusters.find(c => c.id === id)
    return (c?.type as HypervisorType) ?? 'proxmox'
  }

  const fmtDate = (iso: string) => {
    try { return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) }
    catch { return iso }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-gray-300">
          Jobs ({jobs.length})
        </h2>
        <button
          onClick={onRefresh}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-200 transition-colors"
        >
          <RefreshCw size={12} /> Actualiser
        </button>
      </div>

      {jobs.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-8">Aucun job de migration</p>
      )}

      {jobs.map(job => (
        <div
          key={job.id}
          className="rounded-lg border p-3"
          style={{ backgroundColor: '#0d1117', borderColor: '#2a2a4a' }}
        >
          <div className="flex items-start gap-3">
            {/* Expand toggle */}
            <button
              onClick={() => setExpanded(exp => exp === job.id ? null : job.id)}
              className="mt-0.5 text-gray-500 hover:text-gray-300 flex-shrink-0"
            >
              {expanded === job.id
                ? <ChevronLeft size={14} />
                : <ChevronRight size={14} />}
            </button>

            <div className="flex-1 min-w-0 space-y-2">
              {/* Row 1: status + route */}
              <div className="flex items-center gap-2 flex-wrap">
                <StatusBadge status={job.status} />
                <div className="flex items-center gap-1.5 text-sm">
                  <HypervisorBadge type={getClusterType(job.source_cluster)} />
                  <span className="text-gray-300 font-mono">{job.source_cluster}</span>
                  <span className="text-gray-600">›</span>
                  <span className="text-gray-300 font-mono">{job.source_vmid}</span>
                </div>
                <span className="text-gray-600">→</span>
                <div className="flex items-center gap-1.5 text-sm">
                  <HypervisorBadge type={getClusterType(job.target_cluster)} />
                  <span className="text-gray-300 font-mono">{job.target_cluster}</span>
                  <span className="text-gray-600">›</span>
                  <span className="text-gray-300 font-mono">{job.target_vmid}</span>
                </div>
              </div>

              {/* Row 2: strategy + date + progress */}
              <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500">
                <span
                  className="px-1.5 py-0.5 rounded font-mono"
                  style={{ backgroundColor: '#1a1a2e', color: '#7c83ff' }}
                >
                  {job.strategy}
                </span>
                <span>{fmtDate(job.created_at)}</span>
              </div>

              {job.steps.length > 0 && <ProgressBar steps={job.steps} />}
            </div>

            {/* Delete */}
            <button
              onClick={() => onDelete(job.id)}
              className="text-gray-600 hover:text-red-400 transition-colors flex-shrink-0"
              title="Supprimer"
            >
              <Trash2 size={14} />
            </button>
          </div>

          {expanded === job.id && <JobDetail job={job} />}
        </div>
      ))}
    </div>
  )
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

interface WizardState {
  // Step 1
  source_cluster: string
  source_vmid: string
  source_node: string
  source_type: string
  // Step 2
  target_cluster: string
  target_vmid: string
  target_node: string
  target_storage: string
  // Step 3
  network_mapping: { src: string; dst: string }[]
  start_after: boolean
}

const EMPTY_WIZARD: WizardState = {
  source_cluster: '',
  source_vmid: '',
  source_node: '',
  source_type: '',
  target_cluster: '',
  target_vmid: '200',
  target_node: 'pve',
  target_storage: 'local-lvm',
  network_mapping: [{ src: 'net0', dst: 'vmbr0' }],
  start_after: false,
}

function WizardStep1({
  state, onChange,
}: {
  state: WizardState
  onChange: (patch: Partial<WizardState>) => void
}) {
  const clusters = useAppStore(s => s.clusters)

  const selectedCluster = clusters.find(c => c.id === state.source_cluster)
  const sourceType = selectedCluster?.type ?? ''
  const strategy = state.target_cluster
    ? detectStrategy(sourceType, clusters.find(c => c.id === state.target_cluster)?.type ?? '')
    : '—'

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-gray-200">Étape 1 — Source</h3>

      <div className="space-y-1">
        <label className="text-xs text-gray-400">Cluster source</label>
        <select
          className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
          value={state.source_cluster}
          onChange={e => {
            const c = clusters.find(cl => cl.id === e.target.value)
            onChange({ source_cluster: e.target.value, source_type: c?.type ?? '' })
          }}
        >
          <option value="">— Sélectionner —</option>
          {clusters.map(c => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.type ?? 'proxmox'})
            </option>
          ))}
        </select>
        {selectedCluster && (
          <div className="flex items-center gap-2 pt-1">
            <HypervisorBadge type={selectedCluster.type as HypervisorType} />
            <span className="text-xs text-gray-500">{selectedCluster.host}</span>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-xs text-gray-400">VMID / Nom VM</label>
        <input
          type="text"
          placeholder="ex: vm-42, ubuntu-web, 100"
          className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
          value={state.source_vmid}
          onChange={e => onChange({ source_vmid: e.target.value })}
        />
      </div>

      <div className="space-y-1">
        <label className="text-xs text-gray-400">Noeud source</label>
        <input
          type="text"
          placeholder="ex: esxi-01, kvm-host-01"
          className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
          value={state.source_node}
          onChange={e => onChange({ source_node: e.target.value })}
        />
      </div>

      {state.source_cluster && state.target_cluster && (
        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span>Stratégie détectée :</span>
          <span
            className="px-1.5 py-0.5 rounded font-mono"
            style={{ backgroundColor: '#1a1a2e', color: '#7c83ff' }}
          >
            {strategy}
          </span>
        </div>
      )}
    </div>
  )
}

function WizardStep2({
  state, onChange,
}: {
  state: WizardState
  onChange: (patch: Partial<WizardState>) => void
}) {
  const clusters = useAppStore(s => s.clusters)
  const proxmoxLike = clusters.filter(c => c.type === 'proxmox' || c.type === 'libvirt')

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-gray-200">Étape 2 — Destination</h3>

      <div className="space-y-1">
        <label className="text-xs text-gray-400">Cluster cible (Proxmox / KVM)</label>
        <select
          className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
          value={state.target_cluster}
          onChange={e => onChange({ target_cluster: e.target.value })}
        >
          <option value="">— Sélectionner —</option>
          {proxmoxLike.map(c => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.type})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs text-gray-400">Nouveau VMID</label>
          <input
            type="number"
            className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
            value={state.target_vmid}
            onChange={e => onChange({ target_vmid: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-gray-400">Noeud PVE cible</label>
          <input
            type="text"
            placeholder="pve"
            className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
            value={state.target_node}
            onChange={e => onChange({ target_node: e.target.value })}
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-xs text-gray-400">Storage cible</label>
        <input
          type="text"
          placeholder="local-lvm"
          className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-harmony-400"
          value={state.target_storage}
          onChange={e => onChange({ target_storage: e.target.value })}
        />
      </div>
    </div>
  )
}

function WizardStep3({
  state, onChange,
}: {
  state: WizardState
  onChange: (patch: Partial<WizardState>) => void
}) {
  const addMapping = () =>
    onChange({ network_mapping: [...state.network_mapping, { src: '', dst: 'vmbr0' }] })

  const updateMapping = (i: number, field: 'src' | 'dst', val: string) => {
    const m = state.network_mapping.map((row, idx) => idx === i ? { ...row, [field]: val } : row)
    onChange({ network_mapping: m })
  }

  const removeMapping = (i: number) =>
    onChange({ network_mapping: state.network_mapping.filter((_, idx) => idx !== i) })

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-gray-200">Étape 3 — Mapping réseau & Options</h3>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs text-gray-400">Mapping réseau</label>
          <button
            onClick={addMapping}
            className="flex items-center gap-1 text-xs text-harmony-400 hover:text-harmony-300"
          >
            <Plus size={12} /> Ajouter interface
          </button>
        </div>

        {state.network_mapping.map((row, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="text"
              placeholder="net0, vSwitch0, br0..."
              className="flex-1 bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-harmony-400"
              value={row.src}
              onChange={e => updateMapping(i, 'src', e.target.value)}
            />
            <span className="text-gray-500 text-xs">→</span>
            <input
              type="text"
              placeholder="vmbr0"
              className="flex-1 bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-harmony-400"
              value={row.dst}
              onChange={e => updateMapping(i, 'dst', e.target.value)}
            />
            <button
              onClick={() => removeMapping(i)}
              className="text-gray-600 hover:text-red-400 flex-shrink-0"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            className="sr-only peer"
            checked={state.start_after}
            onChange={e => onChange({ start_after: e.target.checked })}
          />
          <div className="w-9 h-5 bg-gray-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-harmony-500" />
        </label>
        <span className="text-sm text-gray-300">Démarrer la VM après migration</span>
      </div>
    </div>
  )
}

function WizardStep4({
  state,
  clusters,
  onSubmit,
  loading,
}: {
  state: WizardState
  clusters: { id: string; name: string; type?: string }[]
  onSubmit: () => void
  loading: boolean
}) {
  const srcCluster = clusters.find(c => c.id === state.source_cluster)
  const dstCluster = clusters.find(c => c.id === state.target_cluster)
  const strategy = detectStrategy(srcCluster?.type ?? '', dstCluster?.type ?? '')

  const Row = ({ label, value }: { label: string; value: string }) => (
    <div className="flex items-center justify-between py-1 border-b border-gray-800">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-xs text-gray-200 font-mono">{value}</span>
    </div>
  )

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-gray-200">Étape 4 — Confirmation</h3>

      <div className="rounded-lg p-3 space-y-0.5" style={{ backgroundColor: '#0d1117', border: '1px solid #2a2a4a' }}>
        <Row label="Source cluster" value={state.source_cluster || '—'} />
        <Row label="VM source" value={state.source_vmid || '—'} />
        <Row label="Noeud source" value={state.source_node || '—'} />
        <Row label="Cluster cible" value={state.target_cluster || '—'} />
        <Row label="VMID cible" value={state.target_vmid} />
        <Row label="Noeud cible" value={state.target_node} />
        <Row label="Storage" value={state.target_storage} />
        <Row label="Démarrer après" value={state.start_after ? 'Oui' : 'Non'} />
      </div>

      <div className="flex items-center gap-2 text-xs text-gray-400">
        <span>Stratégie :</span>
        <span
          className="px-1.5 py-0.5 rounded font-mono"
          style={{ backgroundColor: '#1a1a2e', color: '#7c83ff' }}
        >
          {strategy}
        </span>
      </div>

      {state.network_mapping.length > 0 && (
        <div className="space-y-1">
          <span className="text-xs text-gray-400">Mapping réseau :</span>
          {state.network_mapping.map((row, i) => (
            <div key={i} className="flex items-center gap-2 text-xs text-gray-300 font-mono">
              <span>{row.src || '—'}</span>
              <span className="text-gray-600">→</span>
              <span>{row.dst || '—'}</span>
            </div>
          ))}
        </div>
      )}

      <button
        onClick={onSubmit}
        disabled={loading}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
        style={{ backgroundColor: '#6366f1', color: 'white' }}
      >
        {loading ? <Loader2 size={16} className="animate-spin" /> : <Shuffle size={16} />}
        {loading ? 'Lancement...' : 'Lancer la migration'}
      </button>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function CrossMigration() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)

  const [tab, setTab] = useState<'new' | 'jobs'>('jobs')
  const [wizardStep, setWizardStep] = useState(0)
  const [wizardState, setWizardState] = useState<WizardState>(EMPTY_WIZARD)
  const [wizardLoading, setWizardLoading] = useState(false)

  const [jobs, setJobs] = useState<CrossMigrationJob[]>(DEMO_JOBS)
  const [jobsLoading, setJobsLoading] = useState(false)

  // Patch wizard state
  const patchWizard = (patch: Partial<WizardState>) =>
    setWizardState(s => ({ ...s, ...patch }))

  // Load jobs
  const loadJobs = useCallback(async () => {
    setJobsLoading(true)
    try {
      const data = await listMigrationJobs()
      setJobs(data.length ? data : DEMO_JOBS)
    } catch {
      // keep demo data
    } finally {
      setJobsLoading(false)
    }
  }, [])

  useEffect(() => { loadJobs() }, [loadJobs])

  // Polling for running jobs
  useEffect(() => {
    const runningJobs = jobs.filter(j => j.status === 'running')
    if (!runningJobs.length) return

    const interval = setInterval(async () => {
      try {
        const updated = await Promise.all(
          runningJobs.map(j => getMigrationJob(j.id).catch(() => j))
        )
        setJobs(prev =>
          prev.map(j => {
            const u = updated.find(u => u.id === j.id)
            return u ?? j
          })
        )
      } catch {
        // ignore
      }
    }, 2000)

    return () => clearInterval(interval)
  }, [jobs])

  // Delete job
  const handleDelete = async (id: string) => {
    try {
      await deleteMigrationJob(id)
      setJobs(prev => prev.filter(j => j.id !== id))
      addToast('Job supprimé', 'success')
    } catch {
      setJobs(prev => prev.filter(j => j.id !== id))
    }
  }

  // Submit wizard
  const handleSubmit = async () => {
    setWizardLoading(true)
    try {
      const mapping: Record<string, string> = {}
      for (const { src, dst } of wizardState.network_mapping) {
        if (src) mapping[src] = dst
      }

      const payload: CreateMigrationPayload = {
        source_cluster: wizardState.source_cluster,
        source_vmid: wizardState.source_vmid,
        source_node: wizardState.source_node,
        source_type: wizardState.source_type,
        target_cluster: wizardState.target_cluster,
        target_vmid: parseInt(wizardState.target_vmid, 10) || 200,
        target_node: wizardState.target_node,
        target_storage: wizardState.target_storage,
        network_mapping: mapping,
        options: { start_after: wizardState.start_after },
      }

      const job = await createMigrationJob(payload)
      setJobs(prev => [job, ...prev])
      addToast(`Job ${job.id} créé avec succès`, 'success')
      setTab('jobs')
      setWizardStep(0)
      setWizardState(EMPTY_WIZARD)
    } catch {
      addToast('Erreur lors de la création du job', 'error')
    } finally {
      setWizardLoading(false)
    }
  }

  const steps = [
    { label: 'Source' },
    { label: 'Destination' },
    { label: 'Réseau' },
    { label: 'Confirmation' },
  ]

  const canNext = () => {
    if (wizardStep === 0) return !!wizardState.source_cluster && !!wizardState.source_vmid && !!wizardState.source_node
    if (wizardStep === 1) return !!wizardState.target_cluster && !!wizardState.target_vmid && !!wizardState.target_node && !!wizardState.target_storage
    return true
  }

  return (
    <div className="flex flex-col h-full p-6 space-y-4" style={{ color: '#e2e8f0' }}>
      {/* Header */}
      <div className="flex items-center gap-3">
        <Shuffle size={22} className="text-harmony-400" />
        <div>
          <h1 className="text-lg font-bold text-white">Migration inter-hyperviseur</h1>
          <p className="text-xs text-gray-500">VMware, KVM, XCP-ng → Proxmox et inversement</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ backgroundColor: '#0d1117' }}>
        {[
          { id: 'new' as const, label: 'Nouveau job' },
          { id: 'jobs' as const, label: `Jobs (${jobs.length})` },
        ].map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-1.5 rounded text-sm font-medium transition-colors ${
              tab === t.id
                ? 'bg-harmony-500/20 text-harmony-400'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'jobs' && (
          <div className="max-w-3xl">
            {jobsLoading ? (
              <div className="flex items-center justify-center py-12 text-gray-500">
                <Loader2 size={20} className="animate-spin mr-2" /> Chargement...
              </div>
            ) : (
              <JobsList jobs={jobs} onDelete={handleDelete} onRefresh={loadJobs} />
            )}
          </div>
        )}

        {tab === 'new' && (
          <div className="max-w-lg space-y-6">
            {/* Stepper */}
            <div className="flex items-center gap-0">
              {steps.map((s, i) => (
                <div key={i} className="flex items-center">
                  <div className="flex items-center gap-1.5">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                        i < wizardStep
                          ? 'bg-green-500 text-white'
                          : i === wizardStep
                          ? 'bg-harmony-500 text-white'
                          : 'bg-gray-700 text-gray-400'
                      }`}
                    >
                      {i < wizardStep ? <CheckCircle2 size={14} /> : i + 1}
                    </div>
                    <span className={`text-xs hidden sm:inline ${i === wizardStep ? 'text-gray-200' : 'text-gray-500'}`}>
                      {s.label}
                    </span>
                  </div>
                  {i < steps.length - 1 && (
                    <div className={`mx-2 h-px w-8 ${i < wizardStep ? 'bg-green-500' : 'bg-gray-700'}`} />
                  )}
                </div>
              ))}
            </div>

            {/* Step content */}
            <div
              className="rounded-xl p-5"
              style={{ backgroundColor: '#0d1117', border: '1px solid #2a2a4a' }}
            >
              {wizardStep === 0 && <WizardStep1 state={wizardState} onChange={patchWizard} />}
              {wizardStep === 1 && <WizardStep2 state={wizardState} onChange={patchWizard} />}
              {wizardStep === 2 && <WizardStep3 state={wizardState} onChange={patchWizard} />}
              {wizardStep === 3 && (
                <WizardStep4
                  state={wizardState}
                  clusters={clusters}
                  onSubmit={handleSubmit}
                  loading={wizardLoading}
                />
              )}
            </div>

            {/* Nav buttons */}
            <div className="flex items-center justify-between">
              <button
                onClick={() => setWizardStep(s => Math.max(0, s - 1))}
                disabled={wizardStep === 0}
                className="flex items-center gap-1 px-3 py-2 rounded text-sm text-gray-400 hover:text-gray-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft size={16} /> Précédent
              </button>

              {wizardStep < steps.length - 1 && (
                <button
                  onClick={() => setWizardStep(s => s + 1)}
                  disabled={!canNext()}
                  className="flex items-center gap-1 px-4 py-2 rounded text-sm font-medium disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  style={{ backgroundColor: '#6366f1', color: 'white' }}
                >
                  Suivant <ChevronRight size={16} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
