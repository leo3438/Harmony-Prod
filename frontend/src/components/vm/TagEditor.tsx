import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect, KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Tag, X, Plus, Loader2, Check } from 'lucide-react'
import { getVmTags, setVmTags } from '../../api/tags'
import type { Vm } from '../../api/types'
import { useAppStore } from '../../store/appStore'
import clsx from 'clsx'

// Tag color palette (cycles)
const TAG_COLORS = [
  'bg-harmony-600/60 text-harmony-200',
  'bg-blue-700/60 text-blue-200',
  'bg-emerald-700/60 text-emerald-200',
  'bg-orange-700/60 text-orange-200',
  'bg-pink-700/60 text-pink-200',
  'bg-yellow-700/60 text-yellow-200',
  'bg-cyan-700/60 text-cyan-200',
]

function tagColor(tag: string) {
  let h = 0
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) % TAG_COLORS.length
  return TAG_COLORS[h]
}

// ── Chip inline (read-only) ────────────────────────────────────────────────

export function TagChip({ tag }: { tag: string }) {
  return (
    <span className={clsx('text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1', tagColor(tag))}>
      <Tag size={9} />
      {tag}
    </span>
  )
}

// ── Drawer full editor ─────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
  onSaved?: () => void
}

export function TagEditor({ vm, onClose, onSaved }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const [tags,    setTags]    = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [saving,  setSaving]  = useState(false)
  const [input,   setInput]   = useState('')
  const [dirty,   setDirty]   = useState(false)

  useEffect(() => {
    setLoading(true)
    getVmTags(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node)
      .then(t => { setTags(t); setError(null) })
      .catch(e => { setTags([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }, [vm])

  const addTag = (raw: string) => {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '')
    if (!tag || tags.includes(tag)) return
    setTags(prev => [...prev, tag])
    setDirty(true)
    setInput('')
  }

  const removeTag = (tag: string) => {
    setTags(prev => prev.filter(t => t !== tag))
    setDirty(true)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag(input)
    } else if (e.key === 'Backspace' && !input && tags.length > 0) {
      removeTag(tags[tags.length - 1])
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await setVmTags(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node, tags)
      addToast('Tags sauvegardés', 'success')
      setDirty(false)
      onSaved?.()
    } catch (e: unknown) {
      addToast(`Échec : ${errorMessage(e)}`, 'error')
    } finally { setSaving(false) }
  }

  const content = (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="w-80 flex flex-col h-full overflow-hidden"
           style={{ backgroundColor: '#0d0d18', borderLeft: '1px solid #2a2a4a' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4"
             style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div className="flex items-center gap-2">
            <Tag size={16} className="text-harmony-400" />
            <span className="font-semibold text-white text-sm">Tags</span>
            <span className="text-gray-500 text-xs">— {vm.name} #{vm.vmid}</span>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 size={22} className="animate-spin text-harmony-400" />
            </div>
          ) : error ? <LoadError message={error} /> : (
            <>
              {/* Tag chips */}
              <div
                className="min-h-16 flex flex-wrap gap-2 p-3 rounded-lg cursor-text"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                onClick={() => document.getElementById('tag-input')?.focus()}
              >
                {tags.map(tag => (
                  <span
                    key={tag}
                    className={clsx('flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full', tagColor(tag))}
                  >
                    {tag}
                    <button onClick={(e) => { e.stopPropagation(); removeTag(tag) }}
                            className="hover:text-white ml-0.5">
                      <X size={10} />
                    </button>
                  </span>
                ))}
                {tags.length === 0 && !input && (
                  <span className="text-gray-600 text-xs self-center">Aucun tag — tapez pour en ajouter</span>
                )}
              </div>

              {/* Input */}
              <div className="flex gap-2">
                <input
                  id="tag-input"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Nouveau tag…"
                  className="flex-1 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                />
                <button
                  onClick={() => addTag(input)}
                  disabled={!input.trim()}
                  className="px-3 py-2 rounded-lg text-harmony-400 hover:text-white transition-colors"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                >
                  <Plus size={14} />
                </button>
              </div>

              <p className="text-[11px] text-gray-600">
                Appuyez sur Entrée ou , pour ajouter · Backspace pour supprimer le dernier
              </p>

              {/* Suggestions rapides */}
              <div>
                <p className="text-xs text-gray-500 mb-1.5">Suggestions</p>
                <div className="flex flex-wrap gap-1.5">
                  {['prod', 'dev', 'staging', 'web', 'db', 'backup', 'monitoring', 'nginx', 'k8s'].map(t => (
                    !tags.includes(t) && (
                      <button
                        key={t}
                        onClick={() => addTag(t)}
                        className={clsx('text-[11px] px-2 py-0.5 rounded-full transition-colors hover:text-white', tagColor(t))}
                      >
                        + {t}
                      </button>
                    )
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 flex gap-2" style={{ borderTop: '1px solid #2a2a4a' }}>
          <button
            onClick={handleSave}
            disabled={saving || !dirty}
            className="btn-primary flex-1 flex items-center justify-center gap-2 py-2 text-sm"
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            Sauvegarder
          </button>
          <button onClick={onClose}
                  className="px-4 py-2 text-sm text-gray-400 hover:text-gray-200 rounded-lg transition-colors"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
