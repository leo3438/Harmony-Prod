import { LoadError } from '../../components/ui/LoadError'
import { useEffect, useState, useCallback } from 'react'
import { Header } from '../../components/layout/Header'
import { listConfigSnapshots, createConfigSnapshot, deleteConfigSnapshot } from '../../api/nodes/sysadmin'
import type { ConfigSnapshot } from '../../api/nodes/sysadmin'
import { errorMessage } from '../../api/errors'
import { useAppStore } from '../../store/appStore'
import { GitCompare, Trash2, CheckCircle, AlertTriangle, Camera, Columns } from '../../components/ui/icon'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }

function DiffView({ snap }: { snap: ConfigSnapshot }) {
  if (!snap.diff || snap.diff === '{}') {
    return (
      <div className="flex items-center gap-2 text-emerald-400 text-sm py-4">
        <CheckCircle size={14} /> Aucune dérive détectée
      </div>
    )
  }
  try {
    const diff = JSON.parse(snap.diff) as Record<string, { old: unknown; new: unknown }>
    return (
      <div className="space-y-2">
        {Object.entries(diff).map(([field, { old: o, new: n }]) => (
          <div key={field} className="rounded-lg p-3" style={{ backgroundColor: 'var(--hov)' }}>
            <p className="text-xs text-gray-400 mb-1 font-mono">{field}</p>
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="rounded p-2" style={{ backgroundColor: 'color-mix(in srgb, var(--err) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--err) 25%, transparent)' }}>
                <span className="text-red-400">- {String(o)}</span>
              </div>
              <div className="rounded p-2" style={{ backgroundColor: 'color-mix(in srgb, var(--ok) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--ok) 25%, transparent)' }}>
                <span className="text-emerald-400">+ {String(n)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    )
  } catch {
    return <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap">{snap.diff}</pre>
  }
}

function SnapCompare({ a, b }: { a: ConfigSnapshot; b: ConfigSnapshot }) {
  let configA: Record<string, unknown> = {}
  let configB: Record<string, unknown> = {}
  try { configA = JSON.parse(a.config_data || '{}') } catch { /* */ }
  try { configB = JSON.parse(b.config_data || '{}') } catch { /* */ }

  const allKeys = [...new Set([...Object.keys(configA), ...Object.keys(configB)])].sort()
  const diffKeys = allKeys.filter(k => JSON.stringify(configA[k]) !== JSON.stringify(configB[k]))
  const sameKeys = allKeys.filter(k => JSON.stringify(configA[k]) === JSON.stringify(configB[k]))

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg p-3 text-xs" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
          <p className="text-gray-400 mb-1">Snapshot A</p>
          <p className="text-white font-medium">{a.vm_name}, {new Date(a.taken_at).toLocaleString('fr-FR')}</p>
        </div>
        <div className="rounded-lg p-3 text-xs" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }}>
          <p className="text-gray-400 mb-1">Snapshot B</p>
          <p className="text-white font-medium">{b.vm_name}, {new Date(b.taken_at).toLocaleString('fr-FR')}</p>
        </div>
      </div>

      {diffKeys.length === 0 ? (
        <div className="flex items-center gap-2 text-emerald-400 text-sm py-4">
          <CheckCircle size={14} /> Configurations identiques, aucune différence
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-gray-400">{diffKeys.length} différence{diffKeys.length > 1 ? 's' : ''} · {sameKeys.length} champ{sameKeys.length > 1 ? 's' : ''} identique{sameKeys.length > 1 ? 's' : ''}</p>
          {diffKeys.map(key => (
            <div key={key} className="rounded-lg p-3" style={{ backgroundColor: 'var(--hov)' }}>
              <p className="text-xs text-gray-400 mb-1.5 font-mono font-semibold">{key}</p>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="rounded p-2" style={{ backgroundColor: 'color-mix(in srgb, var(--err) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--err) 19%, transparent)' }}>
                  <span className="text-red-400">{configA[key] !== undefined ? JSON.stringify(configA[key]) : '(absent)'}</span>
                </div>
                <div className="rounded p-2" style={{ backgroundColor: 'color-mix(in srgb, var(--ok) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--ok) 19%, transparent)' }}>
                  <span className="text-emerald-400">+ {configB[key] !== undefined ? JSON.stringify(configB[key]) : '(absent)'}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ConfigDrift() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [snaps, setSnaps] = useState<ConfigSnapshot[]>([])
  const [selected, setSelected] = useState<ConfigSnapshot | null>(null)
  const [compareMode, setCompareMode] = useState(false)
  const [compareA, setCompareA] = useState<ConfigSnapshot | null>(null)
  const [compareB, setCompareB] = useState<ConfigSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [snapping, setSnapping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  const load = useCallback(() => {
    setLoading(true)
    listConfigSnapshots(activeCluster)
      .then(r => { setSnaps(r); setError(null) })
      .catch(e => { setSnaps([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }, [activeCluster])
  useEffect(() => { load() }, [activeCluster, load])

  const takeSnapshot = async () => {
    setSnapping(true)
    try {
      const { saved, errors } = await createConfigSnapshot(activeCluster)
      setSnaps(await listConfigSnapshots(activeCluster))
      if (errors.length) addToast(`${errors.length} VM non relevée(s) : ${errors[0]}`, 'error')
      else addToast(`Configuration de ${saved} VM enregistrée`, 'success')
    } catch (e) { addToast(`Relevé impossible : ${errorMessage(e)}`, 'error') }
    finally { setSnapping(false) }
  }

  const del = async (id: string) => {
    try {
      await deleteConfigSnapshot(id)
      setSnaps(prev => prev.filter(s => s.id !== id))
      if (selected?.id === id) setSelected(null)
    } catch (e) {
      addToast(`Relevé non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const drifted = snaps.filter(s => s.has_drift)
  const clean = snaps.filter(s => !s.has_drift)

  return (
    <div className="flex flex-col h-full">
      <Header title="Écarts de configuration" loading={loading} onRefresh={load} />
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden mx-4 md:mx-6 mt-4 mb-6 border rounded" style={{ borderColor: 'var(--line)' }}>
        <aside className="w-full md:w-72 flex-shrink-0 flex flex-col border-b md:border-b-0 md:border-r" style={{ backgroundColor: 'var(--side)', borderColor: 'var(--line)' }}>
          <div className="p-3 space-y-2 border-b" style={{ borderColor: 'var(--line)' }}>
            <button onClick={takeSnapshot} disabled={snapping}
              className="btn bp w-full justify-center">
              <Camera size={14} /> {snapping ? 'Snapshot...' : 'Prendre un snapshot'}
            </button>
            <button onClick={() => { setCompareMode(m => !m); setCompareA(null); setCompareB(null) }}
              className={`w-full flex items-center justify-center gap-2 text-sm py-1.5 rounded-lg transition-colors ${compareMode ? 'bg-harmony-500/30 text-harmony-300' : 'text-gray-400 hover:text-gray-200'}`}
              style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)' }}>
              <Columns size={13} /> {compareMode ? 'Annuler comparaison' : 'Comparer 2 snapshots'}
            </button>
          </div>
          {compareMode && (
            <div className="p-3 border-b text-xs space-y-1" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--bg)' }}>
              <p className="text-gray-500">Sélectionnez 2 snapshots à comparer :</p>
              <p className="text-harmony-400">A : {compareA?.vm_name ?? ''}</p>
              <p className="text-harmony-300">B : {compareB?.vm_name ?? ''}</p>
            </div>
          )}
          <div className="p-3 border-b flex gap-3 text-xs" style={{ borderColor: 'var(--line)' }}>
            <span className="text-red-400 flex items-center gap-1"><AlertTriangle size={11} /> {drifted.length} dérives</span>
            <span className="text-emerald-400 flex items-center gap-1"><CheckCircle size={11} /> {clean.length} OK</span>
          </div>
          <div className="flex-1 overflow-y-auto py-2 space-y-1 px-2">
            {snaps.map(snap => {
              const isA = compareA?.id === snap.id
              const isB = compareB?.id === snap.id
              const handleClick = () => {
                if (!compareMode) { setSelected(snap); return }
                if (!compareA) { setCompareA(snap); return }
                if (!compareB && snap.id !== compareA.id) { setCompareB(snap); return }
                setCompareA(snap); setCompareB(null)
              }
              return (
              <button key={snap.id} onClick={handleClick}
                className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors ${
                  isA ? 'bg-harmony-500/30 ring-1 ring-harmony-400' :
                  isB ? 'bg-blue-500/20 ring-1 ring-blue-400' :
                  selected?.id === snap.id && !compareMode ? 'bg-harmony-500/20' : 'hover:bg-[var(--hov)]'
                }`}>
                <div className="flex items-center gap-2 mb-1">
                  {snap.has_drift
                    ? <AlertTriangle size={11} className="text-orange-400" />
                    : <CheckCircle size={11} className="text-emerald-400" />}
                  <span className="text-xs text-gray-400">{new Date(snap.taken_at).toLocaleString('fr-FR')}</span>
                </div>
                <p className="text-sm text-gray-200 truncate">{snap.vm_name}</p>
                <p className="text-xs text-gray-500">#{snap.vmid} · {snap.cluster_id}</p>
              </button>
              )
            })}
            {snaps.length === 0 && !error && <p className="text-center text-xs text-gray-600 py-8">Aucun snapshot</p>}
          </div>
        </aside>

        <main className="flex-1 overflow-auto">
          {error && <div className="p-6"><LoadError message={error} /></div>}
          {compareMode && compareA && compareB ? (
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <Columns size={18} className="text-harmony-400" />
                <h2 className="text-xl font-bold text-white">Comparaison de snapshots</h2>
              </div>
              <SnapCompare a={compareA} b={compareB} />
            </div>
          ) : compareMode && compareA && !compareB ? (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <Columns size={40} className="mx-auto mb-4 text-harmony-400/40" />
                <p className="text-gray-400">Sélectionnez un deuxième snapshot à comparer</p>
              </div>
            </div>
          ) : compareMode && !compareA ? (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <Columns size={40} className="mx-auto mb-4 text-harmony-400/40" />
                <p className="text-gray-400">Sélectionnez le premier snapshot</p>
                <p className="text-xs text-gray-600 mt-1">puis un second pour comparer leurs configurations</p>
              </div>
            </div>
          ) : !compareMode && selected ? (
            <div className="p-6 space-y-6">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-bold text-white">{selected.vm_name}</h2>
                  <p className="text-sm text-gray-400 mt-1">
                    #{selected.vmid} · {selected.cluster_id} · {new Date(selected.taken_at).toLocaleString('fr-FR')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selected.has_drift
                    ? <span className="flex items-center gap-1.5 text-xs text-orange-400 px-2 py-1 rounded" style={{ backgroundColor: 'color-mix(in srgb, var(--warn) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--warn) 25%, transparent)' }}>
                        <AlertTriangle size={11} /> Dérive détectée
                      </span>
                    : <span className="flex items-center gap-1.5 text-xs text-emerald-400 px-2 py-1 rounded" style={{ backgroundColor: 'color-mix(in srgb, var(--ok) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--ok) 25%, transparent)' }}>
                        <CheckCircle size={11} /> Conforme
                      </span>
                  }
                  <button onClick={() => del(selected.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-900/20 transition-colors"
                    style={{ border: '1px solid color-mix(in srgb, var(--err) 20%, transparent)' }}>
                    <Trash2 size={12} /> Supprimer
                  </button>
                </div>
              </div>

              <div className="rounded p-5" style={CARD}>
                <p className="text-xs text-gray-400 mb-4 flex items-center gap-2"><GitCompare size={13} /> Différences de configuration</p>
                <DiffView snap={selected} />
              </div>

              {selected.config_data && (
                <div className="rounded p-5" style={CARD}>
                  <p className="text-xs text-gray-400 mb-3">Configuration complète au moment du snapshot</p>
                  <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                    {JSON.stringify(JSON.parse(selected.config_data || '{}'), null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <GitCompare size={48} className="mx-auto mb-4 text-gray-600" />
                <p className="text-gray-400">Sélectionnez un snapshot ou prenez-en un nouveau</p>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
