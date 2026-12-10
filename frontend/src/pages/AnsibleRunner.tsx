import { useState, useEffect } from 'react'
import { Plus, Trash2, Play, RefreshCw, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listPlaybooks, savePlaybook, deletePlaybook, runPlaybook, listJobs } from '../api/ansible'
import type { Playbook, AnsibleJob } from '../api/ansible'

const DEMO_PLAYBOOKS: Playbook[] = [
  { id: 'pb-1', name: 'Update packages', content: `---\n- name: Update all packages\n  hosts: "{{ hosts }}"\n  tasks:\n    - name: apt upgrade\n      apt:\n        upgrade: yes\n        update_cache: yes`, created_at: '2025-01-10T10:00:00Z' },
  { id: 'pb-2', name: 'Install Docker', content: `---\n- name: Install Docker\n  hosts: "{{ hosts }}"\n  tasks:\n    - name: Install docker.io\n      apt:\n        name: docker.io\n        state: present`, created_at: '2025-01-12T14:00:00Z' },
]

const DEMO_JOBS: AnsibleJob[] = [
  { id: 'job-1', playbook_id: 'pb-1', hosts: '192.168.1.10', status: 'success', output: 'PLAY [Update all packages] ***\nTASK [apt upgrade] *** ok\nPLAY RECAP: 192.168.1.10 ok=1 changed=5', created_at: '2025-01-15T10:00:00Z', updated_at: '2025-01-15T10:05:00Z' },
  { id: 'job-2', playbook_id: 'pb-2', hosts: 'webservers', status: 'error', output: 'PLAY [Install Docker] ***\nERROR: Connection refused to webservers', created_at: '2025-01-14T15:00:00Z', updated_at: '2025-01-14T15:01:00Z' },
  { id: 'job-3', playbook_id: 'pb-1', hosts: '192.168.1.20', status: 'running', output: 'PLAY [Update all packages] ***\nTASK [apt upgrade] ...', created_at: '2025-01-15T11:00:00Z', updated_at: '2025-01-15T11:01:00Z' },
]

export default function AnsibleRunner() {
  const addToast = useAppStore(s => s.addToast)
  const [tab, setTab] = useState<'playbooks'|'jobs'>('playbooks')
  const [playbooks, setPlaybooks] = useState<Playbook[]>(DEMO_PLAYBOOKS)
  const [jobs, setJobs] = useState<AnsibleJob[]>(DEMO_JOBS)
  const [loading, setLoading] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [newName, setNewName] = useState('')
  const [newContent, setNewContent] = useState('---\n- name: My playbook\n  hosts: "{{ hosts }}"\n  tasks:\n    []')
  const [saving, setSaving] = useState(false)
  const [runModal, setRunModal] = useState<Playbook | null>(null)
  const [runHosts, setRunHosts] = useState('')
  const [expandedJob, setExpandedJob] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    Promise.all([
      listPlaybooks().then(d => { if (d.playbooks.length) setPlaybooks(d.playbooks) }),
      listJobs().then(d => { if (d.jobs.length) setJobs(d.jobs) }),
    ]).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const handleSave = async () => {
    if (!newName.trim()) return
    setSaving(true)
    try {
      const r = await savePlaybook({ name: newName, content: newContent })
      const nb: Playbook = { id: r.id, name: newName, content: newContent, created_at: new Date().toISOString() }
      setPlaybooks(p => [nb, ...p])
      addToast('Playbook sauvegardé', 'success')
    } catch {
      const nb: Playbook = { id: `pb-${Date.now()}`, name: newName, content: newContent, created_at: new Date().toISOString() }
      setPlaybooks(p => [nb, ...p])
      addToast('Playbook sauvegardé (démo)', 'info')
    } finally {
      setSaving(false)
      setShowNew(false)
      setNewName('')
    }
  }

  const handleDelete = async (id: string) => {
    try { await deletePlaybook(id) } catch { /* demo */ }
    setPlaybooks(p => p.filter(x => x.id !== id))
    addToast('Playbook supprimé', 'success')
  }

  const handleRun = async () => {
    if (!runModal || !runHosts.trim()) return
    try {
      await runPlaybook({ playbook_id: runModal.id, hosts: runHosts })
      addToast('Playbook lancé', 'success')
    } catch {
      addToast('Playbook lancé (démo)', 'info')
    }
    const nj: AnsibleJob = { id: `job-${Date.now()}`, playbook_id: runModal.id, hosts: runHosts, status: 'running', output: 'Lancement…', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    setJobs(j => [nj, ...j])
    setRunModal(null)
    setRunHosts('')
    setTab('jobs')
  }

  const inputCls = "w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Ansible Runner</h1>
          <p className="text-sm text-gray-400 mt-1">Exécutez des playbooks Ansible sur vos VMs</p>
        </div>
        <button onClick={() => { setLoading(true); Promise.all([listPlaybooks().then(d => { if (d.playbooks.length) setPlaybooks(d.playbooks) }), listJobs().then(d => { if (d.jobs.length) setJobs(d.jobs) })]).catch(() => {}).finally(() => setLoading(false)) }}
          className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ backgroundColor: '#0d0d18' }}>
        {(['playbooks', 'jobs'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === t ? 'bg-harmony-500 text-white' : 'text-gray-400 hover:text-gray-200'}`}>
            {t === 'playbooks' ? `Playbooks (${playbooks.length})` : `Jobs (${jobs.length})`}
          </button>
        ))}
      </div>

      {tab === 'playbooks' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowNew(v => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors">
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
                <button onClick={() => setShowNew(false)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors">Annuler</button>
                <button onClick={handleSave} disabled={saving || !newName.trim()}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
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
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-white bg-emerald-600 hover:bg-emerald-700 transition-colors">
                      <Play size={12} />
                      Exécuter
                    </button>
                    <button onClick={() => handleDelete(pb.id)}
                      className="p-1.5 rounded text-gray-600 hover:text-red-400 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <pre className="text-xs text-gray-400 font-mono bg-[#0d0d18] rounded-lg p-3 overflow-x-auto max-h-32 overflow-y-auto">{pb.content}</pre>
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
                    {j.status === 'error' && <span className="badge-error">Erreur</span>}
                    <span className="text-sm text-white">{pb?.name ?? j.playbook_id}</span>
                    <span className="text-xs text-gray-500 font-mono">{j.hosts}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-500">{new Date(j.created_at).toLocaleString('fr-FR')}</span>
                    <button onClick={() => setExpandedJob(expandedJob === j.id ? null : j.id)}
                      className="p-1 text-gray-500 hover:text-gray-300 transition-colors">
                      {expandedJob === j.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  </div>
                </div>
                {expandedJob === j.id && (
                  <pre className="text-xs text-gray-400 font-mono bg-[#0d0d18] rounded-lg p-3 overflow-x-auto max-h-48 overflow-y-auto">{j.output}</pre>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Modal Run */}
      {runModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="card w-full max-w-sm space-y-4">
            <h2 className="text-base font-semibold text-white">Exécuter: {runModal.name}</h2>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Hôtes (IP ou groupe Ansible)</label>
              <input value={runHosts} onChange={e => setRunHosts(e.target.value)}
                placeholder="192.168.1.10 ou webservers"
                className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500" />
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setRunModal(null)} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors">Annuler</button>
              <button onClick={handleRun} disabled={!runHosts.trim()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50">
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
