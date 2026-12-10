import { useClusterChoice } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { DollarSign, Save } from 'lucide-react'
import api from '../api/client'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'

interface CostConfig {
  cpu_per_hour: number
  ram_gb_per_hour: number
  disk_gb_per_month: number
  electricity_kwh: number
  power_per_node_w: number
}

interface VmCost {
  vmid: number
  name: string
  node: string
  cores: number
  maxmem: number
  maxdisk: number
  status: string
  cost: {
    cpu_monthly: number
    ram_monthly: number
    disk_monthly: number
    total_monthly: number
  }
}

interface ClusterSummary {
  cluster_id: string
  cluster_name: string
  vm_count: number
  total_monthly: number
}

const PIE_COLORS = ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']

export default function CostEstimator() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const [selectedCluster, setSelectedCluster] = useClusterChoice()
  const [config, setConfig] = useState<CostConfig | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [vms, setVms] = useState<VmCost[]>([])
  const [summary, setSummary] = useState<ClusterSummary[]>([])
  const [grandTotal, setGrandTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [configLoading, setConfigLoading] = useState(false)

  const loadConfig = async () => {
    try {
      const resp = await api.get<CostConfig>('/costs/config')
      setConfig(resp.data)
      setConfigError(null)
    } catch (e) {
      setConfigError(errorMessage(e))
    }
  }

  const loadCosts = async () => {
    if (!selectedCluster) return
    setLoading(true)
    try {
      const [vmsResp, summaryResp] = await Promise.all([
        api.get<{ vms: VmCost[] }>(`/clusters/${selectedCluster}/costs`),
        api.get<{ clusters: ClusterSummary[]; grand_total: number; errors?: string[] }>('/costs/summary'),
      ])
      setVms(vmsResp.data.vms ?? [])
      setSummary(summaryResp.data.clusters ?? [])
      setGrandTotal(summaryResp.data.grand_total ?? 0)
      setError(summaryResp.data.errors?.join(' ; ') || null)
    } catch (e) {
      setVms([])
      setSummary([])
      setGrandTotal(0)
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadConfig() }, [])
  useEffect(() => { loadCosts() }, [selectedCluster])

  const saveConfig = async () => {
    setConfigLoading(true)
    try {
      await api.post('/costs/config', config)
      addToast('Tarifs sauvegardés', 'success')
      loadCosts()
    } catch (e) {
      addToast(`Tarifs non sauvegardés : ${errorMessage(e)}`, 'error')
    } finally {
      setConfigLoading(false)
    }
  }

  const top5 = [...vms].sort((a, b) => b.cost.total_monthly - a.cost.total_monthly).slice(0, 5)
  const pieData = top5.map(v => ({ name: v.name, value: v.cost.total_monthly }))

  return (
    <div className="flex flex-col h-full">
      <Header title="Estimation des coûts" onRefresh={loadCosts} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        <LoadError message={configError ?? error} />

        {/* Config tarifs */}
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <DollarSign size={15} className="text-yellow-400" /> Tarification
            </h2>
            <button onClick={saveConfig} disabled={configLoading || !config} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors" style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
              <Save size={12} /> {configLoading ? 'Sauvegarde...' : 'Sauvegarder'}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { key: 'cpu_per_hour' as const,      label: '€/vCPU/h',       step: 0.001 },
              { key: 'ram_gb_per_hour' as const,   label: '€/GB RAM/h',     step: 0.001 },
              { key: 'disk_gb_per_month' as const, label: '€/GB disk/mois', step: 0.01 },
              { key: 'electricity_kwh' as const,   label: '€/kWh élec.',    step: 0.01 },
              { key: 'power_per_node_w' as const,  label: 'W/nœud',         step: 10 },
            ].map(f => (
              <div key={f.key}>
                <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                <input
                  type="number"
                  step={f.step}
                  value={config?.[f.key] ?? ''}
                  disabled={!config}
                  onChange={e => setConfig(prev => prev && { ...prev, [f.key]: parseFloat(e.target.value) || 0 })}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-3">
          <select
            value={selectedCluster}
            onChange={e => setSelectedCluster(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        {/* Graphe + totaux */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Pie chart */}
          <div className="rounded-xl p-5" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Top 5 coûts mensuels</h3>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} label={({ name, value }) => `${name} ${value.toFixed(0)}€`} labelLine={false}>
                  {pieData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v: unknown) => `${Number(v).toFixed(2)} €/mois`} contentStyle={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a', borderRadius: '8px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Totaux */}
          <div className="rounded-xl p-5 space-y-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Totaux par cluster</h3>
            {summary.map(s => (
              <div key={s.cluster_id} className="flex items-center justify-between py-2"
                style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                <div>
                  <p className="text-sm text-gray-200">{s.cluster_name}</p>
                  <p className="text-xs text-gray-500">{s.vm_count} VM(s)</p>
                </div>
                <span className="text-sm font-mono text-yellow-400">{s.total_monthly.toFixed(2)} €/mois</span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2">
              <span className="text-sm font-semibold text-white">Total global</span>
              <span className="text-lg font-bold text-yellow-400">{grandTotal.toFixed(2)} €/mois</span>
            </div>
          </div>
        </div>

        {/* Tableau VMs */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Détail par VM</h2>
          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                  {['VM', 'CPU', 'RAM', 'Disk', 'CPU/mois', 'RAM/mois', 'Disk/mois', 'Total'].map(h => (
                    <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vms.map(v => (
                  <tr key={v.vmid} className="hover:bg-white/5 transition-colors"
                    style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                    <td className="px-4 py-2.5 text-gray-200 text-xs font-medium">{v.name}</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{v.cores} vCPU</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{(v.maxmem / 1e9).toFixed(1)} GB</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{(v.maxdisk / 1e9).toFixed(0)} GB</td>
                    <td className="px-4 py-2.5 font-mono text-gray-300 text-xs">{v.cost.cpu_monthly.toFixed(2)} €</td>
                    <td className="px-4 py-2.5 font-mono text-gray-300 text-xs">{v.cost.ram_monthly.toFixed(2)} €</td>
                    <td className="px-4 py-2.5 font-mono text-gray-300 text-xs">{v.cost.disk_monthly.toFixed(2)} €</td>
                    <td className="px-4 py-2.5 font-mono text-yellow-400 text-xs font-semibold">{v.cost.total_monthly.toFixed(2)} €</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
