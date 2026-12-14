import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Key, Plus, Eye, EyeOff, Trash2, Edit2, Loader2, CheckCircle, XCircle, Wifi } from '../components/ui/icon'
import { listCredentials, createCredential, updateCredential, deleteCredential, testCredential } from '../api/credentials'
import type { Credential } from '../api/credentials'
import { useAppStore } from '../store/appStore'

const TYPE_LABELS: Record<string, string> = {
  ssh_password: 'SSH Password',
  ssh_key: 'SSH Key',
  api_token: 'API Token',
  pfsense: 'pfSense',
  custom: 'Custom',
}

const TYPE_COLORS: Record<string, string> = {
  ssh_password: 'bg-blue-900/40 text-blue-300 border-blue-700/40',
  ssh_key: 'bg-cyan-900/40 text-cyan-300 border-cyan-700/40',
  api_token: 'bg-violet-900/40 text-violet-300 border-violet-700/40',
  pfsense: 'bg-orange-900/40 text-orange-300 border-orange-700/40',
  custom: 'bg-gray-800/60 text-gray-300 border-gray-600/40',
}

const EMPTY_FORM: Omit<Credential, 'id' | 'created_at'> = {
  name: '', type: 'ssh_password', host: '', port: 22,
  username: '', secret: '', description: '', tags: '',
}

export default function CredentialVault() {
  const addToast = useAppStore(s => s.addToast)
  const [creds, setCreds] = useState<Credential[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<Omit<Credential, 'id' | 'created_at'>>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [testResults, setTestResults] = useState<Record<string, { success: boolean; message: string; latency_ms?: number }>>({})
  const [testing, setTesting] = useState<Record<string, boolean>>({})

  const load = async () => {
    setLoading(true)
    try {
      const data = await listCredentials()
      setCreds(data)
      setError(null)
    } catch (e) {
      setCreds([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const openCreate = () => {
    setEditId(null)
    setForm(EMPTY_FORM)
    setShowModal(true)
  }

  const openEdit = (c: Credential) => {
    setEditId(c.id)
    setForm({ name: c.name, type: c.type, host: c.host, port: c.port, username: c.username, secret: '***', description: c.description, tags: c.tags })
    setShowModal(true)
  }

  const handleSave = async () => {
    if (!form.name || !form.secret) { addToast('Nom et secret requis', 'error'); return }
    setSaving(true)
    try {
      if (editId) {
        await updateCredential(editId, form)
        addToast('Credential modifié', 'success')
      } else {
        await createCredential(form)
        addToast('Credential créé', 'success')
      }
      setShowModal(false)
      load()
    } catch (e) {
      addToast(`Credential non enregistré : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Supprimer ce credential ?')) return
    try {
      await deleteCredential(id)
      addToast('Credential supprimé', 'success')
      load()
    } catch (e) {
      addToast(`Credential non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const handleTest = async (id: string) => {
    setTesting(prev => ({ ...prev, [id]: true }))
    try {
      const result = await testCredential(id)
      setTestResults(prev => ({ ...prev, [id]: result }))
    } finally {
      setTesting(prev => ({ ...prev, [id]: false }))
    }
  }

  const inputCls = 'field w-full'

  const typeFields = () => {
    switch (form.type) {
      case 'ssh_password':
      case 'pfsense':
        return (
          <>
            <div><label className="text-xs text-gray-400 block mb-1">Hôte</label><input className={inputCls} value={form.host} onChange={e => setForm(p => ({ ...p, host: e.target.value }))} placeholder="192.168.1.x" /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Port</label><input className={inputCls} type="number" value={form.port} onChange={e => setForm(p => ({ ...p, port: +e.target.value }))} /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Utilisateur</label><input className={inputCls} value={form.username} onChange={e => setForm(p => ({ ...p, username: e.target.value }))} placeholder="root" /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Mot de passe</label><input className={inputCls} type="password" value={form.secret} onChange={e => setForm(p => ({ ...p, secret: e.target.value }))} placeholder="••••••" /></div>
          </>
        )
      case 'ssh_key':
        return (
          <>
            <div><label className="text-xs text-gray-400 block mb-1">Hôte</label><input className={inputCls} value={form.host} onChange={e => setForm(p => ({ ...p, host: e.target.value }))} placeholder="192.168.1.x" /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Port</label><input className={inputCls} type="number" value={form.port} onChange={e => setForm(p => ({ ...p, port: +e.target.value }))} /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Utilisateur</label><input className={inputCls} value={form.username} onChange={e => setForm(p => ({ ...p, username: e.target.value }))} placeholder="root" /></div>
            <div className="col-span-full"><label className="text-xs text-gray-400 block mb-1">Clé privée</label><textarea className={inputCls + ' h-28 resize-none font-mono text-xs'} value={form.secret} onChange={e => setForm(p => ({ ...p, secret: e.target.value }))} placeholder="-----BEGIN RSA PRIVATE KEY-----" /></div>
          </>
        )
      case 'api_token':
        return (
          <>
            <div><label className="text-xs text-gray-400 block mb-1">Hôte / URL</label><input className={inputCls} value={form.host} onChange={e => setForm(p => ({ ...p, host: e.target.value }))} placeholder="https://api.example.com" /></div>
            <div><label className="text-xs text-gray-400 block mb-1">Token</label><input className={inputCls} type="password" value={form.secret} onChange={e => setForm(p => ({ ...p, secret: e.target.value }))} placeholder="token..." /></div>
          </>
        )
      default:
        return (
          <div><label className="text-xs text-gray-400 block mb-1">Secret</label><input className={inputCls} type="password" value={form.secret} onChange={e => setForm(p => ({ ...p, secret: e.target.value }))} placeholder="••••••" /></div>
        )
    }
  }

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full bg-[var(--bg)]">
      {/* Header */}
      <div className="flex-shrink-0 px-6 py-5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="flex items-center gap-3">
          <Key size={20} className="text-harmony-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Coffre-fort de credentials</h1>
          <span className="text-xs text-gray-500 bg-[var(--hov)] px-2 py-0.5 rounded-full">{creds.length} entrées</span>
        </div>
        <button onClick={openCreate} className="btn bp">
          <Plus size={14} /> Ajouter
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto p-6">
        <LoadError message={error} />
        {loading ? (
          <div className="flex items-center justify-center py-20 gap-2 text-gray-500">
            <Loader2 size={18} className="animate-spin" /> Chargement…
          </div>
        ) : creds.length === 0 ? (
          <div className="text-center py-20">
            <Key size={40} className="text-gray-600 mx-auto mb-4" />
            <p className="text-gray-400 mb-2">Aucun credential enregistré</p>
            <button onClick={openCreate} className="btn bp mt-2"><Plus size={14} /> Ajouter un credential</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {creds.map(c => {
              const testR = testResults[c.id]
              return (
                <div key={c.id} className="rounded-xl p-5 space-y-3 flex flex-col" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${TYPE_COLORS[c.type] ?? TYPE_COLORS.custom}`}>
                          {TYPE_LABELS[c.type] ?? c.type}
                        </span>
                        {testR && (
                          <span className={`text-[10px] px-1.5 py-0.5 rounded flex items-center gap-1 ${testR.success ? 'text-emerald-300 bg-emerald-900/30' : 'text-red-300 bg-red-900/30'}`}>
                            {testR.success ? <CheckCircle size={9} /> : <XCircle size={9} />}
                            {testR.success ? `OK ${testR.latency_ms ?? 0}ms` : 'Échec'}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-white truncate">{c.name}</h3>
                      {c.host && <p className="text-xs text-gray-500 font-mono">{c.host}:{c.port}</p>}
                      {c.username && <p className="text-xs text-gray-500">{c.username}</p>}
                    </div>
                  </div>

                  {/* Secret */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-gray-500 flex-1">
                      {revealed[c.id] ? c.secret : '••••••••••••'}
                    </span>
                    <button onClick={() => setRevealed(p => ({ ...p, [c.id]: !p[c.id] }))} className="text-gray-600 hover:text-gray-400 transition-colors">
                      {revealed[c.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>

                  {/* Tags */}
                  {c.tags && (
                    <div className="flex flex-wrap gap-1">
                      {c.tags.split(',').filter(Boolean).map(tag => (
                        <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded text-harmony-300" style={{ backgroundColor: 'color-mix(in srgb, var(--acc) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}>
                          {tag.trim()}
                        </span>
                      ))}
                    </div>
                  )}

                  {c.description && <p className="text-xs text-gray-600 italic">{c.description}</p>}

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-1 mt-auto">
                    <button
                      onClick={() => handleTest(c.id)}
                      disabled={testing[c.id]}
                      className="flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-lg text-blue-300 hover:bg-blue-900/20 transition-colors disabled:opacity-50"
                      style={{ border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}
                    >
                      {testing[c.id] ? <Loader2 size={11} className="animate-spin" /> : <Wifi size={11} />}
                      Tester
                    </button>
                    <button onClick={() => openEdit(c)} className="flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-lg text-gray-400 hover:bg-white/5 transition-colors" style={{ border: '1px solid var(--line)' }}>
                      <Edit2 size={11} /> Modifier
                    </button>
                    <button onClick={() => handleDelete(c.id)} className="flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-lg text-red-400 hover:bg-red-900/20 transition-colors ml-auto" style={{ border: '1px solid color-mix(in srgb, var(--err) 20%, transparent)' }}>
                      <Trash2 size={11} /> Supprimer
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
            <h2 className="text-base font-semibold text-white">{editId ? 'Modifier le credential' : 'Nouveau credential'}</h2>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-full">
                <label className="text-xs text-gray-400 block mb-1">Nom</label>
                <input className={inputCls} value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="Mon credential" />
              </div>
              <div className="col-span-full">
                <label className="text-xs text-gray-400 block mb-1">Type</label>
                <select className={inputCls} value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as Credential['type'] }))}>
                  {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              {typeFields()}
              <div className="col-span-full">
                <label className="text-xs text-gray-400 block mb-1">Description</label>
                <input className={inputCls} value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="Description optionnelle" />
              </div>
              <div className="col-span-full">
                <label className="text-xs text-gray-400 block mb-1">Tags (séparés par virgule)</label>
                <input className={inputCls} value={form.tags} onChange={e => setForm(p => ({ ...p, tags: e.target.value }))} placeholder="prod,ssh,proxmox" />
              </div>
            </div>

            <div className="flex gap-2 justify-end pt-2">
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid var(--line)' }}>Annuler</button>
              <button onClick={handleSave} disabled={saving} className="btn bp">
                {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                {editId ? 'Sauvegarder' : 'Créer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
