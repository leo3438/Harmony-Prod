import { useState } from 'react'
import { updateMe } from '../../api/access/auth'
import { errorMessage } from '../../api/errors'
import { ChangePassword } from '../../components/auth/ChangePassword'
import { useAuthStore } from '../../store/authStore'
import TwoFactor from './TotpSetup'

const ROLE = { admin: 'Administrateur', viewer: 'Lecture seule', client: 'Client' } as const

function Identity() {
  const { token, user, setAuth } = useAuthStore()
  const [form, setForm] = useState({
    username: user?.username ?? '', display_name: user?.display_name ?? '', email: user?.email ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  if (!user || !token) return null

  const changed = form.username !== user.username || form.display_name !== (user.display_name ?? '')
    || form.email !== (user.email ?? '')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMessage(null)
    try {
      const fresh = await updateMe(form)
      setAuth(token, { ...user, ...fresh })
      setMessage({ ok: true, text: 'Enregistré.' })
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm(f => ({ ...f, [key]: e.target.value }))
    setMessage(null)
  }

  return (
    <form onSubmit={submit} className="flex flex-col" style={{ gap: 12, maxWidth: 420 }} aria-labelledby="id-title">
      <h2 id="id-title" style={{ fontSize: 17, fontWeight: 600 }}>Identité</h2>
      <label className="block text-sm" style={{ color: 'var(--ink2)' }}>
        Nom de compte, pour se connecter
        <input className="field block w-full mt-1.5" value={form.username} onChange={set('username')}
          autoComplete="username" disabled={user.external} />
        {user.external && (
          <span className="block mt-1" style={{ color: 'var(--mut)', fontSize: 13 }}>
            Ce compte vient de l'annuaire (SSO ou LDAP) : son nom et son mot de passe s'y changent.
          </span>
        )}
      </label>
      <label className="block text-sm" style={{ color: 'var(--ink2)' }}>
        Nom affiché
        <input className="field block w-full mt-1.5" value={form.display_name} onChange={set('display_name')}
          placeholder="Par exemple Marie Dupont" autoComplete="name" />
      </label>
      <label className="block text-sm" style={{ color: 'var(--ink2)' }}>
        Adresse e-mail
        <input className="field block w-full mt-1.5" type="email" value={form.email} onChange={set('email')}
          placeholder="nom@exemple.fr" autoComplete="email" />
      </label>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} style={{ color: message.ok ? 'var(--ok)' : 'var(--err)', fontSize: 14 }}>
          {message.text}
        </p>
      )}
      <div><button type="submit" className="btn bp" disabled={!changed || saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </form>
  )
}

export default function Account() {
  const user = useAuthStore(s => s.user)
  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col" style={{ gap: 32 }}>
      <div>
        <h1 className="text-[22px] md:text-[26px] font-semibold" style={{ color: 'var(--ink)' }}>Mon compte</h1>
        {user && (
          <p style={{ color: 'var(--mut)', marginTop: 4 }}>
            {ROLE[user.role]}, créé le {new Date(user.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR')}
          </p>
        )}
      </div>
      {user ? <Identity /> : (
        <p style={{ color: 'var(--ink2)' }}>La connexion est désactivée sur ce serveur : il n'y a pas de compte à régler.</p>
      )}
      {user && <hr style={{ border: 0, borderTop: '1px solid var(--line)' }} />}
      {user && !user.external && <ChangePassword />}
      {user && !user.external && <hr style={{ border: 0, borderTop: '1px solid var(--line)' }} />}
      {user && <TwoFactor />}
    </div>
  )
}
