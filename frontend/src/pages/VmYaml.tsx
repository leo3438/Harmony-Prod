import { useClusterChoice } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState } from 'react'
import { FileCode, Copy, Download, Upload, Play, Check, AlertCircle, CheckCircle } from '../components/ui/icon'
import { exportVmsYaml, importVmsYaml, checkVmsYaml, type ImportResult, type ImportCheck } from '../api/vmYaml'
import { isAxiosError } from 'axios'
import { useAppStore } from '../store/appStore'

const DEFAULT_TEMPLATE = `# Mémoire en Mo, disque en Go. vmid facultatif : un libre est choisi.
vms:
  - name: ma-vm
    type: qemu
    node: nom-du-noeud
    cores: 2
    memory: 2048
    disk: 20
    storage: local-lvm
    bridge: vmbr0
    image: local:iso/debian-12.iso
    tags: prod
  # Un conteneur demande aussi un mot de passe root :
  # - name: mon-ct
  #   type: lxc
  #   node: nom-du-noeud
  #   cores: 1
  #   memory: 512
  #   disk: 8
  #   storage: local-lvm
  #   bridge: vmbr0
  #   image: local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst
  #   password: un-mot-de-passe
  #   ip: dhcp`

export default function VmYaml() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const [tab, setTab] = useState<'export' | 'import'>('export')
  const [clusterId, setClusterId] = useClusterChoice()

  // Export state
  const [exportContent, setExportContent] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportCopied, setExportCopied] = useState(false)

  // Import state
  const [importContent, setImportContent] = useState(DEFAULT_TEMPLATE)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [checking, setChecking] = useState(false)
  // The simulation holds for the text and cluster it was made on
  const [check, setCheck] = useState<(ImportCheck & { content: string; clusterId: string }) | null>(null)
  const checked = check && check.content === importContent && check.clusterId === clusterId ? check : null

  const handleCheck = async () => {
    if (!clusterId) return
    setChecking(true)
    setImportResult(null)
    try {
      setCheck({ ...(await checkVmsYaml(clusterId, importContent)), content: importContent, clusterId })
    } catch (e) {
      setCheck(null)
      addToast(`Simulation impossible : ${errorMessage(e)}`, 'error')
    } finally {
      setChecking(false)
    }
  }

  const handleExport = async () => {
    if (!clusterId) return
    setExporting(true)
    setExportContent('')
    setError(null)
    try {
      setExportContent(await exportVmsYaml(clusterId))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setExporting(false)
    }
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

  const handleDeploy = async () => {
    if (!clusterId) return
    setImporting(true)
    setImportResult(null)
    try {
      setImportResult(await importVmsYaml(clusterId, importContent))
      setCheck(null)
    } catch (e) {
      // Something changed on the cluster since the simulation: show what
      const plan = isAxiosError(e) ? e.response?.data?.plan : undefined
      if (plan) setCheck({ plan, ready: false, content: importContent, clusterId })
      addToast(`Rien n'a été créé : ${errorMessage(e)}`, 'error')
    } finally {
      setImporting(false)
    }
  }

  const clusterSelector = (
    <select
      value={clusterId}
      onChange={e => setClusterId(e.target.value)}
      className="field"
    >
      {clusters.length === 0 && <option value="">Aucun cluster</option>}
      {clusters.map(c => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  )

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6" style={{ backgroundColor: 'var(--bg)', minHeight: '100vh' }}>
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <FileCode size={22} className="text-cyan-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Import / Export YAML</h1>
        </div>
        <p className="text-sm text-gray-500">
          Définissez vos VMs en YAML pour un déploiement reproductible
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1" style={{ borderBottom: '1px solid var(--line)' }}>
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
              style={{ backgroundColor: 'var(--acc)' }}
            >
              {exporting ? <Download size={14} className="animate-bounce" /> : <Download size={14} />}
              Exporter
            </button>
          </div>
          <LoadError message={error} />
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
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
              className="field-area w-full text-sm font-mono text-gray-300 p-4 resize-none focus:outline-none"
              style={{ backgroundColor: 'var(--bg)' }}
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
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
            <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <Upload size={14} className="text-gray-500" />
              <span className="text-xs text-gray-500 font-mono">YAML à importer</span>
            </div>
            <textarea
              value={importContent}
              onChange={e => setImportContent(e.target.value)}
              rows={16}
              className="w-full text-sm font-mono text-gray-300 p-4 resize-none focus:outline-none"
              style={{ backgroundColor: 'var(--bg)' }}
              placeholder="Collez votre YAML ici..."
              spellCheck={false}
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleCheck}
              disabled={checking || !importContent || !clusterId}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-gray-200 transition-colors disabled:opacity-50"
              style={{ backgroundColor: 'var(--line)' }}
            >
              <Check size={14} className={checking ? 'animate-pulse' : ''} />
              Simuler
            </button>
            <button
              onClick={handleDeploy}
              disabled={importing || !checked?.ready}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
              style={{ backgroundColor: 'var(--acc)' }}
            >
              <Play size={14} className={importing ? 'animate-pulse' : ''} />
              Déployer
            </button>
            <span className="text-xs text-gray-500">
              {!checked ? 'Simuler d\'abord : rien n\'est créé tant que tout n\'est pas bon.'
                : checked.ready ? `Prêt : ${checked.plan.length} machine(s) à créer.`
                : 'À corriger avant de déployer.'}
            </span>
          </div>

          {/* Simulation */}
          {checked && !importResult && (
            <div className="rounded-xl space-y-3 p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <h3 className="text-sm font-medium text-gray-300">Simulation</h3>
              {checked.plan.map((vm, i) => (
                <div key={i} className="text-sm">
                  <div className={`flex items-center gap-2 ${vm.problems.length ? 'text-red-400' : 'text-green-400'}`}>
                    {vm.problems.length ? <AlertCircle size={14} /> : <CheckCircle size={14} />}
                    <span className="font-medium">{vm.name}</span>
                    <span className="text-gray-500">{vm.type === 'lxc' ? 'conteneur' : 'VM'}{vm.vmid ? ` ${vm.vmid}` : ''}{vm.node ? ` sur ${vm.node}` : ''}</span>
                  </div>
                  {vm.problems.map((p, j) => <p key={j} className="ml-6 text-xs text-red-300">{p}</p>)}
                  {vm.warnings.map((w, j) => <p key={j} className="ml-6 text-xs text-yellow-300">{w}</p>)}
                </div>
              ))}
            </div>
          )}

          {/* Import results */}
          {importResult && (
            <div className="rounded-xl space-y-2 p-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
              <h3 className="text-sm font-medium text-gray-300 mb-3">Résultats :</h3>
              {importResult.results.map((item, i) => item.error ? (
                <div key={i} className="flex items-center gap-2 text-sm text-red-400">
                  <AlertCircle size={14} />
                  <span className="font-medium">{item.name}</span>
                  <span className="text-red-600">refusée par Proxmox : {item.error}</span>
                </div>
              ) : (
                <div key={i} className="flex items-center gap-2 text-sm text-green-400">
                  <CheckCircle size={14} />
                  <span className="font-medium">{item.name}</span>
                  <span className="text-green-600">création lancée (VMID {item.vmid}) sur {item.node} : voir les tâches Proxmox</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
