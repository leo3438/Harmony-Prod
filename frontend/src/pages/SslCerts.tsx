import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { listSslCerts, createSslCert, updateSslCert, deleteSslCert } from '../api/sysadmin'
import type { SslCert } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'
import { Shield, Plus, Trash2, AlertTriangle, CheckCircle, Clock, Edit2 } from 'lucide-react'
import { ExportPdfButton } from '../components/ui/ExportPdfButton'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

function daysUntil(dateStr: string) {
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000)
}

function ExpiryBadge({ date }: { date: string }) {
  const days = daysUntil(date)
  const color = days < 0 ? '#ef4444' : days < 14 ? '#ef4444' : days < 30 ? '#f97316' : days < 60 ? '#f59e0b' : '#10b981'
  const label = days < 0 ? 'Expiré' : `J-${days}`
  return (
    <span className="text-xs font-bold px-2 py-0.5 rounded font-mono"
      style={{ color, backgroundColor: `${color}20`, border: `1px solid ${color}40` }}>
      {label}
    </span>
  )
}

const EMPTY: Partial<SslCert> = { name: '', domain: '', issuer: '', expires_at: '', vm_name: '', notes: '', auto_renew: false }

export default function SslCerts() {
  const [certs, setCerts] = useState<SslCert[]>([])
  const [loading, setLoading] = useState(false)
  const [modal, setModal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Partial<SslCert>>(EMPTY)
  const addToast = useAppStore(s => s.addToast)

  const load = () => { setLoading(true); listSslCerts()
      .then(r => { setCerts(r); setError(null) })
      .catch(e => { setCerts([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const save = async () => {
    try {
      if (editing.id) { const c = await updateSslCert(editing.id, editing); setCerts(prev => prev.map(x => x.id === c.id ? c : x)) }
      else { const c = await createSslCert(editing); setCerts(prev => [...prev, c]) }
      setModal(false); setEditing(EMPTY)
      addToast('Certificat sauvegardé', 'success')
    } catch (e) { addToast(`Certificat non sauvegardé : ${errorMessage(e)}`, 'error') }
  }

  const del = async (id: string) => {
    try {
      await deleteSslCert(id)
      setCerts(prev => prev.filter(c => c.id !== id))
      addToast('Certificat supprimé', 'info')
    } catch (e) {
      addToast(`Certificat non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const expiring30 = certs.filter(c => { const d = daysUntil(c.expires_at); return d >= 0 && d < 30 })
  const expired = certs.filter(c => daysUntil(c.expires_at) < 0)

  return (
    <div className="flex flex-col h-full">
      <Header title="Certificats SSL" loading={loading} onRefresh={load} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Certificats SSL</h1>
            <p className="text-sm text-gray-400 mt-0.5">{certs.length} certificat{certs.length > 1 ? 's' : ''} suivi{certs.length > 1 ? 's' : ''}</p>
          </div>
          <div className="flex items-center gap-2">
            <ExportPdfButton endpoint="/sysadmin-report/pdf" filename="rapport_ssl.pdf" label="PDF" />
            <button onClick={() => { setEditing(EMPTY); setModal(true) }}
              className="btn-primary flex items-center gap-2">
              <Plus size={15} /> Ajouter
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><AlertTriangle size={14} className="text-red-400" /><span className="text-xs text-gray-400">Expirés</span></div>
            <p className="text-2xl font-bold text-red-400">{expired.length}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><Clock size={14} className="text-orange-400" /><span className="text-xs text-gray-400">Expire dans 30j</span></div>
            <p className="text-2xl font-bold text-orange-400">{expiring30.length}</p>
          </div>
          <div className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-1"><CheckCircle size={14} className="text-emerald-400" /><span className="text-xs text-gray-400">Valides</span></div>
            <p className="text-2xl font-bold text-emerald-400">{certs.length - expired.length - expiring30.length}</p>
          </div>
        </div>

        {/* Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...certs].sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime()).map(cert => (
            <div key={cert.id} className="rounded-xl p-4 space-y-3" style={CARD}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Shield size={16} className="text-harmony-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-white">{cert.name}</p>
                    <p className="text-xs text-gray-500 font-mono">{cert.domain}</p>
                  </div>
                </div>
                <ExpiryBadge date={cert.expires_at} />
              </div>
              <div className="space-y-1 text-xs text-gray-400">
                {cert.vm_name && <p>VM : <span className="text-gray-200">{cert.vm_name}</span></p>}
                {cert.issuer && <p>Émetteur : <span className="text-gray-200">{cert.issuer}</span></p>}
                <p>Expire le : <span className="text-gray-200">{new Date(cert.expires_at).toLocaleDateString('fr-FR')}</span></p>
                {cert.auto_renew && <p className="text-emerald-400">✓ Renouvellement auto</p>}
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={() => { setEditing(cert); setModal(true) }}
                  className="flex items-center gap-1 px-2 py-1 rounded text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                  style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
                  <Edit2 size={11} /> Modifier
                </button>
                <button onClick={() => del(cert.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-xs text-red-400 hover:bg-red-900/20 transition-colors"
                  style={{ border: '1px solid rgba(248,113,113,0.2)' }}>
                  <Trash2 size={11} /> Supprimer
                </button>
              </div>
            </div>
          ))}
        </div>

        {certs.length === 0 && !loading && !error && (
          <div className="rounded-xl p-12 text-center" style={CARD}>
            <Shield size={40} className="mx-auto mb-3 text-gray-700" />
            <p className="text-gray-400">Aucun certificat suivi</p>
            <button onClick={() => { setEditing(EMPTY); setModal(true) }}
              className="mt-4 btn-primary flex items-center gap-2 mx-auto">
              <Plus size={15} /> Ajouter un certificat
            </button>
          </div>
        )}
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl p-6 space-y-4" style={CARD}>
            <h2 className="text-base font-semibold text-white">{editing.id ? 'Modifier' : 'Ajouter'} un certificat</h2>
            {[
              { key: 'name', label: 'Nom', placeholder: 'Mon cert nginx' },
              { key: 'domain', label: 'Domaine', placeholder: 'example.com' },
              { key: 'issuer', label: 'Émetteur', placeholder: "Let's Encrypt" },
              { key: 'expires_at', label: 'Expiration', placeholder: '', type: 'date' },
              { key: 'vm_name', label: 'VM associée', placeholder: 'nginx-prod' },
              { key: 'notes', label: 'Notes', placeholder: '' },
            ].map(({ key, label, placeholder, type }) => (
              <div key={key}>
                <label className="text-xs text-gray-400 block mb-1">{label}</label>
                <input type={type || 'text'} placeholder={placeholder}
                  value={(editing as Record<string, string>)[key] ?? ''}
                  onChange={e => setEditing(prev => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500"
                  style={INPUT} />
              </div>
            ))}
            <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
              <input type="checkbox" checked={!!editing.auto_renew}
                onChange={e => setEditing(prev => ({ ...prev, auto_renew: e.target.checked }))} />
              Renouvellement automatique
            </label>
            <div className="flex gap-3 pt-2">
              <button onClick={save} className="flex-1 btn-primary">Sauvegarder</button>
              <button onClick={() => setModal(false)}
                className="flex-1 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                style={INPUT}>Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
