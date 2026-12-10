import { useState } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Plus, Trash2, X, Save, ShieldCheck, ShieldOff, Info } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

interface FwRule {
  id: string
  chain: 'INPUT' | 'OUTPUT' | 'FORWARD'
  action: 'ACCEPT' | 'DROP' | 'REJECT'
  proto: string
  src: string
  dst: string
  sport: string
  dport: string
  comment: string
  enabled: boolean
}

const DEMO_RULES: FwRule[] = [
  { id: 'r1', chain: 'INPUT',   action: 'ACCEPT', proto: 'tcp', src: '0.0.0.0/0',  dst: '',          sport: '', dport: '22',   comment: 'SSH',                   enabled: true },
  { id: 'r2', chain: 'INPUT',   action: 'ACCEPT', proto: 'tcp', src: '0.0.0.0/0',  dst: '',          sport: '', dport: '80',   comment: 'HTTP',                  enabled: true },
  { id: 'r3', chain: 'INPUT',   action: 'ACCEPT', proto: 'tcp', src: '0.0.0.0/0',  dst: '',          sport: '', dport: '443',  comment: 'HTTPS',                 enabled: true },
  { id: 'r4', chain: 'INPUT',   action: 'ACCEPT', proto: 'tcp', src: '10.0.0.0/8', dst: '',          sport: '', dport: '5432', comment: 'PostgreSQL interne',    enabled: true },
  { id: 'r5', chain: 'INPUT',   action: 'DROP',   proto: 'tcp', src: '0.0.0.0/0',  dst: '',          sport: '', dport: '3306', comment: 'MySQL bloqué',          enabled: true },
  { id: 'r6', chain: 'OUTPUT',  action: 'ACCEPT', proto: 'tcp', src: '',           dst: '0.0.0.0/0', sport: '', dport: '443',  comment: 'HTTPS sortant',         enabled: true },
  { id: 'r7', chain: 'OUTPUT',  action: 'ACCEPT', proto: 'udp', src: '',           dst: '8.8.8.8',   sport: '', dport: '53',   comment: 'DNS',                   enabled: true },
  { id: 'r8', chain: 'FORWARD', action: 'DROP',   proto: 'all', src: '0.0.0.0/0',  dst: '0.0.0.0/0', sport: '', dport: '',    comment: 'Default deny',          enabled: true },
]

const DEMO_NODES = ['pve01', 'pve02', 'pve03']
const CHAINS     = ['INPUT', 'OUTPUT', 'FORWARD'] as const
const ACTIONS    = ['ACCEPT', 'DROP', 'REJECT'] as const
const PROTOS     = ['tcp', 'udp', 'icmp', 'all']

type Chain = 'ALL' | 'INPUT' | 'OUTPUT' | 'FORWARD'

const CHAIN_COLOR: Record<string, { bg: string; text: string }> = {
  INPUT:   { bg: '#6366f122', text: '#818cf8' },
  OUTPUT:  { bg: '#0891b222', text: '#22d3ee' },
  FORWARD: { bg: '#f59e0b22', text: '#f59e0b' },
}
const ACTION_COLOR: Record<string, { bg: string; text: string }> = {
  ACCEPT: { bg: '#10b98122', text: '#10b981' },
  DROP:   { bg: '#ef444422', text: '#ef4444' },
  REJECT: { bg: '#f9731622', text: '#f97316' },
}

const EMPTY_FORM: Partial<FwRule> = {
  chain: 'INPUT', action: 'ACCEPT', proto: 'tcp', src: '', dst: '', sport: '', dport: '', comment: '', enabled: true,
}

export default function VmFirewallPage() {
  const { clusters, selectedCluster } = useAppStore()

  const [selectedNode, setSelectedNode] = useState(DEMO_NODES[0])
  const [rules, setRules] = useState<FwRule[]>(DEMO_RULES)
  const [filterChain, setFilterChain] = useState<Chain>('ALL')
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState<Partial<FwRule>>(EMPTY_FORM)

  const filtered = filterChain === 'ALL' ? rules : rules.filter(r => r.chain === filterChain)

  const countAccept = rules.filter(r => r.action === 'ACCEPT' && r.enabled).length
  const countDrop   = rules.filter(r => r.action === 'DROP'   && r.enabled).length

  const addRule = () => {
    const newRule: FwRule = {
      id: 'r' + Date.now(),
      chain:   (form.chain   ?? 'INPUT')  as FwRule['chain'],
      action:  (form.action  ?? 'ACCEPT') as FwRule['action'],
      proto:   form.proto   ?? 'tcp',
      src:     form.src     ?? '',
      dst:     form.dst     ?? '',
      sport:   form.sport   ?? '',
      dport:   form.dport   ?? '',
      comment: form.comment ?? '',
      enabled: true,
    }
    setRules(prev => [...prev, newRule])
    setModal(false)
    setForm(EMPTY_FORM)
  }

  const removeRule = (id: string) => setRules(prev => prev.filter(r => r.id !== id))

  const toggleRule = (id: string) => setRules(prev => prev.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r))

  const setF = (k: keyof FwRule, v: string) => setForm(f => ({ ...f, [k]: v }))

  return (
    <div className="flex-1 overflow-auto">
      <Header title="Firewall VM (iptables)" subtitle="Visualisation des règles iptables par nœud" />

      <div className="p-6 space-y-6">
        {/* Notice */}
        <div className="flex items-start gap-2 px-4 py-3 rounded-lg text-sm" style={{ backgroundColor: '#1e3a5f', border: '1px solid #2563eb', color: '#93c5fd' }}>
          <Info size={16} className="mt-0.5 flex-shrink-0" />
          <span>Ces règles sont indicatives — pour les appliquer, utilisez le terminal.</span>
        </div>

        {/* Node selector */}
        <div style={CARD} className="rounded-xl p-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-gray-400 mr-2">Nœud :</span>
          {DEMO_NODES.map(n => (
            <button
              key={n}
              onClick={() => setSelectedNode(n)}
              className="px-3 py-1 rounded-full text-sm font-medium transition-colors"
              style={
                selectedNode === n
                  ? { backgroundColor: '#6366f1', color: '#fff' }
                  : { backgroundColor: '#1e1e3a', color: '#94a3b8', border: '1px solid #2a2a4a' }
              }
            >
              {n}
            </button>
          ))}
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          <div style={CARD} className="rounded-xl p-4 flex items-center gap-3">
            <ShieldCheck size={22} className="text-green-400" />
            <div>
              <p className="text-2xl font-bold text-green-400">{countAccept}</p>
              <p className="text-xs text-gray-400">Règles ACCEPT</p>
            </div>
          </div>
          <div style={CARD} className="rounded-xl p-4 flex items-center gap-3">
            <ShieldOff size={22} className="text-red-400" />
            <div>
              <p className="text-2xl font-bold text-red-400">{countDrop}</p>
              <p className="text-xs text-gray-400">Règles DROP</p>
            </div>
          </div>
          <div style={CARD} className="rounded-xl p-4 flex items-center gap-3">
            <ShieldCheck size={22} className="text-harmony-400" />
            <div>
              <p className="text-2xl font-bold text-white">{rules.length}</p>
              <p className="text-xs text-gray-400">Total règles</p>
            </div>
          </div>
        </div>

        {/* Chain filter + add button */}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex gap-2 flex-wrap">
            {(['ALL', ...CHAINS] as Chain[]).map(c => {
              const cc = CHAIN_COLOR[c]
              return (
                <button
                  key={c}
                  onClick={() => setFilterChain(c)}
                  className="px-3 py-1 rounded-full text-xs font-medium transition-colors"
                  style={filterChain === c
                    ? (cc ? { backgroundColor: cc.bg, color: cc.text, border: `1px solid ${cc.text}` } : { backgroundColor: '#6366f1', color: '#fff' })
                    : { backgroundColor: '#1e1e3a', color: '#94a3b8', border: '1px solid #2a2a4a' }
                  }
                >
                  {c}
                </button>
              )
            })}
          </div>
          <button
            onClick={() => { setForm(EMPTY_FORM); setModal(true) }}
            className="btn-primary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          >
            <Plus size={15} /> Ajouter règle
          </button>
        </div>

        {/* Table */}
        <div style={CARD} className="rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                {['#', 'Chain', 'Action', 'Proto', 'Source', 'Destination', 'Port dst', 'Commentaire', 'Actif', ''].map(h => (
                  <th key={h} className="px-3 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => {
                const cc = CHAIN_COLOR[r.chain]
                const ac = ACTION_COLOR[r.action] ?? { bg: '#6366f122', text: '#818cf8' }
                return (
                  <tr
                    key={r.id}
                    style={{
                      borderBottom: '1px solid #1e1e3a',
                      opacity: r.enabled ? 1 : 0.4,
                    }}
                  >
                    <td className="px-3 py-2.5 text-gray-500 font-mono text-xs">{i + 1}</td>
                    <td className="px-3 py-2.5">
                      <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: cc?.bg ?? '#1e1e3a', color: cc?.text ?? '#94a3b8' }}>{r.chain}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="px-2 py-0.5 rounded text-xs font-bold" style={{ backgroundColor: ac.bg, color: ac.text }}>{r.action}</span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-300 uppercase text-xs font-mono">{r.proto}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-gray-400">{r.src || <span className="text-gray-600">—</span>}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-gray-400">{r.dst || <span className="text-gray-600">—</span>}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-white">{r.dport || <span className="text-gray-600">—</span>}</td>
                    <td className="px-3 py-2.5 text-gray-400 text-xs">{r.comment}</td>
                    <td className="px-3 py-2.5">
                      <button
                        onClick={() => toggleRule(r.id)}
                        className="w-10 h-5 rounded-full relative transition-colors flex-shrink-0"
                        style={{ backgroundColor: r.enabled ? '#6366f1' : '#2a2a4a' }}
                        title={r.enabled ? 'Désactiver' : 'Activer'}
                      >
                        <span
                          className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform"
                          style={{ left: r.enabled ? 'calc(100% - 18px)' : '2px' }}
                        />
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        onClick={() => removeRule(r.id)}
                        className="p-1 rounded text-gray-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <p className="text-center text-sm text-gray-600 py-8">Aucune règle pour ce filtre</p>
          )}
        </div>
      </div>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <div style={{ ...CARD, width: 480 }} className="rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">Ajouter une règle</h3>
              <button onClick={() => setModal(false)} className="text-gray-500 hover:text-white"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Chain</label>
                <select value={form.chain} onChange={e => setF('chain', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT}>
                  {CHAINS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Action</label>
                <select value={form.action} onChange={e => setF('action', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT}>
                  {ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Protocole</label>
                <select value={form.proto} onChange={e => setF('proto', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT}>
                  {PROTOS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Port destination</label>
                <input value={form.dport} onChange={e => setF('dport', e.target.value)} placeholder="ex: 443" className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Source (CIDR)</label>
                <input value={form.src} onChange={e => setF('src', e.target.value)} placeholder="ex: 0.0.0.0/0" className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Destination</label>
                <input value={form.dst} onChange={e => setF('dst', e.target.value)} placeholder="ex: 10.0.0.0/8" className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
              </div>
              <div className="col-span-2">
                <label className="text-xs text-gray-400 block mb-1">Commentaire</label>
                <input value={form.comment} onChange={e => setF('comment', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm text-white outline-none" style={INPUT} />
              </div>
            </div>

            <div className="mt-3 px-3 py-2 rounded-lg text-xs" style={{ backgroundColor: '#1e3a5f', color: '#93c5fd', border: '1px solid #2563eb' }}>
              Note : Ces règles sont indicatives — pour les appliquer, utilisez le terminal.
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              <button onClick={addRule} className="btn-primary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium">
                <Save size={14} /> Ajouter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
