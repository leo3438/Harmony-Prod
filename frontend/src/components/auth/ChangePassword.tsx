import { useState } from 'react'
import { changeMyPassword } from '../../api/access/auth'
import { errorMessage } from '../../api/errors'
import { useAuthStore } from '../../store/authStore'

// Same rule as the backend (harmony/settings.py), which has the last word
const MIN_LENGTH = 12

const EMPTY = { current: '', next: '', confirm: '' }
const FIELDS = [
  { key: 'current', label: 'Mot de passe actuel', autoComplete: 'current-password' },
  { key: 'next', label: `Nouveau mot de passe (${MIN_LENGTH} caractères minimum)`, autoComplete: 'new-password' },
  { key: 'confirm', label: 'Confirmer le nouveau mot de passe', autoComplete: 'new-password' },
] as const

export function ChangePassword() {
  const setAuth = useAuthStore(s => s.setAuth)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)

  const mismatch = form.confirm !== '' && form.next !== form.confirm
  const ready = form.current && form.next.length >= MIN_LENGTH && form.next === form.confirm && !saving

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    setError('')
    try {
      const { token, user } = await changeMyPassword(form.current, form.next)
      setAuth(token, user)
      setForm(EMPTY)
      setChanged(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col" style={{ gap: 12, maxWidth: 420 }} aria-labelledby="pw-title">
      <h2 id="pw-title" style={{ fontSize: 17, fontWeight: 600 }}>Mot de passe</h2>
      {FIELDS.map(({ key, label, autoComplete }) => (
        <label key={key} className="block text-sm" style={{ color: 'var(--ink2)' }}>{label}
          <input
            type="password" autoComplete={autoComplete} value={form[key]}
            onChange={e => { setForm(f => ({ ...f, [key]: e.target.value })); setChanged(false) }}
            className="field block w-full mt-1.5"
          />
        </label>
      ))}
      {mismatch && <p className="text-xs text-red-300">Les deux mots de passe sont différents.</p>}
      {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
      {changed && <p className="text-sm text-emerald-400" role="status">Mot de passe changé. Vos autres sessions ont été fermées.</p>}
      <div><button type="submit" disabled={!ready} className="btn bp">{saving ? 'Changement…' : 'Changer le mot de passe'}</button></div>
    </form>
  )
}
