import { fmtBytes, fmtCpu, fmtUptime } from '../utils/format'
import api from '../api/client'
import { useClusterChoice } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState } from 'react'
import { BarChart2, Download, RefreshCw } from 'lucide-react'
import { useAppStore } from '../store/appStore'

type Row = Record<string, string | number>

function cell(col: string, value: string | number | undefined) {
  if (value === undefined || value === '') return '—'
  if (col === 'cpu') return fmtCpu(Number(value))
  if (col === 'uptime') return fmtUptime(Number(value))
  if (/mem|disk/.test(col)) return fmtBytes(Number(value))
  return String(value)
}

type ReportType = 'vms' | 'nodes' | 'global'

export default function Reports() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useClusterChoice()
  const [reportType, setReportType] = useState<ReportType>('vms')
  const addToast = useAppStore(s => s.addToast)
  const url = reportType === 'global' ? '/reports/global' : clusterId ? `/clusters/${clusterId}/reports/${reportType}` : null
  const { data: report, error, loading, reload } = useFetch<{ vms?: Row[]; nodes?: Row[] }>(url)
  const data = report?.vms ?? report?.nodes ?? []

  const handleDownloadCsv = async () => {
    if (!url) return
    try {
      const file = await api.get(url, { params: { format: 'csv' }, responseType: 'blob' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file.data)
      link.download = `${reportType}.csv`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (e) {
      addToast(`Export impossible : ${errorMessage(e)}`, 'error')
    }
  }

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  const columns = reportType === 'vms'
    ? ['vmid', 'name', 'type', 'status', 'node', 'cpu', 'mem', 'maxmem', 'uptime']
    : reportType === 'nodes'
      ? ['node', 'status', 'cpu', 'mem', 'maxmem', 'disk', 'maxdisk']
      : ['cluster_name', 'vmid', 'name', 'node', 'cpu', 'mem', 'uptime']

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
          <button onClick={reload}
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
        <select value={reportType} onChange={e => setReportType(e.target.value as ReportType)} className={selectCls}>
          <option value="vms">VMs & Containers</option>
          <option value="nodes">Nœuds</option>
          <option value="global">Global</option>
        </select>
      </div>

      <LoadError message={error} />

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
                        <span className={['running', 'online'].includes(String(row[col])) ? 'badge-running' : 'badge-stopped'}>{row[col]}</span>
                      ) : cell(col, row[col])}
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
