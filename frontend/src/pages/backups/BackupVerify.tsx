import { tint } from '../../theme/colors'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle, HelpCircle, Loader2, RotateCcw, ShieldCheck, XCircle } from '../../components/ui/icon'
import { Header } from '../../components/layout/Header'
import { useAppStore } from '../../store/appStore'
import { getVerifyResults, startVerify } from '../../api/backups/backupVerify'
import type { VerifiedBackup, VerifyResults, VerifyStatus } from '../../api/backups/backupVerify'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const POLL_MS = 5000

const STATUS: Record<VerifyStatus, { label: string; color: string; icon: React.ReactNode }> = {
  ok:         { label: 'Intègre',             color: 'var(--ok)', icon: <CheckCircle size={16} /> },
  corrupt:    { label: 'Corrompue',           color: 'var(--err)', icon: <XCircle size={16} /> },
  failed:     { label: 'Contrôle impossible', color: 'var(--warn)', icon: <AlertTriangle size={16} /> },
  running:    { label: 'Contrôle en cours',   color: 'var(--acc)', icon: <Loader2 size={16} className="animate-spin" /> },
  unverified: { label: 'Non vérifiée',        color: 'var(--mut)', icon: <HelpCircle size={16} /> },
}

function fmtSize(bytes: number) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' Go'
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' Mo'
  return (bytes / 1e3).toFixed(0) + ' Ko'
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

export default function BackupVerify() {
  const addToast = useAppStore(s => s.addToast)
  const [results, setResults] = useState<VerifyResults | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setResults(await getVerifyResults())
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const backups = results?.backups ?? []
  const count = (status: VerifyStatus) => backups.filter(b => b.status === status).length
  const anyRunning = count('running') > 0

  useEffect(() => {
    if (!anyRunning) return
    const timer = setInterval(load, POLL_MS)
    return () => clearInterval(timer)
  }, [anyRunning, load])

  const verify = async (list: VerifiedBackup[]) => {
    let started = 0
    let error = ''
    for (const b of list) {
      try {
        await startVerify(b)
        started++
      } catch (e) {
        error = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'erreur inconnue'
      }
    }
    if (started) addToast(`Vérification lancée pour ${started} sauvegarde${started > 1 ? 's' : ''}`, 'success')
    if (error) addToast(`Vérification impossible : ${error}`, 'error')
    load()
  }

  const toVerify = backups.filter(b => b.verifiable && b.status === 'unverified')

  return (
    <div className="flex-1 overflow-auto">
      <Header title="Vérification Sauvegardes" subtitle="Intégrité des archives de sauvegarde" onRefresh={load} loading={loading} />

      <div className="px-4 md:px-6 pt-4 pb-16 space-y-6">
        <p className="text-xs text-gray-500">
          Harmony relit chaque archive en entier sur son nœud et contrôle ses sommes. Cela détecte une archive abîmée,
          mais ne remplace pas un essai de restauration.
        </p>

        {loadFailed && (
          <div className="rounded-xl p-4 text-sm text-red-300" style={{ ...CARD, borderColor: 'var(--err)' }}>
            Impossible de lire les sauvegardes.
            {results && ' Les résultats affichés ne sont peut-être plus à jour.'}
          </div>
        )}
        {results && results.errors.length > 0 && (
          <div className="rounded-xl p-4 text-sm text-yellow-300 space-y-1" style={{ ...CARD, borderColor: 'var(--warn)' }}>
            <p>La liste est incomplète :</p>
            {results.errors.map((e, i) => <p key={i} className="text-xs">{e.cluster} : {e.message}</p>)}
          </div>
        )}

        {results && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {(['ok', 'corrupt', 'failed', 'unverified'] as VerifyStatus[]).map(s => (
                <div key={s} style={CARD} className="rounded-xl p-4 flex items-center gap-3">
                  <span style={{ color: STATUS[s].color }}>{STATUS[s].icon}</span>
                  <div>
                    <p className="text-2xl font-bold" style={{ color: STATUS[s].color }}>{count(s)}</p>
                    <p className="text-xs text-gray-400">{STATUS[s].label}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center">
              <p className="text-sm text-gray-400">{backups.length} sauvegarde(s)</p>
              <button
                onClick={() => verify(toVerify)}
                disabled={toVerify.length === 0}
                className="btn bp"
              >
                <ShieldCheck size={15} />
                Vérifier les nouvelles ({toVerify.length})
              </button>
            </div>

            {backups.length === 0 && (
              <p className="text-center text-sm text-gray-500 py-8">Aucune sauvegarde trouvée</p>
            )}

            <div className="grid gap-3">
              {backups.map(b => {
                const s = STATUS[b.status]
                return (
                  <div key={`${b.cluster_id}/${b.volid}`} style={CARD} className="rounded-xl p-4 flex flex-wrap items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span style={{ color: s.color }}>{s.icon}</span>
                        <span className="font-semibold text-white">{b.vm_name || `VM ${b.vmid ?? '?'}`}</span>
                        {b.vm_name && <span className="text-xs text-gray-500">vmid {b.vmid}</span>}
                        <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: tint(s.color, '22'), color: s.color }}>
                          {s.label}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 font-mono truncate">{b.volid}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {b.cluster_name} · {b.node} · {fmtSize(b.size_bytes)} · créée le {fmtDate(b.created_at)}
                        {b.verified_at && ` · contrôlée le ${fmtDate(b.verified_at)}`}
                      </p>
                      {b.message && b.status !== 'running' && (
                        <p className="text-xs mt-1" style={{ color: s.color }}>{b.message}</p>
                      )}
                    </div>
                    {b.verifiable && (
                      <button
                        onClick={() => verify([b])}
                        disabled={b.status === 'running'}
                        className="px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                        style={{ backgroundColor: 'color-mix(in srgb, var(--acc) 13%, transparent)', color: 'var(--acc)', border: '1px solid var(--acc)' }}
                      >
                        <RotateCcw size={12} /> Vérifier
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}
        {!results && loading && <p className="text-center text-sm text-gray-500 py-8">Lecture des sauvegardes…</p>}
      </div>
    </div>
  )
}
