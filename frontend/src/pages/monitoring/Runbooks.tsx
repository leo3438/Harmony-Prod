import { tint } from '../../theme/colors'
import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../../components/layout/Header'
import { listRunbooks, getRunbook, createRunbook, updateRunbook, deleteRunbook } from '../../api/nodes/sysadmin'
import type { Runbook } from '../../api/nodes/sysadmin'
import { useAppStore } from '../../store/appStore'
import { BookOpen, Plus, Trash2, Edit2, Tag, Search, Save } from '../../components/ui/icon'
import { ExportPdfButton } from '../../components/ui/ExportPdfButton'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT = { backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }

const CATEGORIES = ['general', 'maintenance', 'incident', 'recovery', 'security', 'network']
const CAT_COLOR: Record<string, string> = {
  general: 'var(--acc)', maintenance: 'var(--warn)', incident: 'var(--err)',
  recovery: 'var(--ok)', security: 'var(--err)', network: 'var(--acc)'
}

const EMPTY: Partial<Runbook> = { title: '', description: '', category: 'general', content: '', tags: '' }

export default function Runbooks() {
  const [books, setBooks] = useState<Runbook[]>([])
  const [selected, setSelected] = useState<Runbook | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Partial<Runbook>>(EMPTY)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const load = () => {
    setLoading(true)
    listRunbooks()
      .then(r => { setBooks(r); setError(null) })
      .catch(e => { setBooks([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const openNew = () => { setForm(EMPTY); setSelected(null); setEditing(true) }

  const openEdit = async (rb: Runbook) => {
    try {
      setForm(await getRunbook(rb.id))
      setEditing(true)
    } catch (e) {
      addToast(`Runbook illisible : ${errorMessage(e)}`, 'error')
    }
  }

  const save = async () => {
    try {
      if (form.id) {
        const rb = await updateRunbook(form.id, form)
        setBooks(prev => prev.map(b => b.id === rb.id ? rb : b))
        setSelected(rb)
      } else {
        const rb = await createRunbook(form)
        setBooks(prev => [rb, ...prev])
        setSelected(rb)
      }
      setEditing(false)
      addToast('Runbook sauvegardé', 'success')
    } catch (e) { addToast(`Runbook non sauvegardé : ${errorMessage(e)}`, 'error') }
  }

  const del = async (id: string) => {
    try {
      await deleteRunbook(id)
      setBooks(prev => prev.filter(b => b.id !== id))
      if (selected?.id === id) setSelected(null)
      addToast('Runbook supprimé', 'info')
    } catch (e) {
      addToast(`Runbook non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const filtered = books.filter(b =>
    b.title.toLowerCase().includes(search.toLowerCase()) ||
    b.category.includes(search.toLowerCase()) ||
    b.tags.includes(search.toLowerCase())
  )

  return (
    <div className="flex flex-col h-full">
      <Header title="Procédures" loading={loading} onRefresh={load} />
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden mx-4 md:mx-6 mt-4 mb-6 border rounded" style={{ borderColor: 'var(--line)' }}>
        <aside className="w-full md:w-72 flex-shrink-0 flex flex-col border-b md:border-b-0 md:border-r" style={{ backgroundColor: 'var(--side)', borderColor: 'var(--line)' }}>
          <div className="p-3 space-y-2 border-b" style={{ borderColor: 'var(--line)' }}>
            <button onClick={openNew} className="btn bp w-full justify-center">
              <Plus size={14} /> Nouveau runbook
            </button>
            <ExportPdfButton endpoint="/sysadmin-report/pdf" filename="rapport_runbooks.pdf" label="Exporter en PDF" className="w-full justify-center text-xs py-1.5" />
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher…"
                className="field w-full pl-8 pr-3" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto py-2 space-y-1 px-2">
            {filtered.map(rb => (
              <button key={rb.id} onClick={() => { setSelected(rb); setEditing(false) }}
                className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors ${selected?.id === rb.id ? 'bg-harmony-500/20' : 'hover:bg-[var(--hov)]'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                    style={{ color: CAT_COLOR[rb.category] ?? 'var(--acc)', backgroundColor: `${tint(CAT_COLOR[rb.category] ?? 'var(--acc)', '20')}` }}>
                    {rb.category}
                  </span>
                </div>
                <p className="text-sm text-gray-200 truncate">{rb.title}</p>
                {rb.description && <p className="text-xs text-gray-500 truncate mt-0.5">{rb.description}</p>}
              </button>
            ))}
            {filtered.length === 0 && !error && (
              <p className="text-center text-xs text-gray-600 py-8">Aucun runbook</p>
            )}
          </div>
        </aside>

        <main className="flex-1 overflow-auto">
          {error && <div className="p-6"><LoadError message={error} /></div>}
          {editing ? (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">{form.id ? 'Modifier' : 'Nouveau'} runbook</h2>
                <div className="flex gap-2">
                  <button onClick={() => setEditing(false)}
                    className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
                  <button onClick={save} className="btn bp">
                    <Save size={13} /> Enregistrer
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Titre</label>
                  <input value={form.title ?? ''} onChange={e => setForm(p => ({ ...p, title: e.target.value }))}
                    className="field w-full" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Catégorie</label>
                  <select value={form.category ?? 'general'} onChange={e => setForm(p => ({ ...p, category: e.target.value }))}
                    className="field w-full">
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Tags (séparés par virgule)</label>
                  <input value={form.tags ?? ''} onChange={e => setForm(p => ({ ...p, tags: e.target.value }))}
                    placeholder="maintenance,node,reboot"
                    className="field w-full" />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Description courte</label>
                  <input value={form.description ?? ''} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                    className="field w-full" />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Contenu (Markdown)</label>
                  <textarea rows={18} value={form.content ?? ''} onChange={e => setForm(p => ({ ...p, content: e.target.value }))}
                    className="field-area w-full font-mono resize-none" />
                </div>
              </div>
            </div>
          ) : selected ? (
            <div className="p-6">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs px-2 py-0.5 rounded font-medium"
                      style={{ color: CAT_COLOR[selected.category] ?? 'var(--acc)', backgroundColor: `${tint(CAT_COLOR[selected.category] ?? 'var(--acc)', '20')}` }}>
                      {selected.category}
                    </span>
                    {selected.tags && selected.tags.split(',').filter(Boolean).map(t => (
                      <span key={t} className="flex items-center gap-1 text-xs px-1.5 py-0.5 rounded text-gray-400" style={{ backgroundColor: 'var(--line)' }}>
                        <Tag size={9} /> {t.trim()}
                      </span>
                    ))}
                  </div>
                  <h2 className="text-xl font-bold text-white">{selected.title}</h2>
                  {selected.description && <p className="text-sm text-gray-400 mt-1">{selected.description}</p>}
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => openEdit(selected)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                    style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
                    <Edit2 size={12} /> Modifier
                  </button>
                  <button onClick={() => del(selected.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-900/20 transition-colors"
                    style={{ border: '1px solid color-mix(in srgb, var(--err) 20%, transparent)' }}>
                    <Trash2 size={12} /> Supprimer
                  </button>
                </div>
              </div>
              <div className="rounded-xl p-5" style={CARD}>
                <pre className="text-sm text-gray-300 whitespace-pre-wrap font-mono leading-relaxed">{selected.content}</pre>
              </div>
              <p className="text-xs text-gray-600 mt-3">
                Mis à jour le {new Date(selected.updated_at).toLocaleString('fr-FR')}
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <BookOpen size={48} className="mx-auto mb-4 text-gray-600" />
                <p className="text-gray-400">Sélectionnez un runbook ou créez-en un nouveau</p>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
