import { Fingerprint } from '../ui/icon'
import api from '../../api/client'
import { errorMessage } from '../../api/errors'
import { useFetch } from '../../hooks/useFetch'
import { useAppStore } from '../../store/appStore'
import { LoadError } from '../ui/LoadError'

interface Servers {
  ssh: { host: string; type: string; fingerprint: string }[]
  tls: { host: string; port: number; fingerprint: string }[]
}

export function TrustedServers() {
  const { data, error, reload } = useFetch<Servers>('/trusted-servers')
  const addToast = useAppStore(s => s.addToast)

  const servers = [
    ...(data?.tls ?? []).map(s => ({ label: `${s.host}:${s.port}`, kind: 'Certificat', fingerprint: s.fingerprint, id: { kind: 'tls', host: s.host, port: s.port } })),
    ...(data?.ssh ?? []).map(s => ({ label: s.host, kind: 'SSH', fingerprint: s.fingerprint, id: { kind: 'ssh', host: s.host } })),
  ]

  const forget = async (label: string, id: object) => {
    if (!confirm(`Oublier l'identité de ${label} ?\n\nHarmony fera confiance au prochain serveur qui répondra à cette adresse. À faire seulement si vous savez pourquoi elle a changé.`)) return
    try {
      await api.post('/trusted-servers/forget', id)
      addToast('Identité oubliée', 'success')
    } catch (e) {
      addToast(`Identité non oubliée : ${errorMessage(e)}`, 'error')
    }
    reload()
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold text-white flex items-center gap-2"><Fingerprint size={16} className="text-indigo-400" /> Identité des serveurs</h2>
      <p className="text-xs text-gray-500">
        Harmony retient l'identité de chaque serveur à la première connexion, et refuse de s'y connecter si elle change.
        Après une réinstallation ou un changement de certificat, oubliez l'ancienne ici.
      </p>
      <LoadError message={error} />
      {data && servers.length === 0 && <p className="text-sm text-gray-500">Aucun serveur connu</p>}
      {servers.map(s => (
        <div key={`${s.kind} ${s.label} ${s.fingerprint}`} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }}>
          <div className="min-w-0">
            <p className="text-sm text-white">{s.label} <span className="text-xs text-gray-500">{s.kind}</span></p>
            <p className="text-xs text-gray-500 font-mono truncate" title={s.fingerprint}>{s.fingerprint}</p>
          </div>
          <button onClick={() => forget(s.label, s.id)} className="text-xs text-red-400 hover:text-red-300 flex-shrink-0">Oublier</button>
        </div>
      ))}
    </section>
  )
}
