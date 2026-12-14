import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Terminal, Plus, Trash2, Loader2, X as XIcon } from 'lucide-react'
import {
  listScripts, createScript, deleteScript,
} from '../api/postinstall'
import type { PostInstallScript } from '../api/postinstall'
import clsx from 'clsx'
import { JobHistory } from '../components/postinstall/JobHistory'

export default function PostInstallScripts() {
  const addToast = useAppStore(s => s.addToast)
  const [scripts, setScripts] = useState<PostInstallScript[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [newScript, setNewScript] = useState({ name: '', content: '#!/bin/bash\n', type: 'shell' })
  const [saving, setSaving] = useState(false)

  const loadScripts = async () => {
    setLoading(true)
    try {
      setScripts(await listScripts())
      setError(null)
    } catch (e) {
      setScripts([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadScripts()
  }, [])

  const handleCreate = async () => {
    if (!newScript.name.trim() || !newScript.content.trim()) {
      addToast('Nom et contenu requis', 'error')
      return
    }
    setSaving(true)
    try {
      await createScript(newScript)
      addToast('Script créé', 'success')
      setShowModal(false)
      setNewScript({ name: '', content: '#!/bin/bash\n', type: 'shell' })
      loadScripts()
    } catch (e) {
      addToast(`Script non créé : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteScript(id)
      setScripts(prev => prev.filter(s => s.id !== id))
      addToast('Script supprimé', 'success')
    } catch (e) {
      addToast(`Script non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Scripts post-install" onRefresh={() => { loadScripts() }} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />

        {/* Header action */}
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-400">
            Scripts shell ou Python exécutables via SSH ou convertis en cloud-init user-data.
          </p>
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-harmony-400 hover:bg-harmony-900/20 transition-colors"
            style={{ border: '1px solid rgba(99,102,241,0.4)' }}
          >
            <Plus size={14} /> Nouveau script
          </button>
        </div>

        {/* Scripts list */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            Scripts ({scripts.length})
          </h2>
          {error ? null : scripts.length === 0 ? (
            <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Terminal size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400">Aucun script. Créez-en un pour commencer.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {scripts.map(s => (
                <div key={s.id} className="flex items-center gap-4 rounded-xl px-4 py-3"
                  style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <Terminal size={15} className="text-harmony-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-200">{s.name}</span>
                      <span className={clsx(
                        'text-[10px] px-1.5 py-0.5 rounded font-mono',
                        s.type === 'python' ? 'text-yellow-300 bg-yellow-900/20' : 'text-blue-300 bg-blue-900/20'
                      )}>
                        {s.type}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Créé le {new Date(s.created_at).toLocaleDateString('fr-FR')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleDelete(s.id)}
                      className="text-red-500 hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="text-xs text-gray-500">
          Pour exécuter un script : onglet « Post-install » de la VM.
        </p>

        <JobHistory />
      </div>

      {/* ── Modal création ── */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
          onClick={() => setShowModal(false)}>
          <div className="w-full max-w-2xl rounded-xl"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <div className="flex items-center gap-2">
                <Terminal size={16} className="text-harmony-400" />
                <span className="font-semibold text-white text-sm">Nouveau script</span>
              </div>
              <button onClick={() => setShowModal(false)} className="text-gray-500 hover:text-gray-200">
                <XIcon size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Nom</label>
                  <input
                    value={newScript.name}
                    onChange={e => setNewScript(p => ({ ...p, name: e.target.value }))}
                    placeholder="Mon script"
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Type</label>
                  <select
                    value={newScript.type}
                    onChange={e => setNewScript(p => ({ ...p, type: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                  >
                    <option value="shell">Shell</option>
                    <option value="python">Python</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Contenu</label>
                <textarea
                  value={newScript.content}
                  onChange={e => setNewScript(p => ({ ...p, content: e.target.value }))}
                  rows={12}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 font-mono outline-none resize-none"
                  style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                />
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                  style={{ border: '1px solid #2a2a4a' }}
                >
                  Annuler
                </button>
                <button
                  onClick={handleCreate}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-harmony-600 hover:bg-harmony-500 text-white transition-colors disabled:opacity-50"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  Créer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
