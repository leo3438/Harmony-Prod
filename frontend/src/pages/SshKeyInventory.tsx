import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { listSshKeys, createSshKey, deleteSshKey } from '../api/sysadmin'
import type { SshKey } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'
import { Key, Plus, Trash2, Copy, Search } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }
const EMPTY: Partial<SshKey> = { name: '', public_key: '', username: 'root', vm_name: '', notes: '' }

export default function SshKeyInventory() {
  const [keys, setKeys] = useState<SshKey[]>([])
  const [loading, setLoading] = useState(false)
  const [modal, setModal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Partial<SshKey>>(EMPTY)
  const [search, setSearch] = useState('')
  const addToast = useAppStore(s => s.addToast)

  const load = () => { setLoading(true); listSshKeys()
      .then(r => { setKeys(r); setError(null) })
      .catch(e => { setKeys([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const save = async () => {
    if (!form.public_key?.trim()) return
    try {
      const k = await createSshKey(form)
      setKeys(prev => [k, ...prev])
      setModal(false); setForm(EMPTY)
      addToast('Clé SSH ajoutée', 'success')
    } catch (e) { addToast(`Clé non ajoutée : ${errorMessage(e)}`, 'error') }
  }

  const del = async (id: string) => {
    try {
      await deleteSshKey(id)
      setKeys(prev => prev.filter(k => k.id !== id))
    } catch (e) {
      addToast(`Clé non supprimée : ${errorMessage(e)}`, 'error')
    }
  }

  const copy = (text: string) => { navigator.clipboard.writeText(text); addToast('Copié !', 'info') }

  const filtered = keys.filter(k =>
    k.name.toLowerCase().includes(search.toLowerCase()) ||
    k.vm_name.toLowerCase().includes(search.toLowerCase()) ||
    k.fingerprint.includes(search)
  )

  return (
    <div className="flex flex-col h-full">
      <Header title="Clés SSH" loading={loading} onRefresh={load} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Inventaire Clés SSH</h1>
            <p className="text-sm text-gray-400 mt-0.5">{keys.length} clé{keys.length > 1 ? 's' : ''} enregistrée{keys.length > 1 ? 's' : ''}</p>
          </div>
          <button onClick={() => { setForm(EMPTY); setModal(true) }} className="btn-primary flex items-center gap-2">
            <Plus size={15} /> Ajouter
          </button>
        </div>

        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher…"
            className="pl-9 pr-3 py-2 text-sm text-gray-200 rounded-lg outline-none focus:ring-1 focus:ring-harmony-500 w-64"
            style={INPUT} />
        </div>

        <div className="rounded-xl overflow-hidden" style={CARD}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0f0f1a' }}>
                {['Nom', 'Utilisateur', 'VM', 'Fingerprint', 'Notes', ''].map(h => (
                  <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(key => (
                <tr key={key.id} style={{ borderBottom: '1px solid rgba(42,42,74,0.5)' }}
                  className="hover:bg-white/5 transition-colors group">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Key size={14} className="text-harmony-400" />
                      <span className="text-gray-200 font-medium">{key.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-400 font-mono text-xs">{key.username}</td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{key.vm_name || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-mono text-gray-500 truncate max-w-[160px]">{key.fingerprint || '—'}</span>
                      {key.fingerprint && (
                        <button onClick={() => copy(key.fingerprint)} className="opacity-0 group-hover:opacity-100 text-gray-600 hover:text-gray-300">
                          <Copy size={11} />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{key.notes || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => copy(key.public_key)} className="text-gray-500 hover:text-harmony-400">
                        <Copy size={13} />
                      </button>
                      <button onClick={() => del(key.id)} className="text-gray-500 hover:text-red-400">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && !error && (
            <div className="text-center py-12 text-gray-500">
              <Key size={32} className="mx-auto mb-3 text-gray-700" />
              <p>Aucune clé SSH enregistrée</p>
            </div>
          )}
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" style={CARD}>
            <h2 className="text-base font-semibold text-white">Ajouter une clé SSH</h2>
            {[
              { key: 'name', label: 'Nom', placeholder: 'Ma clé admin' },
              { key: 'username', label: 'Utilisateur', placeholder: 'root' },
              { key: 'vm_name', label: 'VM associée', placeholder: 'nginx-prod (optionnel)' },
              { key: 'notes', label: 'Notes', placeholder: '' },
            ].map(({ key, label, placeholder }) => (
              <div key={key}>
                <label className="text-xs text-gray-400 block mb-1">{label}</label>
                <input placeholder={placeholder}
                  value={(form as Record<string, string>)[key] ?? ''}
                  onChange={e => setForm(prev => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-harmony-500"
                  style={INPUT} />
              </div>
            ))}
            <div>
              <label className="text-xs text-gray-400 block mb-1">Clé publique (ssh-rsa / ed25519…)</label>
              <textarea rows={4} placeholder="ssh-ed25519 AAAA..."
                value={form.public_key ?? ''}
                onChange={e => setForm(prev => ({ ...prev, public_key: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 font-mono outline-none focus:ring-1 focus:ring-harmony-500 resize-none"
                style={INPUT} />
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={save} className="flex-1 btn-primary">Ajouter</button>
              <button onClick={() => setModal(false)}
                className="flex-1 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
