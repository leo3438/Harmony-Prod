import { tint } from '../theme/colors'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { Header } from '../components/layout/Header'
import { Copy, CheckCircle, ChevronDown, ChevronRight, Lock, Globe, Zap } from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import { backendOrigin } from '../utils/backend'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT = { backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }

const METHOD_COLOR: Record<string, string> = {
  GET: 'var(--ok)', POST: 'var(--acc)', PUT: 'var(--warn)', DELETE: 'var(--err)', PATCH: 'var(--warn)'
}

interface Endpoint {
  method: string
  path: string
  desc: string
  params?: { name: string; type: string; desc: string; required?: boolean }[]
  body?: string
  response?: string
  tag: string
}

const ENDPOINTS: Endpoint[] = [
  // Clusters
  { method: 'GET',  path: '/api/clusters',                      desc: 'Liste tous les clusters Proxmox connectés', tag: 'Clusters',
    response: '[{"id":"pve-prod","name":"Production","host":"192.168.1.10","status":"connected","node_count":3,"vm_count":18}]' },
  { method: 'GET',  path: '/api/clusters/{id}/vms',             desc: 'Liste les VMs et LXC d\'un cluster', tag: 'Clusters',
    params: [{ name: 'id', type: 'string', desc: 'ID du cluster', required: true }] },
  { method: 'GET',  path: '/api/clusters/{id}/health',          desc: 'Score de santé global du cluster (0-100)', tag: 'Clusters',
    response: '{"cluster_score":87,"nodes":[...],"vms":[...]}' },

  // VMs
  { method: 'GET',  path: '/api/clusters/{id}/vms/{vmid}/notes',desc: 'Notes associées à une VM', tag: 'VMs',
    params: [{ name: 'id', type: 'string', desc: 'ID cluster', required: true }, { name: 'vmid', type: 'integer', desc: 'ID VM', required: true }] },
  { method: 'POST', path: '/api/clusters/{id}/vms/{vmid}/notes',desc: 'Ajouter une note à une VM', tag: 'VMs',
    body: '{"body":"Note de maintenance","author":"admin"}' },

  // SSL
  { method: 'GET',  path: '/api/ssl-certs',    desc: 'Liste tous les certificats SSL suivis', tag: 'SSL Certs',
    response: '[{"id":"...","name":"nginx-prod","domain":"example.com","expires_at":"2026-12-31"}]' },
  { method: 'POST', path: '/api/ssl-certs',    desc: 'Ajouter un certificat SSL', tag: 'SSL Certs',
    body: '{"name":"nginx-prod","domain":"example.com","issuer":"Let\'s Encrypt","expires_at":"2026-12-31"}' },
  { method: 'PUT',  path: '/api/ssl-certs/{id}',desc: 'Mettre à jour un certificat', tag: 'SSL Certs' },
  { method: 'DELETE',path: '/api/ssl-certs/{id}',desc: 'Supprimer un certificat', tag: 'SSL Certs' },

  // SSH Keys
  { method: 'GET',  path: '/api/ssh-keys',     desc: 'Inventaire des clés SSH', tag: 'SSH Keys' },
  { method: 'POST', path: '/api/ssh-keys',     desc: 'Ajouter une clé SSH', tag: 'SSH Keys',
    body: '{"name":"Deploy key","public_key":"ssh-ed25519 AAAA...","username":"deploy","vm_name":"nginx-prod"}' },

  // Runbooks
  { method: 'GET',  path: '/api/runbooks',     desc: 'Liste tous les runbooks', tag: 'Runbooks' },
  { method: 'GET',  path: '/api/runbooks/{id}',desc: 'Détail d\'un runbook', tag: 'Runbooks' },
  { method: 'POST', path: '/api/runbooks',     desc: 'Créer un runbook', tag: 'Runbooks',
    body: '{"title":"Mon runbook","category":"incident","content":"## Étapes\\n1. ...","tags":"nginx,prod"}' },

  // DR Plans
  { method: 'GET',  path: '/api/dr-plans',         desc: 'Liste les plans DR', tag: 'DR Plans' },
  { method: 'POST', path: '/api/dr-plans/{id}/test',desc: 'Contrôler les sauvegardes des machines d\'un plan DR', tag: 'DR Plans' },

  // SLA
  { method: 'GET',  path: '/api/sla',              desc: 'Vue SLA & uptime par VM', tag: 'SLA',
    params: [{ name: 'cluster_id', type: 'string', desc: 'Filtrer par cluster' }, { name: 'days', type: 'integer', desc: 'Fenêtre en jours (7/30/90)', required: false }] },

  // Patch
  { method: 'GET',  path: '/api/patch/{cluster_id}',            desc: 'État des patches par nœud', tag: 'Patches' },
  { method: 'POST', path: '/api/patch/{cluster_id}/{node}/scan', desc: 'Lancer un scan de patches sur un nœud', tag: 'Patches' },

  // Rapport PDF
  { method: 'GET',  path: '/api/sysadmin-report/pdf', desc: 'Générer un rapport PDF sysadmin complet', tag: 'Rapports',
    params: [{ name: 'cluster_id', type: 'string', desc: 'Filtrer par cluster' }],
    response: 'application/pdf (binary)' },
]

const TAGS = [...new Set(ENDPOINTS.map(e => e.tag))]

function EndpointRow({ ep }: { ep: Endpoint }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const color = METHOD_COLOR[ep.method] ?? 'var(--mut)'

  const copy = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left">
        <span className="text-[10px] font-bold px-2 py-0.5 rounded font-mono flex-shrink-0 w-14 text-center"
          style={{ color, backgroundColor: `${tint(color, '20')}` }}>{ep.method}</span>
        <span className="text-sm font-mono text-gray-300 flex-1">{ep.path}</span>
        <span className="text-xs text-gray-500 hidden sm:block flex-1">{ep.desc}</span>
        {open ? <ChevronDown size={14} className="text-gray-600" /> : <ChevronRight size={14} className="text-gray-600" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 text-xs">
          <p className="text-gray-400">{ep.desc}</p>
          {ep.params && ep.params.length > 0 && (
            <div>
              <p className="text-gray-500 uppercase tracking-wider text-[10px] mb-1">Paramètres</p>
              <table className="w-full">
                <tbody>
                  {ep.params.map(p => (
                    <tr key={p.name} style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 50%, transparent)' }}>
                      <td className="py-1.5 pr-3 font-mono text-harmony-300">{p.name}</td>
                      <td className="py-1.5 pr-3 text-gray-500">{p.type}</td>
                      <td className="py-1.5 pr-3 text-gray-400">{p.desc}</td>
                      <td className="py-1.5">{p.required ? <span className="text-red-400">requis</span> : <span className="text-gray-600">optionnel</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {ep.body && (
            <div>
              <p className="text-gray-500 uppercase tracking-wider text-[10px] mb-1">Body (JSON)</p>
              <div className="relative">
                <pre className="rounded-lg p-3 text-xs text-emerald-300 font-mono overflow-x-auto" style={{ backgroundColor: 'var(--bg)' }}>
                  {ep.body}
                </pre>
                <button onClick={() => copy(ep.body!)} className="absolute top-2 right-2 text-gray-600 hover:text-gray-300">
                  {copied ? <CheckCircle size={12} className="text-emerald-400" /> : <Copy size={12} />}
                </button>
              </div>
            </div>
          )}
          {ep.response && (
            <div>
              <p className="text-gray-500 uppercase tracking-wider text-[10px] mb-1">Réponse exemple</p>
              <pre className="rounded-lg p-3 text-xs text-blue-300 font-mono overflow-x-auto" style={{ backgroundColor: 'var(--bg)' }}>
                {ep.response}
              </pre>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button onClick={() => copy(`curl -H "Authorization: Bearer YOUR_TOKEN" ${backendOrigin()}${ep.path}`)}
              className="flex items-center gap-1.5 px-2 py-1 rounded text-[10px] text-gray-400 hover:text-gray-200 transition-colors"
              style={{ border: '1px solid var(--line)' }}>
              <Copy size={10} /> Copier curl
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function ApiDocs() {
  const addToast = useAppStore(s => s.addToast)
  const [activeTag, setActiveTag] = useState('Clusters')
  const [copied, setCopied] = useState(false)

  const copy = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    addToast('Copié !', 'info')
  }

  const filtered = ENDPOINTS.filter(e => e.tag === activeTag)

  return (
    <div className="flex flex-col h-full">
      <Header title="API Docs" loading={false} onRefresh={() => {}} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Documentation API</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            API REST Harmony · Base URL : <code className="text-harmony-300 font-mono">{backendOrigin()}</code>
          </p>
        </div>

        {/* Auth */}
        <div className="rounded-xl p-5 space-y-3" style={CARD}>
          <div className="flex items-center gap-2">
            <Lock size={14} className="text-harmony-400" />
            <span className="text-sm font-semibold text-white">Authentification</span>
          </div>
          <p className="text-xs text-gray-400">
            Toutes les requêtes doivent inclure le header <code className="text-harmony-300">Authorization: Bearer &lt;token&gt;</code>.
            Créez une clé sur la page <Link to="/api-keys" className="text-harmony-300 underline">Clés API</Link>.
          </p>
          <div className="rounded-lg p-3 text-xs font-mono text-gray-400" style={{ backgroundColor: 'var(--bg)' }}>
            <span className="text-gray-600">$ </span>
            <span className="text-emerald-300">curl</span>
            <span> -H </span>
            <span className="text-yellow-300">"Authorization: Bearer &lt;token&gt;"</span>
            <span className="text-gray-300"> {backendOrigin()}/api/clusters</span>
          </div>
        </div>

        {/* Endpoints */}
        <div className="flex gap-6">
          {/* Tags sidebar */}
          <div className="w-44 flex-shrink-0 space-y-1">
            {TAGS.map(tag => (
              <button key={tag} onClick={() => setActiveTag(tag)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${activeTag === tag ? 'bg-harmony-500/20 text-harmony-300' : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'}`}>
                <Globe size={11} className="inline mr-2" />
                {tag}
                <span className="ml-auto float-right text-gray-600">
                  {ENDPOINTS.filter(e => e.tag === tag).length}
                </span>
              </button>
            ))}
          </div>

          {/* Endpoint list */}
          <div className="flex-1 rounded-xl overflow-hidden" style={CARD}>
            <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--bg)' }}>
              <h2 className="text-sm font-semibold text-white">{activeTag}</h2>
              <p className="text-xs text-gray-500">{filtered.length} endpoint{filtered.length > 1 ? 's' : ''}</p>
            </div>
            {filtered.map((ep, i) => <EndpointRow key={i} ep={ep} />)}
          </div>
        </div>
      </div>
    </div>
  )
}
