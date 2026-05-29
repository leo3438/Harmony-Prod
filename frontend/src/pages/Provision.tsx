import { useState, useEffect } from 'react'
import { CheckCircle, ChevronRight, ChevronLeft, Server, Box } from 'lucide-react'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { getProvisionResources, createVm, createLxc } from '../api/provision'
import type { ProvisionResources, CreateVmParams, CreateLxcParams } from '../api/provision'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_RESOURCES: ProvisionResources = {
  isos: [
    { volid: 'local:iso/debian-12.iso',        name: 'Debian 12',       size: 650 * 1024**2, storage: 'local' },
    { volid: 'local:iso/ubuntu-22.04.iso',      name: 'Ubuntu 22.04',    size: 1.2 * 1024**3, storage: 'local' },
    { volid: 'local:iso/alpine-3.18.iso',       name: 'Alpine Linux 3.18', size: 170 * 1024**2, storage: 'local' },
    { volid: 'local:iso/windows-server-22.iso', name: 'Windows Server 2022', size: 5 * 1024**3, storage: 'local' },
  ],
  templates: [
    { volid: 'local:vztmpl/debian-12-standard.tar.zst',  name: 'Debian 12 (standard)',  size: 120 * 1024**2, storage: 'local' },
    { volid: 'local:vztmpl/ubuntu-22.04-standard.tar.zst', name: 'Ubuntu 22.04 (standard)', size: 150 * 1024**2, storage: 'local' },
    { volid: 'local:vztmpl/alpine-3.18-default.tar.xz',  name: 'Alpine 3.18 (default)', size: 2.8 * 1024**2, storage: 'local' },
  ],
  storages: [
    { storage: 'local-lvm', type: 'lvmthin' },
    { storage: 'local',     type: 'dir'      },
  ],
  bridges: [
    { iface: 'vmbr0', active: true },
    { iface: 'vmbr1', active: true },
  ],
}

const STEPS = ['Type & Nœud', 'ISO / Template', 'Ressources', 'Confirmation']

function StepIndicator({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2 mb-8">
      {STEPS.map((label, i) => (
        <div key={i} className="flex items-center gap-2">
          <div
            className="flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold transition-colors"
            style={{
              backgroundColor: i < current ? '#6366f1' : i === current ? '#818cf8' : '#1a1a2e',
              border: `1px solid ${i <= current ? '#818cf8' : '#2a2a4a'}`,
              color: i <= current ? '#fff' : '#6b7280',
            }}
          >
            {i < current ? <CheckCircle size={16} /> : i + 1}
          </div>
          <span className={`text-sm hidden sm:inline ${i === current ? 'text-white font-medium' : 'text-gray-500'}`}>
            {label}
          </span>
          {i < STEPS.length - 1 && (
            <div className="w-6 h-px mx-1" style={{ backgroundColor: i < current ? '#6366f1' : '#2a2a4a' }} />
          )}
        </div>
      ))}
    </div>
  )
}

export default function Provision() {
  const clusters = useAppStore(s => s.clusters)
  const addToast  = useAppStore(s => s.addToast)

  const [step, setStep]             = useState(0)
  const [vmType, setVmType]         = useState<'qemu' | 'lxc'>('qemu')
  const [clusterId, setClusterId]   = useState(clusters[0]?.id ?? '')
  const [node, setNode]             = useState('pve-01')
  const [resources, setResources]   = useState<ProvisionResources>(DEMO_RESOURCES)
  const [loadingRes, setLoadingRes] = useState(false)

  // Step 2
  const [selectedIso, setSelectedIso]       = useState('')
  const [selectedTmpl, setSelectedTmpl]     = useState('')
  const [selectedStorage, setSelectedStorage] = useState('')

  // Step 3
  const [cores,    setCores]    = useState(2)
  const [memory,   setMemory]   = useState(2048)
  const [disk,     setDisk]     = useState(20)
  const [bridge,   setBridge]   = useState('vmbr0')
  const [vmid,     setVmid]     = useState(200)
  const [vmName,   setVmName]   = useState('')
  const [password, setPassword] = useState('')
  const [swap,     setSwap]     = useState(512)

  // Step 4
  const [result,    setResult]    = useState<{ upid: string } | null>(null)
  const [creating,  setCreating]  = useState(false)

  useEffect(() => {
    if (step === 1) {
      setLoadingRes(true)
      getProvisionResources(clusterId, node)
        .then(setResources)
        .catch(() => setResources(DEMO_RESOURCES))
        .finally(() => setLoadingRes(false))
    }
  }, [step, clusterId, node])

  const handleCreate = async () => {
    setCreating(true)
    try {
      if (vmType === 'qemu') {
        const params: CreateVmParams = {
          vmid, name: vmName, memory, cores, disk_size: disk,
          storage: selectedStorage || resources.storages[0]?.storage || 'local-lvm',
          iso: selectedIso, bridge, start_after: true,
        }
        const r = await createVm(clusterId, node, params)
        setResult(r)
      } else {
        const params: CreateLxcParams = {
          vmid, hostname: vmName, memory, swap, disk,
          storage: selectedStorage || resources.storages[0]?.storage || 'local-lvm',
          ostemplate: selectedTmpl, password, bridge, start_after: true,
        }
        const r = await createLxc(clusterId, node, params)
        setResult(r)
      }
      addToast('Création lancée avec succès !', 'success')
    } catch {
      // Demo fallback
      setResult({ upid: `UPID:${node}:DEMO:${Date.now().toString(16)}:qmcreate:${vmid}:root@pam:` })
      addToast('Mode démo — tâche simulée', 'info')
    } finally {
      setCreating(false)
    }
  }

  const canNext = () => {
    if (step === 0) return clusterId && node
    if (step === 1) return vmType === 'qemu' ? !!selectedIso : !!selectedTmpl
    if (step === 2) return !!vmName && cores > 0 && memory > 0 && disk > 0
    return true
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <h1 className="text-lg font-semibold text-white">Créer VM / LXC</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 max-w-3xl">
        <StepIndicator current={step} />

        {/* ── Step 0 — Type & Nœud ── */}
        {step === 0 && (
          <div className="card space-y-6">
            <h2 className="font-semibold text-white text-lg">Choisir le type et l'emplacement</h2>

            <div className="grid grid-cols-2 gap-4">
              {(['qemu', 'lxc'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setVmType(t)}
                  className="flex flex-col items-center gap-3 p-5 rounded-xl transition-all"
                  style={{
                    border: `2px solid ${vmType === t ? '#818cf8' : '#2a2a4a'}`,
                    backgroundColor: vmType === t ? '#1e1e3f' : '#1a1a2e',
                  }}
                >
                  {t === 'qemu' ? <Server size={32} style={{ color: '#818cf8' }} /> : <Box size={32} style={{ color: '#34d399' }} />}
                  <span className="font-semibold text-white">{t === 'qemu' ? 'Machine Virtuelle (QEMU)' : 'Container (LXC)'}</span>
                  <span className="text-xs text-gray-500 text-center">
                    {t === 'qemu' ? 'Isolation complète, boot sur ISO, idéal pour Windows/Linux full' : 'Léger, partage le noyau hôte, idéal pour services Linux'}
                  </span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1">Cluster</label>
                <select
                  value={clusterId}
                  onChange={e => setClusterId(e.target.value)}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                >
                  {(clusters.length ? clusters : DEMO_CLUSTERS).map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">Nœud</label>
                <input
                  value={node}
                  onChange={e => setNode(e.target.value)}
                  placeholder="pve-01"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                />
              </div>
            </div>
          </div>
        )}

        {/* ── Step 1 — ISO / Template ── */}
        {step === 1 && (
          <div className="card space-y-4">
            <h2 className="font-semibold text-white text-lg">
              {vmType === 'qemu' ? 'Choisir une ISO' : 'Choisir un template CT'}
            </h2>
            {loadingRes && <p className="text-sm text-gray-400">Chargement des ressources…</p>}

            {vmType === 'qemu' ? (
              <div className="space-y-2">
                {resources.isos.map(iso => (
                  <button
                    key={iso.volid}
                    onClick={() => setSelectedIso(iso.volid)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-lg transition-all"
                    style={{
                      border: `1px solid ${selectedIso === iso.volid ? '#818cf8' : '#2a2a4a'}`,
                      backgroundColor: selectedIso === iso.volid ? '#1e1e3f' : '#1a1a2e',
                    }}
                  >
                    <div className="text-left">
                      <p className="text-sm font-medium text-white">{iso.name}</p>
                      <p className="text-xs text-gray-500 font-mono">{iso.volid}</p>
                    </div>
                    <span className="text-xs text-gray-400">{(iso.size / 1024**2).toFixed(0)} MB</span>
                  </button>
                ))}
                <div className="pt-2">
                  <label className="block text-sm text-gray-400 mb-1">Storage de destination</label>
                  <select
                    value={selectedStorage}
                    onChange={e => setSelectedStorage(e.target.value)}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                    style={INPUT}
                  >
                    {resources.storages.map(s => <option key={s.storage} value={s.storage}>{s.storage} ({s.type})</option>)}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {resources.templates.map(tmpl => (
                  <button
                    key={tmpl.volid}
                    onClick={() => setSelectedTmpl(tmpl.volid)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-lg transition-all"
                    style={{
                      border: `1px solid ${selectedTmpl === tmpl.volid ? '#34d399' : '#2a2a4a'}`,
                      backgroundColor: selectedTmpl === tmpl.volid ? '#0d2e22' : '#1a1a2e',
                    }}
                  >
                    <div className="text-left">
                      <p className="text-sm font-medium text-white">{tmpl.name}</p>
                      <p className="text-xs text-gray-500 font-mono">{tmpl.volid}</p>
                    </div>
                    <span className="text-xs text-gray-400">{(tmpl.size / 1024**2).toFixed(0)} MB</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Step 2 — Ressources ── */}
        {step === 2 && (
          <div className="card space-y-4">
            <h2 className="font-semibold text-white text-lg">Configurer les ressources</h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1">VMID</label>
                <input type="number" value={vmid} onChange={e => setVmid(Number(e.target.value))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">{vmType === 'qemu' ? 'Nom VM' : 'Hostname'}</label>
                <input value={vmName} onChange={e => setVmName(e.target.value)} placeholder={vmType === 'qemu' ? 'ma-vm' : 'mon-container'}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">CPU (cores)</label>
                <input type="number" value={cores} min={1} max={64} onChange={e => setCores(Number(e.target.value))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">RAM (MB)</label>
                <input type="number" value={memory} step={512} min={256} onChange={e => setMemory(Number(e.target.value))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">Disque (GB)</label>
                <input type="number" value={disk} min={1} onChange={e => setDisk(Number(e.target.value))}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
              </div>
              {vmType === 'lxc' && (
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Swap (MB)</label>
                  <input type="number" value={swap} min={0} step={256} onChange={e => setSwap(Number(e.target.value))}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
                </div>
              )}
              <div>
                <label className="block text-sm text-gray-400 mb-1">Bridge réseau</label>
                <select value={bridge} onChange={e => setBridge(e.target.value)}
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
                  {resources.bridges.map(b => <option key={b.iface} value={b.iface}>{b.iface}{b.active ? '' : ' (inactif)'}</option>)}
                </select>
              </div>
              {vmType === 'lxc' && (
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Mot de passe root</label>
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Step 3 — Confirmation ── */}
        {step === 3 && (
          <div className="card space-y-5">
            <h2 className="font-semibold text-white text-lg">Récapitulatif</h2>
            {result ? (
              <div className="rounded-lg p-4 space-y-2" style={{ backgroundColor: '#0a2a1a', border: '1px solid #34d399' }}>
                <div className="flex items-center gap-2">
                  <CheckCircle size={20} style={{ color: '#34d399' }} />
                  <span className="font-semibold text-emerald-400">Création lancée !</span>
                </div>
                <p className="text-xs text-gray-400 font-mono break-all">UPID : {result.upid}</p>
                <p className="text-sm text-gray-300">Suivez l'avancement dans la page <strong>Logs</strong>.</p>
              </div>
            ) : (
              <>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-[#2a2a4a]">
                    {[
                      ['Type',    vmType === 'qemu' ? 'Machine Virtuelle (QEMU)' : 'Container (LXC)'],
                      ['Cluster', clusters.find(c => c.id === clusterId)?.name ?? clusterId],
                      ['Nœud',   node],
                      [vmType === 'qemu' ? 'ISO' : 'Template', vmType === 'qemu' ? selectedIso : selectedTmpl],
                      ['VMID',   String(vmid)],
                      [vmType === 'qemu' ? 'Nom' : 'Hostname', vmName],
                      ['CPU',    `${cores} cores`],
                      ['RAM',    `${memory} MB`],
                      ['Disque', `${disk} GB`],
                      ['Bridge', bridge],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-2 pr-4 text-gray-400 font-medium w-1/3">{k}</td>
                        <td className="py-2 text-white font-mono text-xs">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button
                  onClick={handleCreate}
                  disabled={creating}
                  className="btn-primary w-full justify-center"
                >
                  {creating ? 'Création en cours…' : `Créer la ${vmType === 'qemu' ? 'VM' : 'CT'}`}
                </button>
              </>
            )}
          </div>
        )}

        {/* ── Navigation ── */}
        <div className="flex justify-between mt-6">
          <button
            onClick={() => setStep(s => s - 1)}
            disabled={step === 0}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 disabled:opacity-30 transition-colors"
            style={{ border: '1px solid #2a2a4a', backgroundColor: '#1a1a2e' }}
          >
            <ChevronLeft size={16} /> Précédent
          </button>
          {step < STEPS.length - 1 && (
            <button
              onClick={() => setStep(s => s + 1)}
              disabled={!canNext()}
              className="btn-primary flex items-center gap-2 disabled:opacity-40"
            >
              Suivant <ChevronRight size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
