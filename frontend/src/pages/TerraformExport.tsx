import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Code2, Copy, Download, RefreshCw, Check } from '../components/ui/icon'
import { exportTerraform, getTerraformStats } from '../api/terraform'
import { useAppStore } from '../store/appStore'

export default function TerraformExport() {
  const clusters = useAppStore(s => s.clusters)
  const [clusterId, setClusterId] = useState('')
  const [hcl, setHcl] = useState('')
  const [stats, setStats] = useState<{ vm_count: number; lxc_count: number; nodes: string[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (clusters.length > 0 && !clusterId) {
      setClusterId(clusters[0].id)
    }
  }, [clusters, clusterId])

  const handleGenerate = async () => {
    if (!clusterId) return
    setLoading(true)
    setHcl('')
    setStats(null)
    setError(null)
    try {
      const [content, s] = await Promise.all([
        exportTerraform(clusterId, 'hcl'),
        getTerraformStats(clusterId),
      ])
      setHcl(content)
      setStats(s)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const handleCopy = async () => {
    if (!hcl) return
    await navigator.clipboard.writeText(hcl).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleDownload = () => {
    if (!hcl) return
    const blob = new Blob([hcl], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'main.tf'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6" style={{ backgroundColor: 'var(--bg)', minHeight: '100vh' }}>
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Code2 size={22} className="text-purple-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Export Terraform HCL</h1>
        </div>
        <p className="text-sm text-gray-500">
          Exportez votre infrastructure Proxmox en fichiers Terraform pour IaC
        </p>
      </div>

      {/* Controls */}
      <div
        className="rounded-xl p-4 flex items-center gap-4 flex-wrap"
        style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
      >
        <div className="flex items-center gap-3 flex-1 min-w-48">
          <label className="text-xs text-gray-400 whitespace-nowrap">Cluster :</label>
          <select
            value={clusterId}
            onChange={e => setClusterId(e.target.value)}
            className="field flex-1"
          >
            {clusters.length === 0 && <option value="">Aucun cluster</option>}
            {clusters.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
          style={{ backgroundColor: 'var(--acc)' }}
        >
          {loading ? <RefreshCw size={14} className="animate-spin" /> : <Code2 size={14} />}
          Générer
        </button>
      </div>

      <LoadError message={error} />

      {/* Stats */}
      {stats && (
        <div className="flex gap-4 flex-wrap">
          {[
            { label: 'VMs', value: stats.vm_count, color: 'var(--acc)' },
            { label: 'LXC', value: stats.lxc_count, color: 'var(--acc)' },
            { label: 'Nœuds', value: stats.nodes.length, color: 'var(--ok)' },
          ].map(s => (
            <div
              key={s.label}
              className="px-4 py-3 rounded-xl flex items-center gap-3"
              style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
            >
              <span className="text-2xl font-bold" style={{ color: s.color }}>{s.value}</span>
              <span className="text-sm text-gray-400">{s.label}</span>
            </div>
          ))}
          <div
            className="px-4 py-3 rounded-xl flex items-center gap-2 flex-wrap"
            style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
          >
            <span className="text-xs text-gray-500">Nœuds :</span>
            {stats.nodes.map(n => (
              <span key={n} className="px-2 py-0.5 rounded text-xs bg-purple-500/20 text-purple-300">{n}</span>
            ))}
          </div>
        </div>
      )}

      {/* Code editor */}
      <div
        className="rounded-xl overflow-hidden"
        style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
      >
        {/* Toolbar */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <span className="text-xs text-gray-500 font-mono">main.tf</span>
          <div className="flex gap-2">
            <button
              onClick={handleCopy}
              disabled={!hcl}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 hover:bg-white/10 transition-colors disabled:opacity-40"
            >
              {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
              {copied ? 'Copié !' : 'Copier'}
            </button>
            <button
              onClick={handleDownload}
              disabled={!hcl}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 hover:bg-white/10 transition-colors disabled:opacity-40"
            >
              <Download size={13} /> Télécharger main.tf
            </button>
          </div>
        </div>
        <textarea
          readOnly
          value={hcl || (loading ? 'Génération en cours...' : '← Sélectionnez un cluster et cliquez sur "Générer"')}
          rows={30}
          className="field-area w-full text-sm font-mono text-gray-300 p-4 resize-none focus:outline-none"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', lineHeight: 1.6 }}
        />
      </div>

      {/* Doc note */}
      <div
        className="rounded-xl p-4 flex items-start gap-3"
        style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
      >
        <Code2 size={16} className="text-gray-500 flex-shrink-0 mt-0.5" />
        <div className="text-sm text-gray-400 space-y-1">
          <p>Utilisez le provider Terraform Proxmox pour déployer ce fichier :</p>
          <ul className="list-disc list-inside space-y-0.5 text-gray-500 text-xs">
            <li>
              <a
                href="https://registry.terraform.io/providers/telmate/proxmox"
                target="_blank"
                rel="noopener noreferrer"
                className="text-purple-400 hover:underline"
              >
                telmate/proxmox
              </a>{' '}
              (v2.x, recommandé)
            </li>
            <li>
              <a
                href="https://registry.terraform.io/providers/bpg/proxmox"
                target="_blank"
                rel="noopener noreferrer"
                className="text-purple-400 hover:underline"
              >
                bpg/proxmox
              </a>{' '}
              (alternatif moderne)
            </li>
          </ul>
        </div>
      </div>
    </div>
  )
}
