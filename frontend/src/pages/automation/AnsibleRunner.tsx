import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect } from 'react'
import { Plus, Trash2, Play, RefreshCw, ChevronDown, ChevronRight, Loader2 } from '../../components/ui/icon'
import { useAppStore } from '../../store/appStore'
import { listPlaybooks, savePlaybook, deletePlaybook, runPlaybook, listJobs } from '../../api/automation/ansible'
import type { Playbook, AnsibleJob } from '../../api/automation/ansible'
import { useFetch } from '../../hooks/useFetch'
import type { Credential } from '../../api/access/credentials'
import { Swap } from '../../components/ui/Swap'

export default function AnsibleRunner() {
  const addToast = useAppStore(s => s.addToast)
  const [tab, setTab] = useState<'playbooks'|'jobs'>('playbooks')
  const [playbooks, setPlaybooks] = useState<Playbook[]>([])
  const [jobs, setJobs] = useState<AnsibleJob[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [newName, setNewName] = useState('')
  const [newContent, setNewContent] = useState('---\n- name: My playbook\n  hosts: "{{ hosts }}"\n  tasks:\n    []')
  const [saving, setSaving] = useState(false)
  const [runModal, setRunModal] = useState<Playbook | null>(null)
  const [runHosts, setRunHosts] = useState('')
  const [expandedJob, setExpandedJob] = useState<string | null>(null)
  const [chosenCred, setChosenCred] = useState('')
  // SSH accounts of the vault: the secret stays on the server
  const { data: credData, error: credError } = useFetch<Credential[]>(runModal ? '/credentials' : null)
  const sshCreds = (credData ?? []).filter(c => c.type === 'ssh_key' || c.type === 'ssh_password')
  const credId = sshCreds.some(c => c.id === chosenCred) ? chosenCred : sshCreds[0]?.id ?? ''

  const load = async () => {
    setLoading(true)
    try {
      const [p, j] = await Promise.all([listPlaybooks(), listJobs()])
      setPlaybooks(p.playbooks)
      setJobs(j.jobs)
      setError(null)
    } catch (e) {
      setPlaybooks([])
      setJobs([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleSave = async () => {
    if (!newName.trim()) return
    setSaving(true)
    try {
      const r = await savePlaybook({ name: newName, content: newContent })
      const nb: Playbook = { id: r.id, name: newName, content: newContent, created_at: new Date().toISOString() }
      setPlaybooks(p => [nb, ...p])
      addToast('Playbook sauvegardé', 'success')
      setShowNew(false)
      setNewName('')
    } catch (e) {
      addToast(`Playbook non sauvegardé : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deletePlaybook(id)
      setPlaybooks(p => p.filter(x => x.id !== id))
      addToast('Playbook supprimé', 'success')
    } catch (e) {
      addToast(`Playbook non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const handleRun = async () => {
    if (!runModal || !runHosts.trim() || !credId) return
    try {
      await runPlaybook({ playbook_id: runModal.id, hosts: runHosts, credential_id: credId })
      addToast('Playbook lancé', 'success')
      setRunModal(null)
      setRunHosts('')
      setTab('jobs')
      load()
    } catch (e) {
      addToast(`Playbook non lancé : ${errorMessage(e)}`, 'error')
    }
  }

  const inputCls = "field w-full"

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Ansible Runner</h1>
          <p className="text-sm text-gray-400 mt-1">Exécutez des playbooks Ansible sur vos VMs</p>
        </div>
        <button onClick={load}
          className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <LoadError message={error} />

      <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ backgroundColor: 'var(--side)' }}>
        {(['playbooks', 'jobs'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === t ? 'bg-harmony-500 text-on' : 'text-gray-400 hover:text-gray-200'}`}>
            {t === 'playbooks' ? `Playbooks (${playbooks.length})` : `Jobs (${jobs.length})`}
          </button>
        ))}
      </div>

      {tab === 'playbooks' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowNew(v => !v)}
              className="btn bp">
              <Plus size={14} />
              Nouveau playbook
            </button>
          </div>

          {showNew && (
            <div className="card space-y-4">
              <h2 className="text-sm font-semibold text-white">Nouveau playbook</h2>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Nom</label>
                <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Mon playbook" className={inputCls} />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Contenu YAML</label>
                <textarea value={newContent} onChange={e => setNewContent(e.target.value)} rows={12}
                  className={inputCls + ' font-mono text-xs resize-y'} />
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowNew(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[var(--line)] hover:text-gray-200 transition-colors">Annuler</button>
                <button onClick={handleSave} disabled={saving || !newName.trim()}
                  className="btn bp">
                  {saving ? 'Sauvegarde…' : 'Sauvegarder'}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {playbooks.map(pb => (
              <div key={pb.id} className="card space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-medium text-white">{pb.name}</span>
                    <span className="text-xs text-gray-500 ml-3">{new Date(pb.created_at).toLocaleDateString('fr-FR')}</span>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setRunModal(pb)}
                      className="btn bp">
                      <Play size={12} />
                      Exécuter
                    </button>
                    <button aria-label="Supprimer" onClick={() => handleDelete(pb.id)}
                      className="p-1.5 rounded text-gray-600 hover:text-red-400 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <pre className="text-xs text-gray-400 font-mono bg-[var(--side)] rounded-lg p-3 overflow-x-auto max-h-32 overflow-y-auto">{pb.content}</pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'jobs' && (
        <div className="space-y-3">
          {jobs.length === 0 ? (
            <p className="text-center text-gray-500 py-10">Aucun job</p>
          ) : jobs.map(j => {
            const pb = playbooks.find(p => p.id === j.playbook_id)
            return (
              <div key={j.id} className="card space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {j.status === 'running' && <Loader2 size={14} className="animate-spin text-harmony-400" />}
                    {j.status === 'success' && <span className="badge-running">OK</span>}
                    {(j.status === 'error' || j.status === 'failed') && <span className="badge-error">Erreur</span>}
                    <span className="text-sm text-white">{pb?.name ?? j.playbook_id}</span>
                    <span className="text-xs text-gray-500 font-mono">{j.hosts}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-500">{new Date(j.created_at).toLocaleString('fr-FR')}</span>
                    <button onClick={() => setExpandedJob(expandedJob === j.id ? null : j.id)}
                      className="p-1 text-gray-500 hover:text-gray-300 transition-colors">
                      <Swap>{expandedJob === j.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</Swap>
                    </button>
                  </div>
                </div>
                {expandedJob === j.id && (
                  <pre className="text-xs text-gray-400 font-mono bg-[var(--side)] rounded-lg p-3 overflow-x-auto max-h-48 overflow-y-auto">{j.output}</pre>
                )}
              </div>
            )
          })}
        </div>
      )}

      {runModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="card w-full max-w-sm space-y-4">
            <h2 className="text-base font-semibold text-white">Exécuter: {runModal.name}</h2>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Machines (noms ou IP, séparés par des virgules)</label>
              <input value={runHosts} onChange={e => setRunHosts(e.target.value)}
                placeholder="192.168.1.10, web-2.lan"
                className="field w-full" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Compte SSH (coffre)</label>
              <select value={credId} onChange={e => setChosenCred(e.target.value)}
                className="field w-full">
                {sshCreds.map(c => (
                  <option key={c.id} value={c.id}>{c.name} : {c.username || 'root'} ({c.type === 'ssh_key' ? 'clé' : 'mot de passe'})</option>
                ))}
              </select>
              <LoadError message={credError} />
              {credData && sshCreds.length === 0 && (
                <p className="text-xs text-yellow-300 mt-1">Aucun compte SSH dans le coffre : en ajouter un dans « Coffre-fort » d'abord.</p>
              )}
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setRunModal(null)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[var(--line)] hover:text-gray-200 transition-colors">Annuler</button>
              <button onClick={handleRun} disabled={!runHosts.trim() || !credId}
                className="btn bp">
                <Play size={14} />
                Lancer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
