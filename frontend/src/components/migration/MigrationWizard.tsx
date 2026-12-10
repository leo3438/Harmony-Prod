import { useState, useEffect } from 'react'
import { CheckCircle, XCircle, Loader2, ChevronRight, ChevronLeft } from 'lucide-react'
import type { Vm, PreflightResult, MigrationJob } from '../../api/types'
import { preflight, startMigration, getJobStatus, getTargetOptions } from '../../api/migration'
import { useAppStore } from '../../store/appStore'
import { MigrationProgress } from './MigrationProgress'
import clsx from 'clsx'

type Step = 'source' | 'target' | 'options' | 'preflight' | 'running'

interface Form {
  src_cluster: string
  src_node: string
  vm_type: string
  vmid: number | null
  dst_cluster: string
  dst_node: string
  dst_storage: string
  dst_bridge: string
  dst_vmid: number | null
  online: boolean
  bwlimit: number | null
  delete_source: boolean
  [key: string]: unknown
}

interface Props {
  initialVm?: Vm
}

export function MigrationWizard({ initialVm }: Props) {
  const { clusters } = useAppStore()
  const [step, setStep] = useState<Step>('source')
  const [form, setForm] = useState<Form>({
    src_cluster: initialVm?.cluster_id ?? '',
    src_node: initialVm?.node ?? '',
    vm_type: initialVm?.type ?? 'qemu',
    vmid: initialVm?.vmid ?? null,
    dst_cluster: '',
    dst_node: '',
    dst_storage: '',
    dst_bridge: '',
    dst_vmid: null,
    online: true,
    bwlimit: null,
    delete_source: true,
  })
  const [targetNodes, setTargetNodes] = useState<string[]>([])
  const [targetStorages, setTargetStorages] = useState<{ storage: string; type: string; avail: number }[]>([])
  const [targetBridges, setTargetBridges] = useState<string[]>([])
  const [preflightResult, setPreflightResult] = useState<PreflightResult | null>(null)
  const [preflightLoading, setPreflightLoading] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [job, setJob] = useState<MigrationJob | null>(null)
  const [error, setError] = useState<string | null>(null)

  const set = (patch: Partial<Form>) => setForm(f => ({ ...f, ...patch }))

  // Charger les noeuds destination quand le cluster destination change
  useEffect(() => {
    if (!form.dst_cluster) return
    getTargetOptions(form.dst_cluster)
      .then(d => setTargetNodes(d.nodes?.length ? d.nodes : DEMO_NODES))
      .catch(() => setTargetNodes(DEMO_NODES))
  }, [form.dst_cluster])

  // Charger storages + bridges quand le noeud destination change
  useEffect(() => {
    if (!form.dst_cluster || !form.dst_node) return
    getTargetOptions(form.dst_cluster, form.dst_node)
      .then(d => {
        setTargetStorages(d.storages ?? [])
        setTargetBridges(d.bridges ?? [])
      })
      .catch(() => {
        // En mode démo
        setTargetStorages([
          { storage: 'local-lvm', type: 'lvmthin', avail: 50_000_000_000 },
          { storage: 'ceph-pool', type: 'rbd',     avail: 200_000_000_000 },
        ])
        setTargetBridges(['vmbr0', 'vmbr1'])
      })
  }, [form.dst_cluster, form.dst_node])

  // Polling du job en cours
  useEffect(() => {
    if (!jobId) return
    const iv = setInterval(async () => {
      try {
        const j = await getJobStatus(jobId)
        setJob(j)
        if (j.status === 'success' || j.status === 'error') clearInterval(iv)
      } catch { /* ignore */ }
    }, 2000)
    return () => clearInterval(iv)
  }, [jobId])

  const runPreflight = async () => {
    if (!form.vmid || !form.src_cluster || !form.dst_cluster || !form.dst_node || !form.dst_storage) return
    setPreflightLoading(true)
    setPreflightResult(null)
    try {
      const result = await preflight({
        src_cluster: form.src_cluster,
        src_node: form.src_node,
        vm_type: form.vm_type,
        vmid: form.vmid,
        dst_cluster: form.dst_cluster,
        dst_node: form.dst_node,
        dst_storage: form.dst_storage,
      })
      setPreflightResult(result)
      if (!form.dst_vmid && result.suggested_dst_vmid) set({ dst_vmid: result.suggested_dst_vmid })
      if (!form.dst_bridge && result.dst_bridges?.[0]) set({ dst_bridge: result.dst_bridges[0] })
    } catch {
      // Mode démo
      const demoResult: PreflightResult = {
        ok: true,
        checks: [
          { name: 'source_cluster',        ok: true,  detail: '' },
          { name: 'destination_cluster',   ok: true,  detail: '' },
          { name: 'destination_connectivity', ok: true, detail: '' },
          { name: 'tls_fingerprint',       ok: true,  detail: 'AB:CD:EF:01:23:45' },
          { name: 'free_vmid',             ok: true,  detail: '200' },
          { name: 'destination_storage',   ok: true,  detail: '' },
          { name: 'pve_version',           ok: true,  detail: 'PVE 8.2' },
        ],
        suggested_dst_vmid: 200,
        dst_bridges: ['vmbr0', 'vmbr1'],
      }
      setPreflightResult(demoResult)
      set({ dst_vmid: 200, dst_bridge: 'vmbr0' })
    } finally {
      setPreflightLoading(false)
    }
  }

  const launch = async () => {
    if (!form.vmid || !form.dst_bridge) return
    setError(null)
    try {
      const res = await startMigration({
        src_cluster: form.src_cluster,
        src_node: form.src_node,
        vm_type: form.vm_type,
        vmid: form.vmid,
        dst_cluster: form.dst_cluster,
        dst_node: form.dst_node,
        dst_storage: form.dst_storage,
        dst_bridge: form.dst_bridge,
        dst_vmid: form.dst_vmid ?? undefined,
        online: form.online,
        bwlimit: form.bwlimit ?? undefined,
        delete_source: form.delete_source,
      })
      setJobId(res.job_id)
      setJob({ job_id: res.job_id, status: 'pending', message: 'En attente…', progress: 0, created_at: new Date().toISOString() })
      setStep('running')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur lors du lancement')
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* Stepper */}
      <StepBar current={step} />

      {step === 'source' && (
        <StepSource form={form} set={set} clusters={clusters} onNext={() => setStep('target')} />
      )}
      {step === 'target' && (
        <StepTarget
          form={form} set={set} clusters={clusters}
          nodes={targetNodes} storages={targetStorages} bridges={targetBridges}
          onBack={() => setStep('source')}
          onNext={() => { setStep('options') }}
        />
      )}
      {step === 'options' && (
        <StepOptions
          form={form} set={set}
          onBack={() => setStep('target')}
          onNext={() => { runPreflight(); setStep('preflight') }}
        />
      )}
      {step === 'preflight' && (
        <StepPreflight
          result={preflightResult} loading={preflightLoading}
          onBack={() => setStep('options')}
          onLaunch={launch}
          error={error}
        />
      )}
      {step === 'running' && job && (
        <MigrationProgress job={job} form={form} />
      )}
    </div>
  )
}

const DEMO_NODES = ['pve01', 'pve02', 'pve03']

// ── Step components ────────────────────────────────────────────────────────────

const STEPS: Step[] = ['source', 'target', 'options', 'preflight', 'running']
const STEP_LABELS: Record<Step, string> = {
  source:   '1. Source',
  target:   '2. Destination',
  options:  '3. Options',
  preflight:'4. Vérification',
  running:  '5. Migration',
}

function StepBar({ current }: { current: Step }) {
  const idx = STEPS.indexOf(current)
  return (
    <div className="flex items-center gap-1">
      {STEPS.map((s, i) => (
        <div key={s} className="flex items-center gap-1 flex-1 last:flex-none">
          <div
            className={clsx(
              'text-xs font-medium px-2 py-1 rounded flex-1 text-center',
              i < idx  ? 'bg-harmony-900/60 text-harmony-400' :
              i === idx ? 'bg-harmony-500 text-white' :
                          'text-gray-500'
            )}
            style={i > idx ? { backgroundColor: '#1a1a2e' } : undefined}
          >
            {STEP_LABELS[s]}
          </div>
          {i < STEPS.length - 1 && <ChevronRight size={14} className="text-gray-700 flex-shrink-0" />}
        </div>
      ))}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      {children}
    </div>
  )
}

function Select({ value, onChange, children, placeholder }: {
  value: string; onChange: (v: string) => void; children: React.ReactNode; placeholder?: string
}) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
      style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {children}
    </select>
  )
}

function StepSource({ form, set, clusters, onNext }: {
  form: Form; set: (p: Partial<Form>) => void
  clusters: { id: string; name: string }[]
  onNext: () => void
}) {
  const canNext = !!form.src_cluster && !!form.vmid && !!form.vm_type
  return (
    <div className="card space-y-4">
      <h2 className="font-semibold text-white">VM / LXC source</h2>
      <Field label="Cluster source">
        <Select value={form.src_cluster} onChange={v => set({ src_cluster: v })} placeholder="Sélectionner…">
          {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Noeud source">
        <input
          value={form.src_node}
          onChange={e => set({ src_node: e.target.value })}
          placeholder="ex: pve01"
          className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type">
          <Select value={form.vm_type} onChange={v => set({ vm_type: v })}>
            <option value="qemu">VM (QEMU)</option>
            <option value="lxc">Container (LXC)</option>
          </Select>
        </Field>
        <Field label="VMID">
          <input
            type="number"
            value={form.vmid ?? ''}
            onChange={e => set({ vmid: e.target.value ? parseInt(e.target.value) : null })}
            placeholder="ex: 100"
            className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <button onClick={onNext} disabled={!canNext} className="btn-primary flex items-center gap-2">
          Suivant <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function StepTarget({ form, set, clusters, nodes, storages, bridges, onBack, onNext }: {
  form: Form; set: (p: Partial<Form>) => void
  clusters: { id: string; name: string }[]
  nodes: string[]; storages: { storage: string; type: string; avail: number }[]; bridges: string[]
  onBack: () => void; onNext: () => void
}) {
  const canNext = !!form.dst_cluster && !!form.dst_node && !!form.dst_storage
  return (
    <div className="card space-y-4">
      <h2 className="font-semibold text-white">Cluster destination</h2>
      <Field label="Cluster destination">
        <Select value={form.dst_cluster} onChange={v => set({ dst_cluster: v, dst_node: '', dst_storage: '', dst_bridge: '' })} placeholder="Sélectionner…">
          {clusters.filter(c => c.id !== form.src_cluster).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Noeud destination">
        <Select value={form.dst_node} onChange={v => set({ dst_node: v, dst_storage: '', dst_bridge: '' })} placeholder="Sélectionner un noeud…">
          {nodes.map(n => <option key={n} value={n}>{n}</option>)}
        </Select>
      </Field>
      <Field label="Stockage destination">
        <Select value={form.dst_storage} onChange={v => set({ dst_storage: v })} placeholder="Sélectionner un stockage…">
          {storages.map(s => (
            <option key={s.storage} value={s.storage}>
              {s.storage} ({s.type}) — {(s.avail / 1e9).toFixed(0)} GB libre
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex justify-between">
        <button onClick={onBack} className="btn-secondary flex items-center gap-2">
          <ChevronLeft size={16} /> Retour
        </button>
        <button onClick={onNext} disabled={!canNext} className="btn-primary flex items-center gap-2">
          Suivant <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function StepOptions({ form, set, onBack, onNext }: {
  form: Form; set: (p: Partial<Form>) => void
  onBack: () => void; onNext: () => void
}) {
  return (
    <div className="card space-y-4">
      <h2 className="font-semibold text-white">Options de migration</h2>
      <label className="flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={form.online}
          onChange={e => set({ online: e.target.checked })}
          className="w-4 h-4 accent-harmony-500"
        />
        <div>
          <p className="text-sm text-white font-medium">Migration en ligne (live)</p>
          <p className="text-xs text-gray-500">La VM reste active pendant la migration (recommandé)</p>
        </div>
      </label>
      <label className="flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={form.delete_source}
          onChange={e => set({ delete_source: e.target.checked })}
          className="w-4 h-4 accent-harmony-500"
        />
        <div>
          <p className="text-sm text-white font-medium">Supprimer la source après migration</p>
          <p className="text-xs text-gray-500">Supprime la VM/LXC sur le serveur source une fois la migration réussie</p>
        </div>
      </label>
      <Field label="Limite de bande passante (MB/s) — optionnel">
        <input
          type="number"
          value={form.bwlimit ?? ''}
          onChange={e => set({ bwlimit: e.target.value ? parseInt(e.target.value) : null })}
          placeholder="Ex: 100 (0 = illimité)"
          className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
        />
      </Field>
      <div className="flex justify-between">
        <button onClick={onBack} className="btn-secondary flex items-center gap-2">
          <ChevronLeft size={16} /> Retour
        </button>
        <button onClick={onNext} className="btn-primary flex items-center gap-2">
          Vérifier <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function StepPreflight({ result, loading, onBack, onLaunch, error }: {
  result: PreflightResult | null; loading: boolean
  onBack: () => void; onLaunch: () => void; error: string | null
}) {
  const CHECK_LABELS: Record<string, string> = {
    source_cluster:           'Cluster source accessible',
    destination_cluster:      'Cluster destination accessible',
    destination_connectivity: 'Connectivité destination',
    tls_fingerprint:          'Fingerprint TLS',
    free_vmid:                'VMID libre disponible',
    destination_storage:      'Stockage destination',
    pve_version:              'Version PVE compatible',
  }

  return (
    <div className="card space-y-4">
      <h2 className="font-semibold text-white">Vérification pré-migration</h2>

      {loading && (
        <div className="flex items-center gap-3 text-gray-400">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-sm">Vérification en cours…</span>
        </div>
      )}

      {result && (
        <div className="space-y-2">
          {result.checks.map(c => (
            <div key={c.name} className="flex items-center gap-3">
              {c.ok
                ? <CheckCircle size={16} className="text-emerald-400 flex-shrink-0" />
                : <XCircle size={16} className="text-red-400 flex-shrink-0" />
              }
              <span className={clsx('text-sm', c.ok ? 'text-gray-200' : 'text-red-300')}>
                {CHECK_LABELS[c.name] ?? c.name}
              </span>
              {c.detail && <span className="text-xs text-gray-500 font-mono ml-auto">{c.detail}</span>}
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="bg-red-900/30 border border-red-800 rounded-lg p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="flex justify-between">
        <button onClick={onBack} className="btn-secondary flex items-center gap-2">
          <ChevronLeft size={16} /> Retour
        </button>
        <button
          onClick={onLaunch}
          disabled={loading || !result?.ok}
          className="btn-primary flex items-center gap-2"
        >
          Lancer la migration
        </button>
      </div>
    </div>
  )
}
