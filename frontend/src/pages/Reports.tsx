import { useState } from 'react'
import { BarChart2, Download, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'

const DEMO_VMS_REPORT = [
  { vmid: 100, name: 'nginx-prod', type: 'qemu', status: 'running', node: 'pve01', cpu: '12%', mem: '512 MB / 2 GB', disk: '10 GB / 50 GB', uptime: '3 jours' },
  { vmid: 101, name: 'postgres-db', type: 'qemu', status: 'running', node: 'pve01', cpu: '45%', mem: '4 GB / 16 GB', disk: '80 GB / 200 GB', uptime: '14 jours' },
  { vmid: 102, name: 'k8s-master', type: 'qemu', status: 'running', node: 'pve02', cpu: '22%', mem: '2 GB / 8 GB', disk: '30 GB / 100 GB', uptime: '7 jours' },
  { vmid: 103, name: 'k8s-worker-01', type: 'qemu', status: 'running', node: 'pve02', cpu: '67%', mem: '12 GB / 32 GB', disk: '50 GB / 200 GB', uptime: '7 jours' },
  { vmid: 200, name: 'nginx-ct', type: 'lxc', status: 'running', node: 'pve01', cpu: '5%', mem: '256 MB / 512 MB', disk: '5 GB / 20 GB', uptime: '2 jours' },
]

const DEMO_NODES_REPORT = [
  { node: 'pve01', cpu: '38%', mem: '48 GB / 128 GB', disk: '1.2 TB / 2 TB', vms: 12, uptime: '45 jours' },
  { node: 'pve02', cpu: '55%', mem: '62 GB / 128 GB', disk: '800 GB / 2 TB', vms: 8, uptime: '45 jours' },
  { node: 'pve03', cpu: '12%', mem: '16 GB / 64 GB', disk: '200 GB / 1 TB', vms: 3, uptime: '10 jours' },
]

type ReportType = 'vms' | 'nodes' | 'global'

export default function Reports() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [reportType, setReportType] = useState<ReportType>('vms')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<any[]>(DEMO_VMS_REPORT)

  const handleRefresh = () => {
    setLoading(true)
    setTimeout(() => {
      if (reportType === 'vms') setData(DEMO_VMS_REPORT)
      else if (reportType === 'nodes') setData(DEMO_NODES_REPORT)
      else setData([...DEMO_VMS_REPORT, ...DEMO_NODES_REPORT])
      setLoading(false)
    }, 500)
  }

  const handleDownloadCsv = () => {
    const url = `/api/clusters/${clusterId}/reports/${reportType}?format=csv`
    window.open(url, '_blank')
  }

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  const columns = reportType === 'vms'
    ? ['vmid', 'name', 'type', 'status', 'node', 'cpu', 'mem', 'disk', 'uptime']
    : reportType === 'nodes'
      ? ['node', 'cpu', 'mem', 'disk', 'vms', 'uptime']
      : ['vmid', 'name', 'node', 'cpu', 'mem', 'uptime']

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Rapports</h1>
          <p className="text-sm text-gray-400 mt-1">Export et aperçu des données de votre infrastructure</p>
        </div>
        <div className="flex gap-3">
          <button onClick={handleDownloadCsv}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 transition-colors">
            <Download size={14} />
            Télécharger CSV
          </button>
          <button onClick={handleRefresh}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap gap-3">
        <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls}>
          {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={reportType} onChange={e => { setReportType(e.target.value as ReportType); setData(e.target.value === 'vms' ? DEMO_VMS_REPORT : e.target.value === 'nodes' ? DEMO_NODES_REPORT : [...DEMO_VMS_REPORT, ...DEMO_NODES_REPORT]) }} className={selectCls}>
          <option value="vms">VMs & Containers</option>
          <option value="nodes">Nœuds</option>
          <option value="global">Global</option>
        </select>
      </div>

      {/* Preview */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Aperçu — {data.length} entrées
          </h2>
        </div>
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
                {columns.map(col => (
                  <th key={col} className="text-left px-4 py-3 text-gray-400 font-medium capitalize">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={columns.length} className="px-4 py-8 text-center text-gray-500">Chargement…</td></tr>
              ) : data.map((row, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                  {columns.map(col => (
                    <td key={col} className="px-4 py-3 text-gray-200 text-sm">
                      {col === 'status' ? (
                        <span className={row[col] === 'running' ? 'badge-running' : 'badge-stopped'}>{row[col]}</span>
                      ) : String(row[col] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
