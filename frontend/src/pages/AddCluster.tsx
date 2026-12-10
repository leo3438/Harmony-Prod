import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { HypervisorType } from '../api/types'
import type { AddClusterPayload } from '../api/clusters'
import { addCluster, getClusters, getClusterSettings, updateCluster } from '../api/clusters'
import { LoadError } from '../components/ui/LoadError'
import { HypervisorBadge } from '../components/ui/HypervisorBadge'
import { useAppStore } from '../store/appStore'
import { Server, Cloud, Container, Box, Cpu, MonitorPlay, Globe } from 'lucide-react'

const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const HYPERVISOR_OPTIONS: Array<{ type: HypervisorType; label: string; icon: React.ReactNode; desc: string }> = [
  { type: 'proxmox', label: 'Proxmox VE',      icon: <Server size={18} />,      desc: 'API PVE port 8006' },
  { type: 'vmware',  label: 'VMware vSphere',   icon: <MonitorPlay size={18} />, desc: 'vCenter / ESXi port 443' },
  { type: 'libvirt', label: 'KVM / libvirt',    icon: <Cpu size={18} />,         desc: 'Via SSH ou socket' },
  { type: 'xcpng',   label: 'XCP-ng',           icon: <Box size={18} />,         desc: 'XenAPI port 443' },
  { type: 'hyperv',  label: 'Hyper-V',          icon: <Server size={18} />,      desc: 'WinRM HTTPS port 5986' },
  { type: 'docker',  label: 'Docker',           icon: <Container size={18} />,   desc: 'Docker Engine API' },
  { type: 'aws',     label: 'AWS EC2',          icon: <Cloud size={18} />,       desc: 'AWS API (IAM keys)' },
]

const HYPERVISOR_COLORS: Record<HypervisorType, string> = {
  proxmox: '#e4a11b',
  vmware:  '#61AFE0',
  libvirt: '#22c55e',
  xcpng:   '#a855f7',
  hyperv:  '#3b82f6',
  docker:  '#0ea5e9',
  aws:     '#f97316',
}

interface FormState {
  name: string
  type: HypervisorType
  host: string
  port: string
  username: string
  password: string
  auth: 'token' | 'password'   // Proxmox only
  token_id: string
  token_secret: string
  verify_ssl: boolean
  ssh_key: string
  tls: boolean
  client_cert: string
  client_key: string
  region: string
}

const DEFAULT_PORTS: Record<HypervisorType, string> = {
  proxmox: '8006',
  vmware:  '443',
  libvirt: '22',
  xcpng:   '443',
  hyperv:  '5986',
  docker:  '2376',
  aws:     '',
}

const INITIAL_STATE: FormState = {
  name: '',
  type: 'proxmox',
  host: '',
  port: '8006',
  username: '',
  password: '',
  auth: 'token',
  token_id: '',
  token_secret: '',
  verify_ssl: false, // Proxmox signs its own certificate unless told otherwise
  ssh_key: '',
  tls: true,
  client_cert: '',
  client_key: '',
  region: 'eu-west-1',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-gray-400">{label}</span>
      {children}
    </label>
  )
}

function TextInput({
  value, onChange, placeholder, type = 'text',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
      style={INPUT_STYLE}
    />
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${checked ? 'bg-harmony-500' : 'bg-gray-700'}`}
      >
        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
      </button>
      <span className="text-sm text-gray-300">{label}</span>
    </label>
  )
}

export default function AddCluster() {
  const { id } = useParams()
  return <ClusterForm key={id ?? 'new'} id={id} />
}

/** Adds a cluster, or edits the one given */
function ClusterForm({ id }: { id?: string }) {
  const navigate = useNavigate()
  const addToast = useAppStore(s => s.addToast)
  const setClusters = useAppStore(s => s.setClusters)
  const [form, setForm] = useState<FormState>(INITIAL_STATE)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [ready, setReady] = useState(!id)
  const [saved, setSaved] = useState<string[]>([])

  useEffect(() => {
    if (!id) return
    getClusterSettings(id).then(c => {
      setForm({
        ...INITIAL_STATE,
        name: c.name, type: c.type, host: c.host, port: String(c.port), verify_ssl: c.verify_ssl,
        username: c.username ?? '', token_id: c.token_id ?? '', auth: c.token_id ? 'token' : 'password',
        region: c.region ?? INITIAL_STATE.region, tls: Boolean(c.tls), client_cert: c.client_cert ?? '',
      })
      setSaved(c.saved_secrets)
      setReady(true)
    }).catch(e => setLoadError(errorMessage(e)))
  }, [id])

  const secretHint = (key: string, hint: string) => saved.includes(key) ? 'Laisser vide pour ne pas changer' : hint

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm(prev => ({ ...prev, [key]: value }))
  }

  const handleTypeChange = (type: HypervisorType) => {
    setForm(prev => ({
      ...prev,
      type,
      port: DEFAULT_PORTS[type],
      username: type === 'hyperv' ? 'DOMAIN\\Administrator' : type === 'libvirt' ? 'root' : '',
    }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) { setError('Le nom du cluster est requis.'); return }
    if (!form.host.trim() && form.type !== 'aws') { setError('L\'hôte est requis.'); return }

    setLoading(true)
    setError('')

    const withToken = form.type === 'proxmox' && form.auth === 'token'
    const payload: AddClusterPayload = {
      name: form.name.trim(),
      type: form.type,
      host: form.host.trim(),
      port: form.port ? parseInt(form.port, 10) : undefined,
      username: form.username.trim() || undefined,
      password: form.password || undefined,
      token_id: withToken ? form.token_id.trim() : undefined,
      token_secret: withToken ? form.token_secret.trim() : undefined,
      verify_ssl: form.type !== 'docker' ? form.verify_ssl : undefined,
      ssh_key: form.type === 'libvirt' && form.ssh_key ? form.ssh_key : undefined,
      tls: form.type === 'docker' ? form.tls : undefined,
      client_cert: form.type === 'docker' && form.client_cert ? form.client_cert : undefined,
      client_key: form.type === 'docker' && form.client_key ? form.client_key : undefined,
      region: form.type === 'aws' ? form.region : undefined,
    }

    try {
      if (id) await updateCluster(id, payload)
      else await addCluster(payload)
    } catch (e) {
      setError(`Hyperviseur non ${id ? 'modifié' : 'ajouté'} : ${errorMessage(e)}`)
      setLoading(false)
      return
    }
    addToast(`Hyperviseur « ${form.name} » ${id ? 'modifié' : 'ajouté'}`, 'success')
    try {
      setClusters(await getClusters())
    } catch (e) {
      addToast(`Liste non rafraîchie : ${errorMessage(e)}`, 'error')
    } finally {
      setLoading(false)
    }
    navigate('/settings')
  }

  const color = HYPERVISOR_COLORS[form.type]

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <Globe size={18} style={{ color }} />
        <h1 className="text-lg font-semibold text-white">{id ? 'Modifier un hyperviseur' : 'Ajouter un hyperviseur'}</h1>
      </div>

      <div className="flex-1 overflow-auto p-6">
        <LoadError message={loadError} />
        {ready && <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">

          {/* Sélecteur de type */}
          {!id && <section className="card space-y-4">
            <h2 className="font-semibold text-white text-sm">Type d'hyperviseur</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {HYPERVISOR_OPTIONS.map(opt => {
                const isSelected = form.type === opt.type
                const c = HYPERVISOR_COLORS[opt.type]
                return (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => handleTypeChange(opt.type)}
                    className="flex flex-col items-start gap-1.5 rounded-lg px-3 py-2.5 text-left transition-all"
                    style={{
                      backgroundColor: isSelected ? `${c}1a` : '#1a1a2e',
                      border: `1px solid ${isSelected ? c : '#2a2a4a'}`,
                    }}
                  >
                    <span style={{ color: isSelected ? c : '#6b7280' }}>{opt.icon}</span>
                    <span className="text-xs font-semibold text-white">{opt.label}</span>
                    <span className="text-[10px] text-gray-500">{opt.desc}</span>
                  </button>
                )
              })}
            </div>
          </section>}

          {/* Champs communs */}
          <section className="card space-y-4">
            <h2 className="font-semibold text-white text-sm flex items-center gap-2">
              Configuration
              <HypervisorBadge type={form.type} />
            </h2>

            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <Field label="Nom du cluster">
                  <TextInput value={form.name} onChange={v => set('name', v)} placeholder="ex: Production" />
                </Field>
              </div>

              {/* Champs AWS */}
              {form.type === 'aws' && (
                <>
                  <Field label="Access Key ID">
                    <TextInput value={form.username} onChange={v => set('username', v)} placeholder="AKIAIOSFODNN7EXAMPLE" />
                  </Field>
                  <Field label="Secret Access Key">
                    <TextInput value={form.password} onChange={v => set('password', v)} type="password" placeholder={secretHint('password', '••••••••')} />
                  </Field>
                  <Field label="Région AWS">
                    <TextInput value={form.region} onChange={v => set('region', v)} placeholder="eu-west-1" />
                  </Field>
                </>
              )}

              {/* Champs avec host */}
              {form.type !== 'aws' && (
                <>
                  <Field label="Hôte / IP">
                    <TextInput value={form.host} onChange={v => set('host', v)} placeholder="192.168.1.10 ou hostname" />
                  </Field>
                  <Field label="Port">
                    <TextInput value={form.port} onChange={v => set('port', v)} placeholder={DEFAULT_PORTS[form.type]} />
                  </Field>
                </>
              )}

              {form.type === 'proxmox' && (
                <>
                  <div className="col-span-2 flex gap-2" role="radiogroup" aria-label="Connexion">
                    {([['token', "Jeton d'API (conseillé)"], ['password', 'Mot de passe']] as const).map(([auth, label]) => (
                      <button
                        key={auth} type="button" role="radio" aria-checked={form.auth === auth} onClick={() => set('auth', auth)}
                        className={`px-3 py-1.5 rounded-lg text-sm ${form.auth === auth ? 'bg-harmony-500 text-white' : 'text-gray-400'}`}
                        style={form.auth === auth ? undefined : INPUT_STYLE}
                      >{label}</button>
                    ))}
                  </div>
                  {form.auth === 'token' && (
                    <>
                      <Field label="Identifiant du jeton">
                        <TextInput value={form.token_id} onChange={v => set('token_id', v)} placeholder="root@pam!harmony" />
                      </Field>
                      <Field label="Secret du jeton">
                        <TextInput value={form.token_secret} onChange={v => set('token_secret', v)} type="password" placeholder={secretHint('token_secret', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx')} />
                      </Field>
                      <p className="col-span-2 text-xs text-gray-500">
                        À créer dans Proxmox : Datacenter › Permissions › API Tokens, sans « Privilege Separation ».
                        Les pages qui passent par SSH (services, paquets, processus…) ont aussi besoin du mot de passe ci-dessous.
                      </p>
                    </>
                  )}
                </>
              )}

              {/* Username / password (tous sauf AWS géré ci-dessus) */}
              {form.type !== 'aws' && form.type !== 'docker' && (
                <>
                  <Field label={form.type === 'hyperv' ? 'Utilisateur (DOMAIN\\user)' : form.type === 'proxmox' && form.auth === 'token' ? 'Utilisateur SSH (facultatif)' : 'Utilisateur'}>
                    <TextInput
                      value={form.username}
                      onChange={v => set('username', v)}
                      placeholder={
                        form.type === 'proxmox' ? 'root@pam' :
                        form.type === 'hyperv'  ? 'DOMAIN\\Administrator' :
                        form.type === 'libvirt' ? 'root' : 'admin'
                      }
                    />
                  </Field>
                  <Field label={form.type === 'proxmox' && form.auth === 'token' ? 'Mot de passe SSH (facultatif)' : 'Mot de passe'}>
                    <TextInput value={form.password} onChange={v => set('password', v)} type="password" placeholder={secretHint('password', '••••••••')} />
                  </Field>
                </>
              )}

              {/* SSH key pour libvirt */}
              {form.type === 'libvirt' && (
                <div className="col-span-2">
                  <Field label="Clé SSH privée (optionnel)">
                    <textarea
                      value={form.ssh_key}
                      onChange={e => set('ssh_key', e.target.value)}
                      placeholder={secretHint('ssh_key', '-----BEGIN OPENSSH PRIVATE KEY-----...')}
                      rows={4}
                      className="w-full text-gray-200 text-xs font-mono rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500 resize-none"
                      style={INPUT_STYLE}
                    />
                  </Field>
                </div>
              )}

              {form.type === 'docker' && form.tls && ([
                ['client_cert', 'Certificat client (cert.pem)', '-----BEGIN CERTIFICATE-----...'],
                ['client_key', 'Clé du certificat (key.pem)', secretHint('client_key', '-----BEGIN PRIVATE KEY-----...')],
              ] as const).map(([key, label, hint]) => (
                <div key={key} className="col-span-2">
                  <Field label={label}>
                    <textarea
                      value={form[key]}
                      onChange={e => set(key, e.target.value)}
                      placeholder={hint}
                      rows={3}
                      className="w-full text-gray-200 text-xs font-mono rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500 resize-none"
                      style={INPUT_STYLE}
                    />
                  </Field>
                </div>
              ))}

              {/* Toggles */}
              <div className="col-span-2 flex flex-wrap gap-6 pt-1">
                {['proxmox', 'vmware', 'xcpng', 'hyperv'].includes(form.type) && (
                  <Toggle checked={form.verify_ssl} onChange={v => set('verify_ssl', v)} label="Exiger un certificat garanti par une autorité (Let's Encrypt…)" />
                )}
                {['proxmox', 'vmware', 'xcpng', 'hyperv'].includes(form.type) && !form.verify_ssl && (
                  <p className="text-xs text-gray-500">Harmony retiendra le certificat actuel du serveur et refusera de s'y connecter s'il change.</p>
                )}
                {form.type === 'docker' && (
                  <Toggle checked={form.tls} onChange={v => set('tls', v)} label="TLS activé" />
                )}
                {form.type === 'docker' && !form.tls && (
                  <p className="text-xs text-gray-500">Sans TLS, seul le Docker de la machine de Harmony (localhost) est accepté.</p>
                )}
                {form.type === 'hyperv' && form.port === '5985' && (
                  <p className="text-xs text-yellow-400">Le port 5985 ne vérifie pas l'identité du serveur. Préférer WinRM en HTTPS (5986).</p>
                )}
              </div>
            </div>
          </section>

          {/* Erreur */}
          {error && (
            <div className="rounded-lg px-4 py-2 text-sm text-red-400" style={{ backgroundColor: '#2a0a0a', border: '1px solid #f8717144' }}>
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={loading}
              className="btn-primary flex items-center gap-2 disabled:opacity-50"
            >
              {loading ? 'Connexion en cours…' : id ? 'Enregistrer' : 'Ajouter l\'hyperviseur'}
            </button>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
              style={INPUT_STYLE}
            >
              Annuler
            </button>
          </div>
        </form>}
      </div>
    </div>
  )
}
