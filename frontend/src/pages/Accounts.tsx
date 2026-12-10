import { useState } from 'react'
import { KeyRound, Plus, ShieldOff, Trash2 } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { LoadError } from '../components/ui/LoadError'
import { useFetch } from '../hooks/useFetch'
import { useAppStore } from '../store/appStore'
import { useAuthStore } from '../store/authStore'
import { errorMessage } from '../api/errors'
import {
  createAccount, deleteAccount, resetAccountTotp, setAccountPassword, setAccountRole,
  type HarmonyUser,
} from '../api/auth'

// Same rule as the backend (harmony/settings.py), which has the last word
const MIN_LENGTH = 12
const ROLES = { admin: 'Admin : tous les droits', viewer: 'Lecture seule' } as const
type Role = keyof typeof ROLES

const FIELD = 'px-3 py-2 rounded-lg text-sm text-gray-200 outline-none'
const FIELD_STYLE = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }
const ICON = 'p-1.5 rounded text-gray-400 hover:text-white hover:bg-white/5'

const RoleOptions = () => <>{Object.entries(ROLES).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</>

function CreateForm({ onCreate }: { onCreate: (name: string, password: string, role: Role) => Promise<boolean> }) {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('viewer')
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    const created = await onCreate(name.trim(), password, role)
    setSaving(false)
    if (created) { setName(''); setPassword(''); setRole('viewer') }
  }

  return (
    <form onSubmit={submit} className="card space-y-3">
      <h2 className="text-sm font-semibold text-white">Nouveau compte</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-gray-400">Nom d'utilisateur
          <input value={name} onChange={e => setName(e.target.value)} autoComplete="off" className={`block mt-1 ${FIELD}`} style={FIELD_STYLE} />
        </label>
        <label className="text-xs text-gray-400">Mot de passe ({MIN_LENGTH} caractères minimum)
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" className={`block mt-1 ${FIELD}`} style={FIELD_STYLE} />
        </label>
        <label className="text-xs text-gray-400">Rôle
          <select value={role} onChange={e => setRole(e.target.value as Role)} className={`block mt-1 ${FIELD}`} style={FIELD_STYLE}><RoleOptions /></select>
        </label>
        <button type="submit" disabled={saving || !name.trim() || password.length < MIN_LENGTH} className="btn-primary flex items-center gap-2 text-sm disabled:opacity-40">
          <Plus size={14} /> Créer
        </button>
      </div>
    </form>
  )
}

function PasswordForm({ account, onSave, onCancel }: { account: HarmonyUser; onSave: (password: string) => void; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); onSave(password) }} className="flex flex-wrap items-end gap-3 mt-3">
      <label className="text-xs text-gray-400">Nouveau mot de passe de {account.username} ({MIN_LENGTH} caractères minimum)
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" autoFocus className={`block mt-1 ${FIELD}`} style={FIELD_STYLE} />
      </label>
      <button type="submit" disabled={password.length < MIN_LENGTH} className="btn-primary text-sm disabled:opacity-40">Enregistrer</button>
      <button type="button" onClick={onCancel} className="text-sm text-gray-400 hover:text-white py-2">Annuler</button>
    </form>
  )
}

export default function Accounts() {
  const { data: accounts, error, loading, reload } = useFetch<HarmonyUser[]>('/auth/users')
  const me = useAuthStore(s => s.user)
  const addToast = useAppStore(s => s.addToast)
  const [editing, setEditing] = useState<string | null>(null)

  /** Runs an action, says how it went, and shows the real state again. */
  const run = async (done: string, action: () => Promise<unknown>) => {
    try {
      await action()
      addToast(done, 'success')
      return true
    } catch (e) {
      addToast(`Rien n'a été changé : ${errorMessage(e)}`, 'error')
      return false
    } finally {
      reload()
    }
  }

  const remove = (a: HarmonyUser) => {
    const note = a.ldap ? "\n\nLe compte sera recréé en lecture seule à la prochaine connexion, sauf si l'annuaire LDAP la refuse."
      : a.sso ? "\n\nSon adresse reste autorisée : le compte sera recréé en lecture seule à la prochaine connexion SSO, sauf si vous la retirez des réglages." : ''
    if (confirm(`Supprimer le compte « ${a.username} » ?${note}`)) run('Compte supprimé', () => deleteAccount(a.id))
  }
  const dropTotp = (a: HarmonyUser) => {
    if (confirm(`Couper la 2FA de « ${a.username} » ? Son mot de passe suffira pour se connecter.`)) run('2FA coupée', () => resetAccountTotp(a.id))
  }
  const savePassword = async (a: HarmonyUser, password: string) => {
    if (await run('Mot de passe changé, ses sessions sont fermées', () => setAccountPassword(a.id, password))) setEditing(null)
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Comptes Harmony" subtitle="Qui peut se connecter à cette application" onRefresh={reload} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-4 max-w-4xl">
        <LoadError message={error} />
        <CreateForm onCreate={(name, password, role) => run('Compte créé', () => createAccount(name, password, role))} />
        {accounts?.map(a => {
          const mine = a.id === me?.id
          return (
            <div key={a.id} className="card" data-account={a.username}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white font-medium break-all">{a.username}{mine && <span className="text-gray-500"> (vous)</span>}</p>
                  <p className="text-xs text-gray-500">
                    {[a.ldap ? 'LDAP' : a.sso ? 'SSO' : 'Mot de passe', a.has_totp && '2FA active', a.role === 'client' && 'géré depuis la fiche client'].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {a.role === 'client' ? <span className="text-sm text-gray-400">Client</span>
                  : mine ? <span className="text-sm text-gray-400">{ROLES[a.role]}</span>
                  : (
                    <select
                      aria-label={`Rôle de ${a.username}`} value={a.role} className={FIELD} style={FIELD_STYLE}
                      onChange={e => { const role = e.target.value as Role; run('Rôle changé, ses sessions sont fermées', () => setAccountRole(a.id, role)) }}
                    ><RoleOptions /></select>
                  )}
                {!mine && (
                  <div className="flex gap-1">
                    {!a.sso && <button className={ICON} title="Changer le mot de passe" onClick={() => setEditing(a.id)}><KeyRound size={15} /></button>}
                    {a.has_totp && <button className={ICON} title="Couper la 2FA" onClick={() => dropTotp(a)}><ShieldOff size={15} /></button>}
                    <button className={`${ICON} hover:text-red-400`} title="Supprimer" onClick={() => remove(a)}><Trash2 size={15} /></button>
                  </div>
                )}
              </div>
              {editing === a.id && <PasswordForm account={a} onSave={p => savePassword(a, p)} onCancel={() => setEditing(null)} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}
