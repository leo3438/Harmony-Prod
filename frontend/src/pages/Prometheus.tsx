import { useState, useEffect, useRef } from 'react'
import {
  Activity, Copy, CheckCheck, RefreshCw, ChevronDown, ChevronRight,
  ExternalLink, Info, Loader2
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import clsx from 'clsx'

// ── Helpers ───────────────────────────────────────────────────────────────────

const BACKEND_BASE =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE
    ? (import.meta as any).env.VITE_API_BASE.replace('/api', '')
    : 'http://localhost:5000'

function useCopy() {
  const [copied, setCopied] = useState(false)
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    })
  }
  return { copied, copy }
}

function CopyBtn({ text, small }: { text: string; small?: boolean }) {
  const { copied, copy } = useCopy()
  return (
    <button
      onClick={() => copy(text)}
      title="Copier"
      className={clsx(
        'flex items-center gap-1 rounded transition-colors',
        small ? 'p-1 text-xs' : 'px-2 py-1 text-xs',
        copied
          ? 'text-emerald-400 bg-emerald-900/20'
          : 'text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]'
      )}
    >
      {copied ? <CheckCheck size={12} /> : <Copy size={12} />}
      {!small && (copied ? 'Copié !' : 'Copier')}
    </button>
  )
}

function CodeBlock({ code, lang = '' }: { code: string; lang?: string }) {
  return (
    <div className="relative rounded-lg overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
      <div className="flex items-center justify-between px-3 py-1.5"
           style={{ backgroundColor: '#16162a', borderBottom: '1px solid #2a2a4a' }}>
        <span className="text-[11px] text-gray-500 font-mono">{lang || 'text'}</span>
        <CopyBtn text={code} />
      </div>
      <pre className="px-4 py-3 text-xs font-mono text-gray-300 overflow-x-auto leading-relaxed"
           style={{ backgroundColor: '#0d0d18' }}>
        {code}
      </pre>
    </div>
  )
}

// ── Section repliable ─────────────────────────────────────────────────────────

function Section({ title, children, defaultOpen = true }: {
  title: string; children: React.ReactNode; defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-5 py-3.5 text-left"
        style={{ backgroundColor: '#16162a' }}
      >
        <span className="text-sm font-semibold text-white">{title}</span>
        {open ? <ChevronDown size={15} className="text-gray-500" /> : <ChevronRight size={15} className="text-gray-500" />}
      </button>
      {open && (
        <div className="px-5 py-4 space-y-4" style={{ backgroundColor: '#0f0f1a' }}>
          {children}
        </div>
      )}
    </div>
  )
}

// ── Métriques disponibles ─────────────────────────────────────────────────────

const METRICS = [
  { name: 'harmony_vm_cpu_ratio',           type: 'gauge',   desc: 'Ratio CPU VM/LXC (0–1)',           labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_memory_used_bytes',   type: 'gauge',   desc: 'RAM utilisée VM/LXC (octets)',      labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_memory_total_bytes',  type: 'gauge',   desc: 'RAM totale VM/LXC (octets)',        labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_disk_used_bytes',     type: 'gauge',   desc: 'Disque utilisé VM/LXC (octets)',    labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_disk_total_bytes',    type: 'gauge',   desc: 'Disque total VM/LXC (octets)',      labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_uptime_seconds',      type: 'counter', desc: 'Uptime VM/LXC (secondes)',          labels: 'cluster, node, vmid, name, type' },
  { name: 'harmony_vm_running',             type: 'gauge',   desc: '1 si VM/LXC en marche',             labels: 'cluster, node, vmid, name, type, status' },
  { name: 'harmony_node_cpu_ratio',         type: 'gauge',   desc: 'Ratio CPU nœud (0–1)',              labels: 'cluster, node' },
  { name: 'harmony_node_memory_used_bytes', type: 'gauge',   desc: 'RAM utilisée nœud (octets)',        labels: 'cluster, node' },
  { name: 'harmony_node_memory_total_bytes',type: 'gauge',   desc: 'RAM totale nœud (octets)',          labels: 'cluster, node' },
  { name: 'harmony_node_uptime_seconds',    type: 'counter', desc: 'Uptime nœud (secondes)',            labels: 'cluster, node' },
  { name: 'harmony_node_online',            type: 'gauge',   desc: '1 si nœud en ligne',                labels: 'cluster, node, status' },
  { name: 'harmony_scrape_success',         type: 'gauge',   desc: '1 si scrape cluster OK',            labels: 'cluster' },
  { name: 'harmony_scrape_duration_seconds',type: 'gauge',   desc: 'Durée du scrape cluster (secondes)',labels: 'cluster' },
  { name: 'harmony_cluster_vms_total',      type: 'gauge',   desc: 'Nombre total de VMs/LXC',           labels: 'cluster' },
  { name: 'harmony_cluster_nodes_total',    type: 'gauge',   desc: 'Nombre total de nœuds',             labels: 'cluster' },
]

// ── Page principale ───────────────────────────────────────────────────────────

export default function Prometheus() {
  const addToast = useAppStore(s => s.addToast)
  const metricsUrl = `${BACKEND_BASE}/metrics`

  const [preview, setPreview]   = useState<string | null>(null)
  const [loadingPrev, setLoadingPrev] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchPreview = async () => {
    setLoadingPrev(true)
    try {
      const res = await fetch(metricsUrl)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      setPreview(text)
    } catch {
      // demo fallback
      setPreview(DEMO_METRICS)
      addToast('Backend non disponible — aperçu démo', 'info')
    } finally {
      setLoadingPrev(false)
    }
  }

  useEffect(() => {
    if (autoRefresh) {
      fetchPreview()
      intervalRef.current = setInterval(fetchPreview, 5000)
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [autoRefresh])

  // ── Configs ────────────────────────────────────────────────────────────────

  const promConfig = `# prometheus.yml
scrape_configs:
  - job_name: 'harmony'
    scrape_interval: 30s
    static_configs:
      - targets: ['localhost:5000']
    metrics_path: /metrics`

  const grafanaQueries = [
    { title: 'CPU moyen par cluster',   query: 'avg by (cluster) (harmony_vm_cpu_ratio)' },
    { title: 'RAM utilisée par VM',     query: 'harmony_vm_memory_used_bytes / harmony_vm_memory_total_bytes' },
    { title: 'Nombre de VMs actives',   query: 'sum by (cluster) (harmony_vm_running)' },
    { title: 'Nœuds hors ligne',        query: 'sum by (cluster) (harmony_node_online == 0)' },
    { title: 'Uptime nœud (heures)',    query: 'harmony_node_uptime_seconds / 3600' },
    { title: 'Durée scrape cluster',    query: 'harmony_scrape_duration_seconds' },
  ]

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">

      {/* Titre */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-orange-500/20 flex items-center justify-center">
          <Activity size={18} className="text-orange-400" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white">Export Prometheus</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Endpoint <span className="font-mono text-gray-400">/metrics</span> compatible Prometheus 0.0.4 — scrapable par Prometheus ou Grafana Agent
          </p>
        </div>
      </div>

      {/* Endpoint URL */}
      <Section title="Endpoint">
        <div className="flex items-center gap-2 p-3 rounded-lg" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
          <span className="text-xs font-mono text-harmony-300 flex-1 truncate">{metricsUrl}</span>
          <CopyBtn text={metricsUrl} />
          <a href={metricsUrl} target="_blank" rel="noreferrer"
             className="p-1 rounded text-gray-500 hover:text-gray-200 hover:bg-[#1a1a2e] transition-colors">
            <ExternalLink size={13} />
          </a>
        </div>
        <p className="text-xs text-gray-500 flex items-center gap-1.5">
          <Info size={11} className="text-harmony-400" />
          Le backend doit être accessible depuis Prometheus. En production, exposez le port via nginx ou un reverse proxy.
        </p>
      </Section>

      {/* Config Prometheus */}
      <Section title="Configuration Prometheus">
        <p className="text-xs text-gray-400">
          Ajoutez ce bloc dans votre fichier <span className="font-mono text-gray-300">prometheus.yml</span> :
        </p>
        <CodeBlock code={promConfig} lang="yaml" />
      </Section>

      {/* Queries Grafana */}
      <Section title="Requêtes PromQL / Grafana" defaultOpen={false}>
        <p className="text-xs text-gray-400 mb-3">
          Exemples de requêtes utilisables dans Grafana (tableaux de bord, alertes Grafana) :
        </p>
        <div className="space-y-2">
          {grafanaQueries.map(q => (
            <div key={q.title} className="flex items-center gap-3 rounded-lg px-3 py-2.5"
                 style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-400 mb-0.5">{q.title}</p>
                <code className="text-xs font-mono text-harmony-300 truncate block">{q.query}</code>
              </div>
              <CopyBtn text={q.query} small />
            </div>
          ))}
        </div>
      </Section>

      {/* Métriques disponibles */}
      <Section title="Métriques disponibles" defaultOpen={false}>
        <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid #2a2a4a' }}>
          <table className="w-full text-xs">
            <thead>
              <tr style={{ backgroundColor: '#16162a', borderBottom: '1px solid #2a2a4a' }}>
                <th className="text-left px-3 py-2 text-gray-500 font-medium">Nom</th>
                <th className="text-left px-3 py-2 text-gray-500 font-medium">Type</th>
                <th className="text-left px-3 py-2 text-gray-500 font-medium">Description</th>
                <th className="text-left px-3 py-2 text-gray-500 font-medium">Labels</th>
              </tr>
            </thead>
            <tbody>
              {METRICS.map((m, i) => (
                <tr key={m.name}
                    style={{
                      borderBottom: i < METRICS.length - 1 ? '1px solid rgba(42,42,74,0.5)' : undefined,
                      backgroundColor: i % 2 === 0 ? 'transparent' : 'rgba(26,26,46,0.3)'
                    }}>
                  <td className="px-3 py-2 font-mono text-harmony-300">{m.name}</td>
                  <td className="px-3 py-2">
                    <span className={clsx(
                      'px-1.5 py-0.5 rounded text-[10px] font-mono',
                      m.type === 'counter'
                        ? 'bg-yellow-900/30 text-yellow-400'
                        : 'bg-blue-900/30 text-blue-400'
                    )}>
                      {m.type}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-gray-400">{m.desc}</td>
                  <td className="px-3 py-2 font-mono text-gray-500 text-[11px]">{m.labels}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Aperçu live */}
      <Section title="Aperçu en direct">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={fetchPreview}
            disabled={loadingPrev}
            className="btn-primary flex items-center gap-2 px-3 py-1.5 text-sm"
          >
            {loadingPrev
              ? <><Loader2 size={13} className="animate-spin" /> Chargement…</>
              : <><RefreshCw size={13} /> Charger les métriques</>
            }
          </button>
          <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={e => setAutoRefresh(e.target.checked)}
              className="accent-harmony-500"
            />
            Actualisation auto (5 s)
          </label>
          {preview && (
            <span className="text-xs text-gray-500 ml-auto">
              {preview.split('\n').length} lignes
            </span>
          )}
        </div>

        {preview ? (
          <div className="relative">
            <div className="absolute top-2 right-2 z-10">
              <CopyBtn text={preview} />
            </div>
            <pre className="text-[11px] font-mono text-gray-400 leading-relaxed overflow-auto rounded-lg px-4 py-4 max-h-[480px]"
                 style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a' }}>
              {preview}
            </pre>
          </div>
        ) : (
          <div className="flex items-center justify-center py-12 text-gray-600 text-sm">
            Cliquez sur « Charger les métriques » pour voir l'output Prometheus
          </div>
        )}
      </Section>

    </div>
  )
}

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_METRICS = `# HELP harmony_info Harmony information
# TYPE harmony_info gauge
harmony_info{version="0.1.0"} 1

# HELP harmony_clusters_connected Number of connected clusters
# TYPE harmony_clusters_connected gauge
harmony_clusters_connected 2

# HELP harmony_vm_cpu_ratio VM/LXC CPU usage ratio (0-1)
# TYPE harmony_vm_cpu_ratio gauge
# HELP harmony_vm_memory_used_bytes VM/LXC memory used in bytes
# TYPE harmony_vm_memory_used_bytes gauge
# HELP harmony_vm_memory_total_bytes VM/LXC memory total in bytes
# TYPE harmony_vm_memory_total_bytes gauge
# HELP harmony_vm_disk_used_bytes VM/LXC disk used in bytes
# TYPE harmony_vm_disk_used_bytes gauge
# HELP harmony_vm_disk_total_bytes VM/LXC disk total in bytes
# TYPE harmony_vm_disk_total_bytes gauge
# HELP harmony_vm_uptime_seconds VM/LXC uptime in seconds
# TYPE harmony_vm_uptime_seconds counter
# HELP harmony_vm_running 1 if VM/LXC is running, 0 otherwise
# TYPE harmony_vm_running gauge
harmony_vm_cpu_ratio{cluster="pve-prod",node="pve1",vmid="100",name="web-01",type="qemu"} 0.142
harmony_vm_cpu_ratio{cluster="pve-prod",node="pve1",vmid="101",name="db-01",type="qemu"} 0.38
harmony_vm_cpu_ratio{cluster="pve-prod",node="pve2",vmid="200",name="proxy",type="lxc"} 0.05
harmony_vm_memory_used_bytes{cluster="pve-prod",node="pve1",vmid="100",name="web-01",type="qemu"} 1073741824
harmony_vm_memory_used_bytes{cluster="pve-prod",node="pve1",vmid="101",name="db-01",type="qemu"} 3221225472
harmony_vm_memory_used_bytes{cluster="pve-prod",node="pve2",vmid="200",name="proxy",type="lxc"} 268435456
harmony_vm_memory_total_bytes{cluster="pve-prod",node="pve1",vmid="100",name="web-01",type="qemu"} 4294967296
harmony_vm_memory_total_bytes{cluster="pve-prod",node="pve1",vmid="101",name="db-01",type="qemu"} 8589934592
harmony_vm_memory_total_bytes{cluster="pve-prod",node="pve2",vmid="200",name="proxy",type="lxc"} 1073741824
harmony_vm_running{cluster="pve-prod",node="pve1",vmid="100",name="web-01",type="qemu",status="running"} 1
harmony_vm_running{cluster="pve-prod",node="pve1",vmid="101",name="db-01",type="qemu",status="running"} 1
harmony_vm_running{cluster="pve-prod",node="pve2",vmid="200",name="proxy",type="lxc",status="running"} 1

# HELP harmony_node_cpu_ratio Node CPU usage ratio (0-1)
# TYPE harmony_node_cpu_ratio gauge
# HELP harmony_node_memory_used_bytes Node memory used in bytes
# TYPE harmony_node_memory_used_bytes gauge
# HELP harmony_node_memory_total_bytes Node memory total in bytes
# TYPE harmony_node_memory_total_bytes gauge
# HELP harmony_node_uptime_seconds Node uptime in seconds
# TYPE harmony_node_uptime_seconds counter
# HELP harmony_node_online 1 if node is online, 0 otherwise
# TYPE harmony_node_online gauge
harmony_node_cpu_ratio{cluster="pve-prod",node="pve1"} 0.27
harmony_node_cpu_ratio{cluster="pve-prod",node="pve2"} 0.14
harmony_node_memory_used_bytes{cluster="pve-prod",node="pve1"} 17179869184
harmony_node_memory_used_bytes{cluster="pve-prod",node="pve2"} 8589934592
harmony_node_memory_total_bytes{cluster="pve-prod",node="pve1"} 34359738368
harmony_node_memory_total_bytes{cluster="pve-prod",node="pve2"} 34359738368
harmony_node_uptime_seconds{cluster="pve-prod",node="pve1"} 864000
harmony_node_uptime_seconds{cluster="pve-prod",node="pve2"} 432000
harmony_node_online{cluster="pve-prod",node="pve1",status="online"} 1
harmony_node_online{cluster="pve-prod",node="pve2",status="online"} 1

# HELP harmony_scrape_success 1 if last scrape of cluster succeeded
# TYPE harmony_scrape_success gauge
# HELP harmony_scrape_duration_seconds Duration of last cluster scrape in seconds
# TYPE harmony_scrape_duration_seconds gauge
# HELP harmony_cluster_vms_total Total VMs and LXC per cluster
# TYPE harmony_cluster_vms_total gauge
# HELP harmony_cluster_nodes_total Total nodes per cluster
# TYPE harmony_cluster_nodes_total gauge
harmony_scrape_success{cluster="pve-prod"} 1
harmony_scrape_duration_seconds{cluster="pve-prod"} 0.0842
harmony_cluster_vms_total{cluster="pve-prod"} 3
harmony_cluster_nodes_total{cluster="pve-prod"} 2

# HELP harmony_generation_duration_seconds Total metrics generation duration in seconds
# TYPE harmony_generation_duration_seconds gauge
harmony_generation_duration_seconds 0.0921
`.trim()
