import { Header } from '../components/layout/Header'
import { useNodeChoice } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'
import { ScanLine, Wifi, AlertTriangle, Globe } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }

interface PortEntry {
  port: number
  proto: string
  state: string
  service: string
  pid: number | null
  process: string
  address: string
  suspicious: boolean
}

interface ScanResult {
  ports: PortEntry[]
  scanned_at: string
}

export default function PortScanner() {
  const { cluster, nodes, node, setNode, nodesError } = useNodeChoice()
  const { data: result, error, loading, reload } = useFetch<ScanResult>(node ? `/ports/${cluster}/${node}` : null)

  const openPorts    = result?.ports.length ?? 0
  const publicPorts  = result?.ports.filter(p => ['0.0.0.0', '*', '::'].includes(p.address)).length ?? 0
  const suspectPorts = result?.ports.filter(p => p.suspicious).length ?? 0

  return (
    <div className="flex-1 overflow-auto">
      <Header title="Port Scanner" />

      <div className="p-6 space-y-6">
        {/* Node selector + scan button */}
        <div style={CARD} className="rounded-xl p-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-gray-400 mr-2">Nœud :</span>
          {nodes.map(n => (
            <button
              key={n}
              onClick={() => setNode(n)}
              className="px-3 py-1 rounded-full text-sm font-medium transition-colors"
              style={
                node === n
                  ? { backgroundColor: '#6366f1', color: '#fff' }
                  : { backgroundColor: '#1e1e3a', color: '#94a3b8', border: '1px solid #2a2a4a' }
              }
            >
              {n}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            <button
              onClick={reload}
              disabled={loading || !node}
              className="btn-primary flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium"
            >
              <ScanLine size={15} />
              {loading ? 'Scan en cours…' : 'Scanner'}
            </button>
          </div>
        </div>

        <LoadError message={nodesError ?? error} />

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          <div style={CARD} className="rounded-xl p-4 flex items-center gap-3">
            <Wifi size={22} className="text-harmony-400" />
            <div>
              <p className="text-2xl font-bold text-white">{openPorts}</p>
              <p className="text-xs text-gray-400">Ports ouverts</p>
            </div>
          </div>
          <div style={CARD} className="rounded-xl p-4 flex items-center gap-3">
            <Globe size={22} className="text-blue-400" />
            <div>
              <p className="text-2xl font-bold text-white">{publicPorts}</p>
              <p className="text-xs text-gray-400">Ouverts sur tout le réseau</p>
            </div>
          </div>
          <div style={{ ...CARD, border: suspectPorts > 0 ? '1px solid #ef4444' : '1px solid #2a2a4a' }} className="rounded-xl p-4 flex items-center gap-3">
            <AlertTriangle size={22} className={suspectPorts > 0 ? 'text-red-400' : 'text-gray-500'} />
            <div>
              <p className={`text-2xl font-bold ${suspectPorts > 0 ? 'text-red-400' : 'text-white'}`}>{suspectPorts}</p>
              <p className="text-xs text-gray-400">Ports suspects</p>
            </div>
          </div>
        </div>

        {/* Table */}
        {result && (
          <div style={CARD} className="rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                  {['Port', 'Protocole', 'État', 'Service', 'Processus', 'Adresse', 'Statut'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.ports.map((p, i) => (
                  <tr
                    key={i}
                    style={p.suspicious
                      ? { backgroundColor: 'rgba(239,68,68,0.08)', borderBottom: '1px solid rgba(239,68,68,0.2)' }
                      : { borderBottom: '1px solid #1e1e3a' }
                    }
                  >
                    <td className="px-4 py-3 font-mono text-white font-semibold">{p.port}</td>
                    <td className="px-4 py-3 text-gray-300 uppercase">{p.proto}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: '#10b98122', color: '#10b981' }}>
                        {p.state}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-300">{p.service}</td>
                    <td className="px-4 py-3 text-gray-400 font-mono text-xs">{p.process || '—'}{p.pid !== null && ` (${p.pid})`}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-300">{p.address}</td>
                    <td className="px-4 py-3">
                      {p.suspicious ? (
                        <span className="px-2 py-0.5 rounded text-xs font-bold" style={{ backgroundColor: '#ef444422', color: '#ef4444', border: '1px solid #ef4444' }}>
                          SUSPECT
                        </span>
                      ) : (
                        <span className="text-gray-500 text-xs">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-2 text-xs text-gray-500" style={{ borderTop: '1px solid #2a2a4a' }}>
              Scanné le {new Date(result.scanned_at).toLocaleString('fr-FR')}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
