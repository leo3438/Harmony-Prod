import { useState } from 'react'
import { FileCode, Copy, Download, Upload, Play, Check, AlertCircle, CheckCircle } from 'lucide-react'
import { exportVmsYaml, importVmsYaml, type ImportResult } from '../api/vmYaml'
import { useAppStore } from '../store/appStore'

const DEFAULT_TEMPLATE = `vms:
  - name: ma-vm
    type: qemu
    node: pve01
    cores: 2
    memory: 2048
    disk: 20
    tags: prod`

export default function VmYaml() {
  const clusters = useAppStore(s => s.clusters)
  const [tab, setTab] = useState<'export' | 'import'>('export')
  const [clusterId, setClusterId] = useState(clusters[0]?.id || '')

  // Export state
  const [exportContent, setExportContent] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportCopied, setExportCopied] = useState(false)

  // Import state
  const [importContent, setImportContent] = useState(DEFAULT_TEMPLATE)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)

  const handleExport = async () => {
    if (!clusterId) return
    setExporting(true)
    const content = await exportVmsYaml(clusterId)
    setExportContent(content)
    setExporting(false)
  }

  const handleCopyExport = async () => {
    await navigator.clipboard.writeText(exportContent).catch(() => {})
    setExportCopied(true)
    setTimeout(() => setExportCopied(false), 2000)
  }

  const handleDownloadExport = () => {
    const blob = new Blob([exportContent], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'fleet.yaml'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleValidate = async () => {
    setImporting(true)
    setImportResult(null)
    const result = await importVmsYaml(clusterId || 'demo', importContent)
    setImportResult(result)
    setImporting(false)
  }

  const handleDeploy = async () => {
    setImporting(true)
    setImportResult(null)
    const result = await importVmsYaml(clusterId || 'demo', importContent)
    setImportResult(result)
    setImporting(false)
  }

  const clusterSelector = (
    <select
      value={clusterId}
      onChange={e => setClusterId(e.target.value)}
      className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
      style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
    >
      {clusters.length === 0 && <option value="">Demo cluster</option>}
      {clusters.map(c => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  )

  return (
    <div className="p-6 space-y-6" style={{ backgroundColor: '#0f0f1a', minHeight: '100vh' }}>
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <FileCode size={22} className="text-cyan-400" />
          <h1 className="text-xl font-bold text-white">Import / Export YAML</h1>
        </div>
        <p className="text-sm text-gray-500">
          Définissez vos VMs en YAML pour un déploiement reproductible
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1" style={{ borderBottom: '1px solid #2a2a4a' }}>
        {(['export', 'import'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-5 py-2.5 text-sm font-medium transition-colors capitalize ${
              tab === t ? 'text-cyan-400 border-b-2 border-cyan-400' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            {t === 'export' ? 'Export' : 'Import'}
          </button>
        ))}
      </div>

      {/* Export tab */}
      {tab === 'export' && (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            {clusterSelector}
            <button
              onClick={handleExport}
              disabled={exporting}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
              style={{ backgroundColor: '#0284c7' }}
            >
              {exporting ? <Download size={14} className="animate-bounce" /> : <Download size={14} />}
              Exporter
            </button>
          </div>
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <span className="text-xs text-gray-500 font-mono">fleet.yaml</span>
              <div className="flex gap-2">
                <button
                  onClick={handleCopyExport}
                  disabled={!exportContent}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 hover:bg-white/10 transition-colors disabled:opacity-40"
                >
                  {exportCopied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
                  {exportCopied ? 'Copié !' : 'Copier'}
                </button>
                <button
                  onClick={handleDownloadExport}
                  disabled={!exportContent}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 hover:bg-white/10 transition-colors disabled:opacity-40"
                >
                  <Download size={13} /> Télécharger fleet.yaml
                </button>
              </div>
            </div>
            <textarea
              readOnly
              value={exportContent || '← Sélectionnez un cluster et cliquez sur "Exporter"'}
              rows={20}
              className="w-full text-sm font-mono text-gray-300 p-4 resize-none focus:outline-none"
              style={{ backgroundColor: '#0a0a15' }}
            />
          </div>
        </div>
      )}

      {/* Import tab */}
      {tab === 'import' && (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            {clusterSelector}
          </div>
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <Upload size={14} className="text-gray-500" />
              <span className="text-xs text-gray-500 font-mono">YAML à importer</span>
            </div>
            <textarea
              value={importContent}
              onChange={e => setImportContent(e.target.value)}
              rows={16}
              className="w-full text-sm font-mono text-gray-300 p-4 resize-none focus:outline-none"
              style={{ backgroundColor: '#0a0a15' }}
              placeholder="Collez votre YAML ici..."
              spellCheck={false}
            />
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleValidate}
              disabled={importing || !importContent}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
              style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a', color: '#e2e8f0' }}
            >
              <AlertCircle size={14} className="text-yellow-400" />
              Valider (dry-run)
            </button>
            <button
              onClick={handleDeploy}
              disabled={importing || !importContent}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
              style={{ backgroundColor: '#0284c7' }}
            >
              {importing ? <Play size={14} className="animate-pulse" /> : <Play size={14} />}
              Déployer
            </button>
          </div>

          {/* Import results */}
          {importResult && (
            <div className="rounded-xl space-y-2 p-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <h3 className="text-sm font-medium text-gray-300 mb-3">Résultats :</h3>
              {importResult.created.map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-sm text-green-400">
                  <CheckCircle size={14} />
                  <span className="font-medium">{item.name}</span>
                  <span className="text-green-600">— créée (VMID {item.vmid}) sur {item.node}</span>
                </div>
              ))}
              {importResult.skipped.map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-sm text-yellow-400">
                  <AlertCircle size={14} />
                  <span className="font-medium">{item.name}</span>
                  <span className="text-yellow-600">— ignorée : {item.reason}</span>
                </div>
              ))}
              {importResult.errors.map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-sm text-red-400">
                  <AlertCircle size={14} />
                  <span className="font-medium">{item.name}</span>
                  <span className="text-red-600">— erreur : {item.error}</span>
                </div>
              ))}
              {importResult.created.length === 0 && importResult.errors.length === 0 && importResult.skipped.length === 0 && (
                <p className="text-sm text-gray-500">Aucune VM à importer.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
