import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import { Plus, Trash2, Edit2, Save, X, Search, Server } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

interface CmdbEntry {
  id: string
  vmid: number
  vm_name: string
  cluster_id: string
  os: string
  kernel: string
  ip: string
  fqdn: string
  owner: string
  env: string
  criticality: string
  sla_target: string
  contacts: string
  dependencies: string
  description: string
  tags: string
  notes: string
  updated_at: string
}

const EMPTY: Partial<CmdbEntry> = {
  vmid: 0, vm_name: '', cluster_id: 'pve-prod', os: '', kernel: '', ip: '', fqdn: '',
  owner: '', env: 'production', criticality: 'medium', sla_target: '99.9%',
  contacts: '', dependencies: '', description: '', tags: '', notes: '',
}

const DEMO_ENTRIES: CmdbEntry[] = [
  { id: '1', vmid: 100, vm_name: 'web-prod-01',    cluster_id: 'pve-prod', os: 'Debian 12',   kernel: '6.1.0-20',   ip: '10.0.1.10', fqdn: 'web-prod-01.infra.local',    owner: 'Équipe Web',  env: 'production', criticality: 'critical', sla_target: '99.9%', contacts: 'ops@example.com', dependencies: 'db-postgres-01, nginx-lb', description: 'Serveur web principal', tags: 'web,nginx,frontend', notes: 'Mise à jour prévue T3 2026', updated_at: new Date().toISOString() },
  { id: '2', vmid: 101, vm_name: 'db-postgres-01', cluster_id: 'pve-prod', os: 'Ubuntu 24.04', kernel: '6.8.0-31',   ip: '10.0.1.20', fqdn: 'db-postgres-01.infra.local', owner: 'DBA Team',   env: 'production', criticality: 'critical', sla_target: '99.99%', contacts: 'dba@example.com', dependencies: '', description: 'Base de données PostgreSQL principale', tags: 'db,postgres,sql', notes: 'Réplication activée vers db-replica-01', updated_at: new Date().toISOString() },
  { id: '3', vmid: 102, vm_name: 'app-staging',    cluster_id: 'pve-dev',  os: 'Debian 12',   kernel: '6.1.0-20',   ip: '10.0.2.10', fqdn: 'app-staging.dev.local',      owner: 'Dev Team',   env: 'staging',    criticality: 'low',      sla_target: '95%',   contacts: 'dev@example.com', dependencies: 'web-prod-01', description: 'Environnement de staging', tags: 'staging,test', notes: '', updated_at: new Date().toISOString() },
  { id: '4', vmid: 200, vm_name: 'nginx-lb',       cluster_id: 'pve-prod', os: 'Alpine 3.19', kernel: '6.6.0-0',    ip: '10.0.1.1',  fqdn: 'lb.infra.local',             owner: 'Infra Team', env: 'production', criticality: 'high',     sla_target: '99.9%', contacts: 'infra@example.com', dependencies: 'web-prod-01', description: 'Load balancer nginx', tags: 'lb,nginx,network', notes: '', updated_at: new Date().toISOString() },
]

const CRIT_COLOR: Record<string, { bg: string; text: string }> = {
  critical: { bg: '#ef444422', text: '#ef4444' },
  high:     { bg: '#f97316' + '22', text: '#f97316' },
  medium:   { bg: '#eab30822', text: '#eab308' },
  low:      { bg: '#10b98122', text: '#10b981' },
}
const ENV_COLOR: Record<string, { bg: string; text: string }> = {
  production: { bg: '#ef444422', text: '#ef4444' },
  staging:    { bg: '#f97316' + '22', text: '#f97316' },
  dev:        { bg: '#10b98122', text: '#10b981' },
}

function Badge({ val, map }: { val: string; map: Record<string, { bg: string; text: string }> }) {
  const c = map[val] ?? { bg: '#6366f122', text: '#818cf8' }
  return (
    <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: c.bg, color: c.text }}>
      {val}
    </span>
  )
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-gray-500 mb-0.5">{label}</p>
      <p className="text-sm text-gray-200">{value || <span className="text-gray-600 italic">—</span>}</p>
    </div>
  )
}

export default function Cmdb() {
  const addToast = useAppStore(s => s.addToast)
  const [entries, setEntries] = useState<CmdbEntry[]>(DEMO_ENTRIES)
  const [selected, setSelected] = useState<CmdbEntry | null>(DEMO_ENTRIES[0])
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Partial<CmdbEntry>>(EMPTY)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)

  const load = () => {
    setLoading(true)
    api.get<CmdbEntry[]>('/cmdb')
      .then(r => setEntries(r.data))
      .catch(() => setEntries(DEMO_ENTRIES))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const openNew = () => { setForm(EMPTY); setSelected(null); setEditing(true) }
  const openEdit = (e: CmdbEntry) => { setForm({ ...e }); setEditing(true) }

  const save = async () => {
    try {
      if (form.id) {
        const { data } = await api.put<CmdbEntry>(`/cmdb/${form.id}`, form)
        setEntries(prev => prev.map(e => e.id === form.id ? data : e))
        setSelected(data)
      } else {
        const { data } = await api.post<CmdbEntry>('/cmdb', form)
        setEntries(prev => [...prev, data])
        setSelected(data)
      }
      addToast({ id: Date.now().toString(), message: 'Fiche CMDB sauvegardée', type: 'success' })
      setEditing(false)
    } catch {
      addToast({ id: Date.now().toString(), message: 'Erreur lors de la sauvegarde', type: 'error' })
    }
  }

  const remove = async (e: CmdbEntry) => {
    if (!confirm(`Supprimer la fiche de ${e.vm_name} ?`)) return
    try {
      await api.delete(`/cmdb/${e.id}`)
      setEntries(prev => prev.filter(x => x.id !== e.id))
      if (selected?.id === e.id) { setSelected(null); setEditing(false) }
      addToast({ id: Date.now().toString(), message: 'Fiche supprimée', type: 'success' })
    } catch {
      addToast({ id: Date.now().toString(), message: 'Erreur suppression', type: 'error' })
    }
  }

  const filtered = entries.filter(e =>
    e.vm_name.toLowerCase().includes(search.toLowerCase()) ||
    e.owner.toLowerCase().includes(search.toLowerCase()) ||
    e.tags.toLowerCase().includes(search.toLowerCase())
  )

  const setF = (k: keyof CmdbEntry, v: string | number) => setForm(f => ({ ...f, [k]: v }))

  return (
    <div className="flex-1 overflow-auto">
      <Header title="CMDB" subtitle="Configuration Management Database — inventaire des actifs" />

      <div className="p-6 flex gap-4 h-[calc(100vh-120px)]">
        {/* Left panel */}
        <div style={CARD} className="w-72 flex-shrink-0 rounded-xl flex flex-col overflow-hidden">
          <div className="p-3 flex gap-2" style={{ borderBottom: '1px solid #2a2a4a' }}>
            <div className="flex-1 relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-gray-500" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Rechercher…"
                className="w-full pl-8 pr-3 py-1.5 rounded-lg text-sm text-white placeholder-gray-600 outline-none"
                style={INPUT}
              />
            </div>
            <button onClick={openNew} className="btn-primary p-1.5 rounded-lg" title="Nouvelle fiche">
              <Plus size={16} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.map(e => (
              <button
                key={e.id}
                onClick={() => { setSelected(e); setEditing(false) }}
                className="w-full text-left px-3 py-2.5 flex items-start gap-2 transition-colors"
                style={selected?.id === e.id
                  ? { backgroundColor: '#6366f115', borderLeft: '3px solid #6366f1' }
                  : { borderLeft: '3px solid transparent' }
                }
              >
                <Server size={14} className="mt-0.5 text-gray-500 flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{e.vm_name}</p>
                  <div className="flex gap-1 mt-0.5 flex-wrap">
                    <Badge val={e.env} map={ENV_COLOR} />
                    <Badge val={e.criticality} map={CRIT_COLOR} />
                  </div>
                </div>
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="text-xs text-gray-600 text-center py-6">Aucun résultat</p>
            )}
          </div>
        </div>

        {/* Right panel */}
        <div style={CARD} className="flex-1 rounded-xl flex flex-col overflow-hidden">
          {!selected && !editing && (
            <div className="flex-1 flex items-center justify-center text-gray-600 text-sm">
              Sélectionnez une fiche ou créez-en une nouvelle
            </div>
          )}

          {/* View mode */}
          {selected && !editing && (
            <div className="flex-1 overflow-y-auto p-5">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h2 className="text-xl font-bold text-white">{selected.vm_name}</h2>
                  <div className="flex gap-2 mt-1">
                    <Badge val={selected.env} map={ENV_COLOR} />
                    <Badge val={selected.criticality} map={CRIT_COLOR} />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => openEdit(selected)} className="px-3 py-1.5 rounded-lg text-sm flex items-center gap-1" style={{ backgroundColor: '#6366f122', color: '#818cf8', border: '1px solid #6366f1' }}>
                    <Edit2 size={13} /> Modifier
                  </button>
                  <button onClick={() => remove(selected)} className="px-3 py-1.5 rounded-lg text-sm flex items-center gap-1" style={{ backgroundColor: '#ef444422', color: '#ef4444', border: '1px solid #ef4444' }}>
                    <Trash2 size={13} /> Supprimer
                  </button>
                </div>
              </div>

              {/* Sections */}
              {[
                { title: 'Identification', fields: [
                  { label: 'VMID', value: selected.vmid },
                  { label: 'Cluster', value: selected.cluster_id },
                  { label: 'FQDN', value: selected.fqdn },
                  { label: 'IP', value: selected.ip },
                  { label: 'Tags', value: selected.tags },
                  { label: 'Description', value: selected.description },
                ]},
                { title: 'Infrastructure', fields: [
                  { label: 'OS', value: selected.os },
                  { label: 'Kernel', value: selected.kernel },
                  { label: 'SLA cible', value: selected.sla_target },
                  { label: 'Dépendances', value: selected.dependencies },
                ]},
                { title: 'Responsabilité', fields: [
                  { label: 'Propriétaire', value: selected.owner },
                  { label: 'Contacts', value: selected.contacts },
                ]},
                { title: 'Notes', fields: [
                  { label: 'Notes', value: selected.notes },
                ]},
              ].map(section => (
                <div key={section.title} className="mb-5">
                  <p className="text-xs font-semibold uppercase tracking-widest text-gray-500 mb-2">{section.title}</p>
                  <div style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }} className="rounded-lg p-4 grid grid-cols-2 gap-3">
                    {section.fields.map(f => (
                      <Field key={f.label} label={f.label} value={f.value?.toString()} />
                    ))}
                  </div>
                </div>
              ))}

              <p className="text-xs text-gray-600">Mis à jour le {new Date(selected.updated_at).toLocaleString('fr-FR')}</p>
            </div>
          )}

          {/* Edit mode */}
          {editing && (
            <div className="flex-1 overflow-y-auto p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-white">{form.id ? `Modifier — ${form.vm_name}` : 'Nouvelle fiche CMDB'}</h2>
                <div className="flex gap-2">
                  <button onClick={() => { setEditing(false); if (!form.id) setSelected(null) }} className="px-3 py-1.5 rounded-lg text-sm flex items-center gap-1 text-gray-400" style={{ border: '1px solid #2a2a4a' }}>
                    <X size={13} /> Annuler
                  </button>
                  <button onClick={save} className="btn-primary px-3 py-1.5 rounded-lg text-sm flex items-center gap-1">
                    <Save size={13} /> Enregistrer
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {([
                  ['vm_name', 'Nom VM', 'text'],
                  ['vmid', 'VMID', 'number'],
                  ['cluster_id', 'Cluster', 'text'],
                  ['ip', 'IP', 'text'],
                  ['fqdn', 'FQDN', 'text'],
                  ['os', 'OS', 'text'],
                  ['kernel', 'Kernel', 'text'],
                  ['owner', 'Propriétaire', 'text'],
                  ['contacts', 'Contacts', 'text'],
                  ['sla_target', 'SLA cible', 'text'],
                  ['tags', 'Tags (virgule)', 'text'],
                  ['dependencies', 'Dépendances', 'text'],
                ] as [keyof CmdbEntry, string, string][]).map(([k, label, type]) => (
                  <div key={k}>
                    <label className="text-xs text-gray-400 block mb-1">{label}</label>
                    <input
                      type={type}
                      value={(form[k] ?? '') as string | number}
                      onChange={e => setF(k, type === 'number' ? Number(e.target.value) : e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg text-sm text-white outline-none"
                      style={INPUT}
                    />
                  </div>
                ))}

                <div>
                  <label className="text-xs text-gray-400 block mb-1">Environnement</label>
                  <select value={form.env} onChange={e => setF('env', e.target.value)} className="w-full px-3 py-1.5 rounded-lg text-sm text-white outline-none" style={INPUT}>
                    {['production', 'staging', 'dev'].map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Criticité</label>
                  <select value={form.criticality} onChange={e => setF('criticality', e.target.value)} className="w-full px-3 py-1.5 rounded-lg text-sm text-white outline-none" style={INPUT}>
                    {['critical', 'high', 'medium', 'low'].map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Description</label>
                  <textarea rows={2} value={form.description} onChange={e => setF('description', e.target.value)} className="w-full px-3 py-1.5 rounded-lg text-sm text-white outline-none resize-none" style={INPUT} />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Notes</label>
                  <textarea rows={3} value={form.notes} onChange={e => setF('notes', e.target.value)} className="w-full px-3 py-1.5 rounded-lg text-sm text-white outline-none resize-none" style={INPUT} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
