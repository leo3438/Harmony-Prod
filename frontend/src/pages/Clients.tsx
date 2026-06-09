import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Plus, Trash2, Edit2, Mail, Phone, Building2, Server, X, Check, KeyRound, Eye, EyeOff, FileText, Play, Download, Clock, ToggleLeft, ToggleRight } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import {
  getClients, createClient, updateClient, deleteClient,
  assignResource, unassignResource,
  type Client, type ClientResource,
} from '../api/clients'
import { getClusterVms } from '../api/clusters'
import { getClientCredentials, setClientCredentials, deleteClientCredentials } from '../api/portal'
import {
  listReports, createReport, updateReport, deleteReport, runReport,
  getReportHistory, downloadReportUrl,
  type ReportConfig, type ReportHistory,
} from '../api/clientReports'
import type { Vm } from '../api/types'

const DEMO_VMS: Vm[] = [
  { vmid: 100, name: 'nginx-prod',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.12, maxcpu: 4,  mem: 512e6, maxmem: 2e9,  disk: 10e9, maxdisk: 50e9,  uptime: 86400*3  },
  { vmid: 101, name: 'postgres-db',   type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.45, maxcpu: 8,  mem: 4e9,   maxmem: 16e9, disk: 80e9, maxdisk: 200e9, uptime: 86400*14 },
  { vmid: 102, name: 'k8s-master',    type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod', cpu: 0.22, maxcpu: 4,  mem: 2e9,   maxmem: 8e9,  disk: 30e9, maxdisk: 100e9, uptime: 86400*7  },
  { vmid: 103, name: 'k8s-worker-01', type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod', cpu: 0.67, maxcpu: 16, mem: 12e9,  maxmem: 32e9, disk: 50e9, maxdisk: 200e9, uptime: 86400*7  },
  { vmid: 200, name: 'nginx-ct',      type: 'lxc',  status: 'running', node: 'pve01', cluster_id: 'pve-prod', cpu: 0.05, maxcpu: 2,  mem: 256e6, maxmem: 512e6,disk: 5e9,  maxdisk: 20e9,  uptime: 86400*2  },
  { vmid: 201, name: 'backup-agent',  type: 'lxc',  status: 'stopped', node: 'pve03', cluster_id: 'pve-prod', cpu: 0,    maxcpu: 1,  mem: 0,     maxmem: 512e6,disk: 2e9,  maxdisk: 10e9,  uptime: 0        },
  { vmid: 300, name: 'dev-ubuntu',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-dev',  cpu: 0.08, maxcpu: 2,  mem: 1e9,   maxmem: 4e9,  disk: 20e9, maxdisk: 80e9,  uptime: 3600     },
  { vmid: 301, name: 'test-ct',       type: 'lxc',  status: 'stopped', node: 'pve01', cluster_id: 'pve-dev',  cpu: 0,    maxcpu: 2,  mem: 0,     maxmem: 1e9,  disk: 5e9,  maxdisk: 30e9,  uptime: 0        },
]

const PRESET_COLORS = [
  '#6366f1', '#3b82f6', '#10b981', '#f59e0b',
  '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6',
]

interface VmOption {
  cluster_id: string
  cluster_name: string
  node: string
  vmid: number
  name: string
  vmtype: string
  status: string
}

export default function Clients() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const navigate = useNavigate()

  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedClient, setSelectedClient] = useState<Client | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editingClient, setEditingClient] = useState<Partial<Client> | null>(null)
  const [showAssign, setShowAssign] = useState(false)
  const [allVms, setAllVms] = useState<VmOption[]>([])
  const [assignSearch, setAssignSearch] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [showCredentials, setShowCredentials] = useState(false)
  const [credUsername, setCredUsername] = useState('')
  const [credPassword, setCredPassword] = useState('')
  const [showCredPw, setShowCredPw] = useState(false)
  const [existingCred, setExistingCred] = useState<string | null>(null)
  // Rapports
  const [reports, setReports] = useState<ReportConfig[]>([])
  const [reportHistory, setReportHistory] = useState<ReportHistory[]>([])
  const [showReportForm, setShowReportForm] = useState(false)
  const [editingReport, setEditingReport] = useState<Partial<ReportConfig> | null>(null)
  const [runningReport, setRunningReport] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      setClients(await getClients())
    } catch {
      addToast('Erreur chargement clients', 'error')
    } finally {
      setLoading(false)
    }
  }

  const loadVms = async () => {
    const vms: VmOption[] = []
    for (const cluster of clusters) {
      try {
        const list = await getClusterVms(cluster.id)
        for (const vm of list) {
          vms.push({
            cluster_id: cluster.id,
            cluster_name: cluster.name,
            node: vm.node,
            vmid: vm.vmid,
            name: vm.name || `VM ${vm.vmid}`,
            vmtype: vm.type || 'qemu',
            status: vm.status,
          })
        }
      } catch { /* cluster indisponible */ }
    }
    // Fallback démo si aucune VM réelle trouvée
    if (vms.length === 0) {
      for (const vm of DEMO_VMS) {
        const cluster = clusters.find(c => c.id === vm.cluster_id)
        vms.push({
          cluster_id: vm.cluster_id,
          cluster_name: cluster?.name ?? vm.cluster_id,
          node: vm.node,
          vmid: vm.vmid,
          name: vm.name,
          vmtype: vm.type,
          status: vm.status,
        })
      }
    }
    setAllVms(vms)
  }

  useEffect(() => { load() }, [])

  const openDetail = async (client: Client) => {
    try {
      const full = await import('../api/clients').then(m => m.getClient(client.id))
      setSelectedClient(full)
    } catch {
      setSelectedClient(client)
    }
    // Charger les credentials existants
    try {
      const cred = await getClientCredentials(client.id)
      setExistingCred(cred.username)
      setCredUsername(cred.username ?? '')
    } catch {
      setExistingCred(null)
      setCredUsername('')
    }
    setCredPassword('')
    setShowCredentials(false)
    // Charger les rapports
    try {
      const [cfgs, hist] = await Promise.all([
        listReports(client.id),
        getReportHistory(client.id),
      ])
      setReports(cfgs)
      setReportHistory(hist)
    } catch {
      setReports([])
      setReportHistory([])
    }
  }

  const handleSaveCredentials = async () => {
    if (!selectedClient) return
    if (!credUsername.trim() || !credPassword.trim()) {
      addToast('Identifiant et mot de passe requis', 'error')
      return
    }
    try {
      await setClientCredentials(selectedClient.id, credUsername.trim(), credPassword)
      setExistingCred(credUsername.trim())
      setCredPassword('')
      setShowCredentials(false)
      addToast('Accès portail configuré', 'success')
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    }
  }

  const handleSaveReport = async () => {
    if (!selectedClient || !editingReport?.name?.trim()) {
      addToast('Le nom est requis', 'error')
      return
    }
    try {
      if (editingReport.id) {
        const updated = await updateReport(selectedClient.id, editingReport.id, editingReport)
        setReports(r => r.map(x => x.id === updated.id ? updated : x))
      } else {
        const created = await createReport(selectedClient.id, editingReport)
        setReports(r => [...r, created])
      }
      setShowReportForm(false)
      setEditingReport(null)
      addToast('Rapport sauvegardé', 'success')
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    }
  }

  const handleDeleteReport = async (reportId: string) => {
    if (!selectedClient) return
    try {
      await deleteReport(selectedClient.id, reportId)
      setReports(r => r.filter(x => x.id !== reportId))
      addToast('Rapport supprimé', 'success')
    } catch {
      addToast('Erreur suppression', 'error')
    }
  }

  const handleRunReport = async (reportId: string) => {
    if (!selectedClient) return
    setRunningReport(reportId)
    try {
      const result = await runReport(selectedClient.id, reportId)
      addToast('Rapport généré', 'success')
      // Ouvrir le téléchargement
      window.open(downloadReportUrl(result.report_id), '_blank')
      // Rafraîchir l'historique
      const hist = await getReportHistory(selectedClient.id)
      setReportHistory(hist)
      setReports(r => r.map(x => x.id === reportId ? { ...x, last_run: new Date().toISOString() } : x))
    } catch {
      addToast('Erreur génération rapport', 'error')
    } finally {
      setRunningReport(null)
    }
  }

  const handleDeleteCredentials = async () => {
    if (!selectedClient) return
    try {
      await deleteClientCredentials(selectedClient.id)
      setExistingCred(null)
      setCredUsername('')
      setCredPassword('')
      addToast('Accès portail supprimé', 'success')
    } catch {
      addToast('Erreur suppression', 'error')
    }
  }

  const handleSave = async () => {
    if (!editingClient?.name?.trim()) {
      addToast('Le nom est requis', 'error')
      return
    }
    try {
      if (editingClient.id) {
        await updateClient(editingClient.id, editingClient)
        addToast('Client mis à jour', 'success')
      } else {
        await createClient(editingClient)
        addToast('Client créé', 'success')
      }
      setShowForm(false)
      setEditingClient(null)
      await load()
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteClient(id)
      addToast('Client supprimé', 'success')
      setDeleteConfirm(null)
      if (selectedClient?.id === id) setSelectedClient(null)
      await load()
    } catch {
      addToast('Erreur suppression', 'error')
    }
  }

  const handleAssign = async (vm: VmOption) => {
    if (!selectedClient) return
    // Vérifier si déjà assignée
    const already = selectedClient.resources?.some(
      r => r.cluster_id === vm.cluster_id && r.vmid === vm.vmid
    )
    if (already) {
      addToast('VM déjà assignée à ce client', 'error')
      return
    }
    try {
      await assignResource(selectedClient.id, {
        cluster_id: vm.cluster_id,
        node: vm.node,
        vmid: vm.vmid,
        vmtype: vm.vmtype,
        vm_name: vm.name,
      })
      addToast('VM assignée', 'success')
      const updated = await import('../api/clients').then(m => m.getClient(selectedClient.id))
      setSelectedClient(updated)
      await load()
    } catch {
      addToast('Erreur assignation', 'error')
    }
  }

  const handleUnassign = async (resource: ClientResource) => {
    if (!selectedClient) return
    try {
      await unassignResource(selectedClient.id, resource.id)
      addToast('VM désassignée', 'success')
      const updated = await import('../api/clients').then(m => m.getClient(selectedClient.id))
      setSelectedClient(updated)
      await load()
    } catch {
      addToast('Erreur désassignation', 'error')
    }
  }

  const openAssign = async () => {
    setShowAssign(true)
    await loadVms()
  }

  const filteredVms = allVms.filter(vm =>
    !assignSearch ||
    vm.name.toLowerCase().includes(assignSearch.toLowerCase()) ||
    String(vm.vmid).includes(assignSearch) ||
    vm.cluster_name.toLowerCase().includes(assignSearch.toLowerCase())
  )

  return (
    <div className="flex flex-col h-full">
      <Header title="Clients" subtitle="Gestion multi-tenant des ressources" />

      <div className="flex flex-1 gap-4 p-4 overflow-hidden">
        {/* Liste clients */}
        <div className="w-80 flex flex-col gap-3 flex-shrink-0">
          <button
            onClick={() => { setEditingClient({ color: '#6366f1' }); setShowForm(true) }}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <Plus size={16} /> Nouveau client
          </button>

          {loading ? (
            <div className="text-center text-gray-400 py-8">Chargement…</div>
          ) : clients.length === 0 ? (
            <div className="text-center text-gray-400 py-8">
              <Users size={32} className="mx-auto mb-2 opacity-40" />
              <p>Aucun client</p>
            </div>
          ) : (
            clients.map(client => (
              <div
                key={client.id}
                onClick={() => openDetail(client)}
                className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                  selectedClient?.id === client.id
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-gray-700 bg-gray-800 hover:border-gray-500'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: client.color }}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-white text-sm truncate">{client.name}</p>
                    {client.company && (
                      <p className="text-xs text-gray-400 truncate">{client.company}</p>
                    )}
                  </div>
                  <span className="text-xs text-gray-500 flex-shrink-0">
                    {client.vm_count ?? 0} VM{(client.vm_count ?? 0) !== 1 ? 's' : ''}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Panneau détail */}
        {selectedClient ? (
          <div className="flex-1 overflow-y-auto space-y-4">
            {/* En-tête client */}
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-lg"
                    style={{ backgroundColor: selectedClient.color }}
                  >
                    {selectedClient.name[0].toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-white">{selectedClient.name}</h2>
                    {selectedClient.company && (
                      <p className="text-sm text-gray-400">{selectedClient.company}</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => { setEditingClient(selectedClient); setShowForm(true) }}
                    className="p-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
                  >
                    <Edit2 size={16} />
                  </button>
                  {deleteConfirm === selectedClient.id ? (
                    <div className="flex gap-1">
                      <button
                        onClick={() => handleDelete(selectedClient.id)}
                        className="p-2 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors"
                      >
                        <Check size={16} />
                      </button>
                      <button
                        onClick={() => setDeleteConfirm(null)}
                        className="p-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setDeleteConfirm(selectedClient.id)}
                      className="p-2 rounded-lg bg-gray-700 hover:bg-red-900 text-gray-300 hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {selectedClient.email && (
                  <div className="flex items-center gap-2 text-gray-400">
                    <Mail size={14} />
                    <span className="truncate">{selectedClient.email}</span>
                  </div>
                )}
                {selectedClient.phone && (
                  <div className="flex items-center gap-2 text-gray-400">
                    <Phone size={14} />
                    <span>{selectedClient.phone}</span>
                  </div>
                )}
                {selectedClient.address && (
                  <div className="flex items-center gap-2 text-gray-400 col-span-2">
                    <Building2 size={14} className="flex-shrink-0" />
                    <span>{selectedClient.address}</span>
                  </div>
                )}
              </div>

              {selectedClient.notes && (
                <p className="mt-3 text-sm text-gray-400 border-t border-gray-700 pt-3">
                  {selectedClient.notes}
                </p>
              )}
            </div>

            {/* VMs assignées */}
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-medium text-white flex items-center gap-2">
                  <Server size={16} />
                  VMs assignées ({selectedClient.resources?.length ?? 0})
                </h3>
                <button
                  onClick={openAssign}
                  className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-xs font-medium transition-colors"
                >
                  <Plus size={12} /> Assigner
                </button>
              </div>

              {!selectedClient.resources?.length ? (
                <p className="text-sm text-gray-500 text-center py-4">Aucune VM assignée</p>
              ) : (
                <div className="space-y-2">
                  {selectedClient.resources.map(r => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between p-2 bg-gray-750 rounded border border-gray-700 text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: selectedClient.color }}
                        />
                        <div>
                          <span className="text-white font-medium">
                            {r.vm_name || `VM ${r.vmid}`}
                          </span>
                          <span className="text-gray-500 ml-2">#{r.vmid}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-gray-500 text-xs">{r.node}</span>
                        <button
                          onClick={() => handleUnassign(r)}
                          className="p-1 rounded hover:bg-red-900/50 text-gray-500 hover:text-red-400 transition-colors"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Accès portail client */}
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-medium text-white flex items-center gap-2">
                  <KeyRound size={16} />
                  Accès portail client
                </h3>
                {existingCred && !showCredentials && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowCredentials(true)}
                      className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded transition-colors"
                    >
                      Modifier
                    </button>
                    <button
                      onClick={handleDeleteCredentials}
                      className="text-xs px-2 py-1 bg-red-900/30 hover:bg-red-900/60 text-red-400 rounded transition-colors"
                    >
                      Supprimer
                    </button>
                  </div>
                )}
              </div>

              {existingCred && !showCredentials ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-2 h-2 rounded-full bg-green-400" />
                  <span className="text-gray-300">Accès actif —</span>
                  <span className="text-white font-mono">{existingCred}</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {!existingCred && (
                    <p className="text-sm text-gray-500 mb-2">Aucun accès configuré. Le client ne peut pas se connecter.</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-gray-400 mb-1 block">Identifiant</label>
                      <input
                        className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                        value={credUsername}
                        onChange={e => setCredUsername(e.target.value)}
                        placeholder="login-client"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1 block">Mot de passe</label>
                      <div className="relative">
                        <input
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-white text-sm focus:outline-none focus:border-indigo-500 pr-8"
                          type={showCredPw ? 'text' : 'password'}
                          value={credPassword}
                          onChange={e => setCredPassword(e.target.value)}
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCredPw(p => !p)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                        >
                          {showCredPw ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end mt-1">
                    {showCredentials && (
                      <button
                        onClick={() => { setShowCredentials(false); setCredPassword('') }}
                        className="text-xs px-3 py-1.5 text-gray-400 hover:text-white transition-colors"
                      >
                        Annuler
                      </button>
                    )}
                    <button
                      onClick={handleSaveCredentials}
                      className="text-xs px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded transition-colors"
                    >
                      {existingCred ? 'Mettre à jour' : 'Créer l\'accès'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Rapports planifiés */}
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-medium text-white flex items-center gap-2">
                  <FileText size={16} />
                  Rapports planifiés ({reports.length})
                </h3>
                <button
                  onClick={() => { setEditingReport({ frequency: 'monthly', include_vms: true, include_costs: true, enabled: true }); setShowReportForm(true) }}
                  className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-xs font-medium transition-colors"
                >
                  <Plus size={12} /> Nouveau
                </button>
              </div>

              {reports.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-3">Aucun rapport configuré</p>
              ) : (
                <div className="space-y-2">
                  {reports.map(r => (
                    <div key={r.id} className="flex items-center justify-between p-2 bg-gray-750 rounded border border-gray-700 text-sm">
                      <div className="flex-1 min-w-0">
                        <span className="text-white font-medium truncate block">{r.name}</span>
                        <span className="text-gray-500 text-xs capitalize">{r.frequency}
                          {r.last_run && ` · dernier : ${new Date(r.last_run).toLocaleDateString('fr-FR')}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                        <button
                          onClick={() => handleRunReport(r.id)}
                          disabled={runningReport === r.id}
                          className="p-1.5 rounded bg-gray-700 hover:bg-green-900/50 text-gray-400 hover:text-green-400 transition-colors disabled:opacity-50"
                          title="Générer maintenant"
                        >
                          {runningReport === r.id ? <Clock size={13} className="animate-spin" /> : <Play size={13} />}
                        </button>
                        <button
                          onClick={() => { setEditingReport(r); setShowReportForm(true) }}
                          className="p-1.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-400 hover:text-white transition-colors"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          onClick={() => handleDeleteReport(r.id)}
                          className="p-1.5 rounded bg-gray-700 hover:bg-red-900/50 text-gray-400 hover:text-red-400 transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Historique des rapports */}
              {reportHistory.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-700">
                  <p className="text-xs text-gray-400 mb-2 font-medium">Historique</p>
                  <div className="space-y-1">
                    {reportHistory.slice(0, 5).map(h => (
                      <div key={h.id} className="flex items-center justify-between text-xs text-gray-500">
                        <span>{new Date(h.generated_at).toLocaleString('fr-FR')}</span>
                        <div className="flex items-center gap-2">
                          {h.sent_email && <span className="text-green-500">✉ envoyé</span>}
                          <a
                            href={downloadReportUrl(h.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-1 text-indigo-400 hover:text-indigo-300 transition-colors"
                          >
                            <Download size={11} /> Télécharger
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-500">
            <div className="text-center">
              <Users size={48} className="mx-auto mb-3 opacity-20" />
              <p>Sélectionne un client pour voir le détail</p>
            </div>
          </div>
        )}
      </div>

      {/* Modal création / édition */}
      {showForm && editingClient !== null && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b border-gray-700">
              <h2 className="font-semibold text-white">
                {editingClient.id ? 'Modifier le client' : 'Nouveau client'}
              </h2>
              <button onClick={() => { setShowForm(false); setEditingClient(null) }}>
                <X size={20} className="text-gray-400 hover:text-white" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Nom *</label>
                <input
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                  value={editingClient.name ?? ''}
                  onChange={e => setEditingClient(p => ({ ...p!, name: e.target.value }))}
                  placeholder="Nom du client"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Entreprise</label>
                <input
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                  value={editingClient.company ?? ''}
                  onChange={e => setEditingClient(p => ({ ...p!, company: e.target.value }))}
                  placeholder="Nom de l'entreprise"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Email</label>
                  <input
                    className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                    value={editingClient.email ?? ''}
                    onChange={e => setEditingClient(p => ({ ...p!, email: e.target.value }))}
                    placeholder="contact@exemple.fr"
                    type="email"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Téléphone</label>
                  <input
                    className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                    value={editingClient.phone ?? ''}
                    onChange={e => setEditingClient(p => ({ ...p!, phone: e.target.value }))}
                    placeholder="+33 6 00 00 00 00"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Adresse</label>
                <input
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                  value={editingClient.address ?? ''}
                  onChange={e => setEditingClient(p => ({ ...p!, address: e.target.value }))}
                  placeholder="Adresse"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Notes</label>
                <textarea
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500 resize-none"
                  value={editingClient.notes ?? ''}
                  onChange={e => setEditingClient(p => ({ ...p!, notes: e.target.value }))}
                  placeholder="Notes internes…"
                  rows={2}
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-2 block">Couleur</label>
                <div className="flex gap-2">
                  {PRESET_COLORS.map(color => (
                    <button
                      key={color}
                      onClick={() => setEditingClient(p => ({ ...p!, color }))}
                      className={`w-7 h-7 rounded-full transition-transform ${
                        editingClient.color === color ? 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-gray-800' : ''
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-700">
              <button
                onClick={() => { setShowForm(false); setEditingClient(null) }}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal rapport */}
      {showReportForm && editingReport !== null && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b border-gray-700">
              <h2 className="font-semibold text-white">
                {editingReport.id ? 'Modifier le rapport' : 'Nouveau rapport'}
              </h2>
              <button onClick={() => { setShowReportForm(false); setEditingReport(null) }}>
                <X size={20} className="text-gray-400 hover:text-white" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Nom *</label>
                <input
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                  value={editingReport.name ?? ''}
                  onChange={e => setEditingReport(p => ({ ...p!, name: e.target.value }))}
                  placeholder="Rapport mensuel"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Fréquence</label>
                <select
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                  value={editingReport.frequency ?? 'monthly'}
                  onChange={e => setEditingReport(p => ({ ...p!, frequency: e.target.value as ReportConfig['frequency'] }))}
                >
                  <option value="daily">Quotidien</option>
                  <option value="weekly">Hebdomadaire</option>
                  <option value="monthly">Mensuel</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-xs text-gray-400 block">Contenu</label>
                {(['include_vms', 'include_costs'] as const).map(key => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingReport[key] ?? true)}
                      onChange={e => setEditingReport(p => ({ ...p!, [key]: e.target.checked }))}
                      className="rounded"
                    />
                    <span className="text-sm text-gray-300">
                      {key === 'include_vms' ? 'Liste des VMs' : 'Estimation des coûts'}
                    </span>
                  </label>
                ))}
              </div>
              <div>
                <label className="flex items-center gap-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    checked={Boolean(editingReport.send_email)}
                    onChange={e => setEditingReport(p => ({ ...p!, send_email: e.target.checked }))}
                    className="rounded"
                  />
                  <span className="text-sm text-gray-300">Envoyer par email</span>
                </label>
                {editingReport.send_email && (
                  <input
                    className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                    value={editingReport.email ?? ''}
                    onChange={e => setEditingReport(p => ({ ...p!, email: e.target.value }))}
                    placeholder="client@exemple.fr"
                    type="email"
                  />
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-700">
              <button
                onClick={() => { setShowReportForm(false); setEditingReport(null) }}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={handleSaveReport}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal assignation VMs */}
      {showAssign && selectedClient && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-lg">
            <div className="flex items-center justify-between p-4 border-b border-gray-700">
              <h2 className="font-semibold text-white">
                Assigner des VMs — {selectedClient.name}
              </h2>
              <button onClick={() => { setShowAssign(false); setAssignSearch('') }}>
                <X size={20} className="text-gray-400 hover:text-white" />
              </button>
            </div>
            <div className="p-4">
              <input
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm mb-3 focus:outline-none focus:border-indigo-500"
                placeholder="Rechercher par nom, VMID, cluster…"
                value={assignSearch}
                onChange={e => setAssignSearch(e.target.value)}
                autoFocus
              />
              <div className="max-h-80 overflow-y-auto space-y-1">
                {filteredVms.length === 0 ? (
                  <p className="text-center text-gray-500 py-6 text-sm">
                    {allVms.length === 0 ? 'Chargement des VMs…' : 'Aucune VM trouvée'}
                  </p>
                ) : filteredVms.map(vm => {
                  const assigned = selectedClient.resources?.some(
                    r => r.cluster_id === vm.cluster_id && r.vmid === vm.vmid
                  )
                  return (
                    <div
                      key={`${vm.cluster_id}-${vm.vmid}`}
                      className={`flex items-center justify-between p-2 rounded text-sm ${
                        assigned
                          ? 'bg-gray-700/50 opacity-50'
                          : 'hover:bg-gray-700 cursor-pointer'
                      }`}
                      onClick={() => !assigned && handleAssign(vm)}
                    >
                      <div>
                        <span className="text-white font-medium">{vm.name}</span>
                        <span className="text-gray-500 ml-2">#{vm.vmid}</span>
                        <span className="text-xs text-gray-500 ml-2">· {vm.cluster_name} / {vm.node}</span>
                      </div>
                      {assigned ? (
                        <Check size={14} className="text-green-400" />
                      ) : (
                        <Plus size={14} className="text-indigo-400" />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
