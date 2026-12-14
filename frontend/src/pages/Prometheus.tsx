import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useRef } from 'react'
import {
  Activity, Copy, CheckCheck, RefreshCw, ChevronDown, ChevronRight,
  ExternalLink, Info, Loader2
} from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import { backendOrigin } from '../utils/backend'
import clsx from 'clsx'
import { Link } from 'react-router-dom'

// ── Helpers ───────────────────────────────────────────────────────────────────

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
          : 'text-gray-400 hover:text-gray-200 hover:bg-[var(--hov)]'
      )}
    >
      {copied ? <CheckCheck size={12} /> : <Copy size={12} />}
      {!small && (copied ? 'Copié !' : 'Copier')}
    </button>
  )
}

function CodeBlock({ code, lang = '' }: { code: string; lang?: string }) {
  return (
    <div className="relative rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)' }}>
      <div className="flex items-center justify-between px-3 py-1.5"
           style={{ backgroundColor: 'var(--surf)', borderBottom: '1px solid var(--line)' }}>
        <span className="text-[11px] text-gray-500 font-mono">{lang || 'text'}</span>
        <CopyBtn text={code} />
      </div>
      <pre className="px-4 py-3 text-xs font-mono text-gray-300 overflow-x-auto leading-relaxed"
           style={{ backgroundColor: 'var(--side)' }}>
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
    <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-5 py-3.5 text-left"
        style={{ backgroundColor: 'var(--surf)' }}
      >
        <span className="text-sm font-semibold text-white">{title}</span>
        {open ? <ChevronDown size={15} className="text-gray-500" /> : <ChevronRight size={15} className="text-gray-500" />}
      </button>
      {open && (
        <div className="px-5 py-4 space-y-4" style={{ backgroundColor: 'var(--bg)' }}>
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
  const backend = new URL(backendOrigin())
  const metricsUrl = `${backend.origin}/metrics`

  const [preview, setPreview]   = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingPrev, setLoadingPrev] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchPreview = async () => {
    setLoadingPrev(true)
    try {
      const { data } = await api.get<string>(metricsUrl, { responseType: 'text' })
      setPreview(data)
      setError(null)
    } catch (e) {
      setPreview(null)
      setError(errorMessage(e))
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
      - targets: ['${backend.host}']
    scheme: ${backend.protocol.replace(':', '')}
    metrics_path: /metrics
    authorization:
      credentials: 'harmony_VOTRE_CLE'`

  const grafanaQueries = [
    { title: 'CPU moyen par cluster',   query: 'avg by (cluster) (harmony_vm_cpu_ratio)' },
    { title: 'RAM utilisée par VM',     query: 'harmony_vm_memory_used_bytes / harmony_vm_memory_total_bytes' },
    { title: 'Nombre de VMs actives',   query: 'sum by (cluster) (harmony_vm_running)' },
    { title: 'Nœuds hors ligne',        query: 'sum by (cluster) (harmony_node_online == 0)' },
    { title: 'Uptime nœud (heures)',    query: 'harmony_node_uptime_seconds / 3600' },
    { title: 'Durée scrape cluster',    query: 'harmony_scrape_duration_seconds' },
  ]

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6">

      {/* Titre */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-orange-500/20 flex items-center justify-center">
          <Activity size={18} className="text-orange-400" />
        </div>
        <div>
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Export Prometheus</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Endpoint <span className="font-mono text-gray-400">/metrics</span> compatible Prometheus 0.0.4, scrapable par Prometheus ou Grafana Agent
          </p>
        </div>
      </div>

      {/* Endpoint URL */}
      <Section title="Endpoint">
        <div className="flex items-center gap-2 p-3 rounded-lg" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
          <span className="text-xs font-mono text-harmony-300 flex-1 truncate">{metricsUrl}</span>
          <CopyBtn text={metricsUrl} />
          <a href={metricsUrl} target="_blank" rel="noreferrer"
             className="p-1 rounded text-gray-500 hover:text-gray-200 hover:bg-[var(--hov)] transition-colors">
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
        <p className="text-xs text-gray-400">
          Remplacez <span className="font-mono text-gray-300">harmony_VOTRE_CLE</span> par une{' '}
          <Link to="/api-keys" className="text-harmony-400 hover:underline">clé d'API</Link> en lecture seule.
        </p>
      </Section>

      {/* Queries Grafana */}
      <Section title="Requêtes PromQL / Grafana" defaultOpen={false}>
        <p className="text-xs text-gray-400 mb-3">
          Exemples de requêtes utilisables dans Grafana (tableaux de bord, alertes Grafana) :
        </p>
        <div className="space-y-2">
          {grafanaQueries.map(q => (
            <div key={q.title} className="flex items-center gap-3 rounded-lg px-3 py-2.5"
                 style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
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
        <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--line)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--surf)', borderBottom: '1px solid var(--line)' }}>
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
                      borderBottom: i < METRICS.length - 1 ? '1px solid color-mix(in srgb, var(--line) 50%, transparent)' : undefined,
                      backgroundColor: i % 2 === 0 ? 'transparent' : 'color-mix(in srgb, var(--hov) 30%, transparent)'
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
            className="btn bp"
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

        <LoadError message={error} />
        {preview ? (
          <div className="relative">
            <div className="absolute top-2 right-2 z-10">
              <CopyBtn text={preview} />
            </div>
            <pre className="text-[11px] font-mono text-gray-400 leading-relaxed overflow-auto rounded-lg px-4 py-4 max-h-[480px]"
                 style={{ backgroundColor: 'var(--side)', border: '1px solid var(--line)' }}>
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
