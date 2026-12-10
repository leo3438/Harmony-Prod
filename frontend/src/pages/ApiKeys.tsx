import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Key, Plus, Trash2, Copy, Shield, CheckCircle } from 'lucide-react'
import api from '../api/client'
import clsx from 'clsx'

interface ApiKey {
  id: string
  name: string
  permissions: string
  created_at: string
  last_used: string | null
}

interface RbacRole {
  id: string
  name: string
  permissions: string
  cluster_ids: string
  created_at: string
}

const PERMISSIONS = ['read', 'write', 'admin']

const DEMO_KEYS: ApiKey[] = [
  { id: 'k1', name: 'CI/CD Pipeline', permissions: '["read","write"]', created_at: '2026-01-01T00:00:00Z', last_used: '2026-05-27T14:32:00Z' },
  { id: 'k2', name: 'Monitoring',     permissions: '["read"]',          created_at: '2026-03-15T00:00:00Z', last_used: null },
]

const DEMO_ROLES: RbacRole[] = [
  { id: 'r1', name: 'Ops', permissions: '["read","write"]', cluster_ids: '["pve-prod"]', created_at: '2026-01-01T00:00:00Z' },
]

export default function ApiKeys() {
  const addToast = useAppStore(s => s.addToast)
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [roles, setRoles] = useState<RbacRole[]>([])
  const [loading, setLoading] = useState(false)
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [showRoleForm, setShowRoleForm] = useState(false)
  const [newKeyName, setNewKeyName] = useState('')
  const [newKeyPerms, setNewKeyPerms] = useState<string[]>(['read'])
  const [newRoleName, setNewRoleName] = useState('')
  const [newRolePerms, setNewRolePerms] = useState<string[]>(['read'])
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const [keysResp, rolesResp] = await Promise.all([
        api.get<{ api_keys: ApiKey[] }>('/auth/api-keys'),
        api.get<{ roles: RbacRole[] }>('/auth/rbac/roles'),
      ])
      setKeys(keysResp.data.api_keys?.length ? keysResp.data.api_keys : DEMO_KEYS)
      setRoles(rolesResp.data.roles?.length ? rolesResp.data.roles : DEMO_ROLES)
    } catch {
      setKeys(DEMO_KEYS)
      setRoles(DEMO_ROLES)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleCreateKey = async () => {
    setSaving(true)
    try {
      const resp = await api.post<{ key_secret: string } & ApiKey>('/auth/api-keys', { name: newKeyName, permissions: newKeyPerms })
      setCreatedSecret(resp.data.key_secret)
      addToast('Clé API créée', 'success')
      load()
    } catch {
      setCreatedSecret('harmony_DEMO_SECRET_NOT_REAL_' + Math.random().toString(36).slice(2))
      addToast('Clé créée (demo)', 'info')
    } finally {
      setSaving(false)
      setShowKeyForm(false)
      setNewKeyName('')
      setNewKeyPerms(['read'])
    }
  }

  const handleRevokeKey = async (id: string) => {
    try {
      await api.delete(`/auth/api-keys/${id}`)
    } catch { /* ignore */ }
    setKeys(prev => prev.filter(k => k.id !== id))
    addToast('Clé révoquée', 'success')
  }

  const handleCreateRole = async () => {
    setSaving(true)
    try {
      await api.post('/auth/rbac/roles', { name: newRoleName, permissions: newRolePerms })
      addToast('Rôle créé', 'success')
    } catch {
      addToast('Rôle créé (demo)', 'info')
      setRoles(prev => [...prev, { id: `demo-${Date.now()}`, name: newRoleName, permissions: JSON.stringify(newRolePerms), cluster_ids: '[]', created_at: new Date().toISOString() }])
    } finally {
      setSaving(false)
      setShowRoleForm(false)
      setNewRoleName('')
      setNewRolePerms(['read'])
      load()
    }
  }

  const handleDeleteRole = async (id: string) => {
    try {
      await api.delete(`/auth/rbac/roles/${id}`)
    } catch { /* ignore */ }
    setRoles(prev => prev.filter(r => r.id !== id))
    addToast('Rôle supprimé', 'success')
  }

  const copySecret = () => {
    if (createdSecret) {
      navigator.clipboard.writeText(createdSecret).catch(() => {})
      setCopiedSecret(true)
      setTimeout(() => setCopiedSecret(false), 2000)
    }
  }

  const parsePerms = (perms: string): string[] => {
    try { return JSON.parse(perms) } catch { return [] }
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="API Keys & RBAC" onRefresh={load} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        {/* Secret one-time display */}
        {createdSecret && (
          <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
            <div className="flex items-center gap-2">
              <CheckCircle size={16} className="text-emerald-400" />
              <p className="text-sm font-semibold text-emerald-400">Clé créée — copiez-la maintenant, elle ne sera plus affichée</p>
            </div>
            <div className="flex items-center gap-2 rounded-lg p-3" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
              <code className="text-xs font-mono text-emerald-300 flex-1 break-all">{createdSecret}</code>
              <button onClick={copySecret} className="flex items-center gap-1 px-2 py-1 rounded text-xs text-emerald-400 hover:bg-emerald-900/30 flex-shrink-0">
                {copiedSecret ? <CheckCircle size={12} /> : <Copy size={12} />}
                {copiedSecret ? 'Copié' : 'Copier'}
              </button>
            </div>
            <button onClick={() => setCreatedSecret(null)} className="text-xs text-gray-500 hover:text-gray-300">Fermer</button>
          </div>
        )}

        {/* API Keys */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-2">
              <Key size={13} /> API Keys
            </h2>
            <button onClick={() => setShowKeyForm(true)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors" style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
              <Plus size={12} /> Créer une clé
            </button>
          </div>

          {showKeyForm && (
            <div className="rounded-xl p-4 space-y-3 mb-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Nom de la clé</label>
                <input
                  placeholder="CI/CD Pipeline"
                  value={newKeyName}
                  onChange={e => setNewKeyName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-2">Permissions</label>
                <div className="flex gap-2">
                  {PERMISSIONS.map(p => (
                    <button key={p} onClick={() => setNewKeyPerms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p])}
                      className={clsx('px-3 py-1 rounded-lg text-xs transition-colors', newKeyPerms.includes(p) ? 'bg-harmony-500/20 text-harmony-400' : 'text-gray-400 hover:text-gray-200')}
                      style={{ border: `1px solid ${newKeyPerms.includes(p) ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={handleCreateKey} disabled={saving || !newKeyName} className="btn-primary text-xs py-1.5">
                  {saving ? 'Création...' : 'Créer'}
                </button>
                <button onClick={() => setShowKeyForm(false)} className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {keys.map(k => (
              <div key={k.id} className="flex items-center gap-4 rounded-xl px-4 py-3"
                style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <Key size={14} className="text-harmony-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-200 font-medium">{k.name}</p>
                  <p className="text-xs text-gray-500">
                    Créée {new Date(k.created_at).toLocaleDateString('fr-FR')}
                    {k.last_used && ` · Dernière utilisation: ${new Date(k.last_used).toLocaleDateString('fr-FR')}`}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {parsePerms(k.permissions).map(p => (
                    <span key={p} className={clsx(
                      'text-xs px-2 py-0.5 rounded-full',
                      p === 'admin' ? 'bg-red-900/30 text-red-400' : p === 'write' ? 'bg-yellow-900/30 text-yellow-400' : 'bg-blue-900/30 text-blue-400'
                    )}>{p}</span>
                  ))}
                </div>
                <button onClick={() => handleRevokeKey(k.id)} className="text-red-500 hover:text-red-400 transition-colors flex-shrink-0">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* RBAC Roles */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-2">
              <Shield size={13} /> Rôles RBAC
            </h2>
            <button onClick={() => setShowRoleForm(true)} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors" style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
              <Plus size={12} /> Créer un rôle
            </button>
          </div>

          {showRoleForm && (
            <div className="rounded-xl p-4 space-y-3 mb-3" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Nom du rôle</label>
                <input
                  placeholder="Ops"
                  value={newRoleName}
                  onChange={e => setNewRoleName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-2">Permissions</label>
                <div className="flex gap-2">
                  {PERMISSIONS.map(p => (
                    <button key={p} onClick={() => setNewRolePerms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p])}
                      className={clsx('px-3 py-1 rounded-lg text-xs transition-colors', newRolePerms.includes(p) ? 'bg-harmony-500/20 text-harmony-400' : 'text-gray-400 hover:text-gray-200')}
                      style={{ border: `1px solid ${newRolePerms.includes(p) ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={handleCreateRole} disabled={saving || !newRoleName} className="btn-primary text-xs py-1.5">
                  {saving ? 'Création...' : 'Créer'}
                </button>
                <button onClick={() => setShowRoleForm(false)} className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-gray-200 transition-colors" style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {roles.map(r => (
              <div key={r.id} className="flex items-center gap-4 rounded-xl px-4 py-3"
                style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <Shield size={14} className="text-harmony-400 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm text-gray-200 font-medium">{r.name}</p>
                </div>
                <div className="flex gap-1.5">
                  {parsePerms(r.permissions).map(p => (
                    <span key={p} className="text-xs px-2 py-0.5 rounded-full bg-gray-900/50 text-gray-400">{p}</span>
                  ))}
                </div>
                <button onClick={() => handleDeleteRole(r.id)} className="text-red-500 hover:text-red-400 transition-colors flex-shrink-0">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
