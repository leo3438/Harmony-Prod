import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Terminal, Plus, Trash2, Play, Loader2, X as XIcon } from 'lucide-react'
import {
  listScripts, createScript, deleteScript,
  listJobs,
} from '../api/postinstall'
import type { PostInstallScript, PostInstallJob } from '../api/postinstall'
import clsx from 'clsx'

const DEMO_SCRIPTS: PostInstallScript[] = [
  { id: 'demo-1', name: 'Update système',  content: '#!/bin/bash\napt-get update -y && apt-get upgrade -y', type: 'shell', created_at: '2026-05-01T10:00:00' },
  { id: 'demo-2', name: 'Install Docker',  content: '#!/bin/bash\ncurl -fsSL https://get.docker.com | sh', type: 'shell', created_at: '2026-05-02T10:00:00' },
  { id: 'demo-3', name: 'Config SSH',      content: '#!/bin/bash\nsed -i "s/#PermitRootLogin.*/PermitRootLogin yes/" /etc/ssh/sshd_config\nsystemctl restart sshd', type: 'shell', created_at: '2026-05-03T10:00:00' },
]

const DEMO_JOBS: PostInstallJob[] = [
  { id: 'job-1', cluster_id: 'demo', vmid: 100, status: 'success', output: 'OK — paquets mis à jour', error: '', method: 'ssh', script_name: 'Update système', started_at: '2026-05-28T08:00:00', finished_at: '2026-05-28T08:01:30' },
  { id: 'job-2', cluster_id: 'demo', vmid: 101, status: 'error',   output: '', error: 'Connection refused', method: 'ssh', script_name: 'Install Docker', started_at: '2026-05-28T09:00:00', finished_at: '2026-05-28T09:00:05' },
]

const STATUS_COLOR: Record<string, string> = {
  success: 'text-emerald-400',
  error:   'text-red-400',
  running: 'text-yellow-400',
  pending: 'text-gray-400',
}

export default function PostInstallScripts() {
  const addToast = useAppStore(s => s.addToast)
  const [scripts, setScripts] = useState<PostInstallScript[]>([])
  const [jobs, setJobs] = useState<PostInstallJob[]>([])
  const [loading, setLoading] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [newScript, setNewScript] = useState({ name: '', content: '#!/bin/bash\n', type: 'shell' })
  const [saving, setSaving] = useState(false)

  const loadScripts = async () => {
    setLoading(true)
    try {
      const data = await listScripts()
      setScripts(data.length ? data : DEMO_SCRIPTS)
    } catch {
      setScripts(DEMO_SCRIPTS)
    } finally {
      setLoading(false)
    }
  }

  const loadJobs = async () => {
    try {
      // Charge les jobs globaux (sans cluster/vmid spécifique)
      const data = await listJobs('', '', 0)
      setJobs(data.length ? data : DEMO_JOBS)
    } catch {
      setJobs(DEMO_JOBS)
    }
  }

  useEffect(() => {
    loadScripts()
    loadJobs()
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
    } catch {
      addToast('Script créé (demo)', 'info')
      setScripts(prev => [...prev, {
        id: `demo-${Date.now()}`,
        ...newScript,
        created_at: new Date().toISOString(),
      }])
      setShowModal(false)
      setNewScript({ name: '', content: '#!/bin/bash\n', type: 'shell' })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteScript(id)
    } catch { /* ignore */ }
    setScripts(prev => prev.filter(s => s.id !== id))
    addToast('Script supprimé', 'success')
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Scripts post-install" onRefresh={() => { loadScripts(); loadJobs() }} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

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
          {scripts.length === 0 ? (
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
                      className="flex items-center gap-1 text-xs px-2 py-1 rounded text-harmony-400 hover:bg-harmony-900/20 transition-colors"
                      style={{ border: '1px solid rgba(99,102,241,0.3)' }}
                      title="Exécuter sur une VM depuis VmDetail > Post-install"
                    >
                      <Play size={11} /> Exécuter
                    </button>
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

        {/* Historique jobs */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
            Historique d'exécution
          </h2>
          {jobs.length === 0 ? (
            <p className="text-sm text-gray-600 text-center py-6">Aucune exécution récente</p>
          ) : (
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                    {['Script', 'VM', 'Méthode', 'Statut', 'Démarré', 'Sortie'].map(h => (
                      <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {jobs.map(j => (
                    <tr key={j.id} className="hover:bg-white/5 transition-colors"
                      style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                      <td className="px-4 py-2.5 text-gray-200 text-xs font-medium">{j.script_name}</td>
                      <td className="px-4 py-2.5 text-gray-400 text-xs font-mono">#{j.vmid}</td>
                      <td className="px-4 py-2.5 text-gray-400 text-xs">{j.method}</td>
                      <td className={clsx('px-4 py-2.5 text-xs font-medium', STATUS_COLOR[j.status] ?? 'text-gray-400')}>
                        {j.status}
                      </td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">
                        {j.started_at ? new Date(j.started_at).toLocaleString('fr-FR') : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-gray-400 text-xs font-mono truncate max-w-xs">
                        {j.output || j.error || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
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
