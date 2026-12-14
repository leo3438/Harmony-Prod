import { useState } from 'react'
import { changeMyPassword } from '../../api/access/auth'
import { errorMessage } from '../../api/errors'
import { useAuthStore } from '../../store/authStore'
import { useAppStore } from '../../store/appStore'

// Same rule as the backend (harmony/settings.py), which has the last word
const MIN_LENGTH = 12

const EMPTY = { current: '', next: '', confirm: '' }
type Field = keyof typeof EMPTY
const FIELDS = [
  { key: 'current', label: 'Mot de passe actuel', autoComplete: 'current-password' },
  { key: 'next', label: `Nouveau mot de passe (${MIN_LENGTH} caractères minimum)`, autoComplete: 'new-password' },
  { key: 'confirm', label: 'Confirmer le nouveau mot de passe', autoComplete: 'new-password' },
] as const

export function ChangePassword() {
  const setAuth = useAuthStore(s => s.setAuth)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const addToast = useAppStore(s => s.addToast)
  const [bad, setBad] = useState<Field | null>(null)

  const mismatch = form.confirm !== '' && form.next !== form.confirm

  /** The field to fix and why, or null when the form can be sent */
  const problem = (): [Field, string] | null => {
    if (!form.current) return ['current', 'Saisissez votre mot de passe actuel']
    if (form.next.length < MIN_LENGTH) return ['next', `Le nouveau mot de passe doit faire au moins ${MIN_LENGTH} caractères`]
    if (form.next !== form.confirm) return ['confirm', 'Les deux nouveaux mots de passe sont différents']
    return null
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    const refused = problem()
    if (refused) { setBad(refused[0]); addToast(refused[1], 'error'); return }
    setBad(null)
    setSaving(true)
    try {
      const { token, user } = await changeMyPassword(form.current, form.next)
      setAuth(token, user)
      setForm(EMPTY)
      addToast('Mot de passe changé. Vos autres sessions ont été fermées.', 'success')
    } catch (err) {
      const field = (err as { response?: { data?: { field?: string } } }).response?.data?.field
      setBad(field === 'current_password' ? 'current' : field === 'new_password' ? 'next' : null)
      addToast(`Mot de passe non changé : ${errorMessage(err)}`, 'error')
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
            onChange={e => { setForm(f => ({ ...f, [key]: e.target.value })); if (bad === key) setBad(null) }}
            aria-invalid={bad === key || (key === 'confirm' && mismatch)}
            className="field block w-full mt-1.5"
          />
        </label>
      ))}
      <div><button type="submit" disabled={saving} className="btn bp">{saving ? 'Changement…' : 'Changer le mot de passe'}</button></div>
    </form>
  )
}
