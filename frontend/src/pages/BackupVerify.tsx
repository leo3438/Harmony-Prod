import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import api from '../api/client'
import { CheckCircle, AlertTriangle, XCircle, ShieldCheck, RotateCcw, Clock } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

interface VerifyResult {
  id: string
  volid: string
  vm_name: string
  vmid: number
  status: 'ok' | 'warning' | 'error'
  size_bytes: number
  checksum_ok: boolean
  restore_test: 'passed' | 'failed' | 'skipped'
  verified_at: string
  duration_s: number
  message: string
}

const DEMO_RESULTS: VerifyResult[] = [
  { id: '1', volid: 'local:backup/vzdump-qemu-100-2026_06_02-03_00_00.vma.zst', vm_name: 'web-prod-01',   vmid: 100, status: 'ok',      size_bytes: 4831838208, checksum_ok: true,  restore_test: 'passed',  verified_at: new Date(Date.now()-3600000).toISOString(), duration_s: 47,  message: 'Vérification réussie' },
  { id: '2', volid: 'local:backup/vzdump-qemu-101-2026_06_02-03_15_00.vma.zst', vm_name: 'db-postgres-01', vmid: 101, status: 'warning', size_bytes: 12884901888, checksum_ok: true,  restore_test: 'skipped', verified_at: new Date(Date.now()-7200000).toISOString(), duration_s: 93,  message: 'Test de restauration non effectué (ressources insuffisantes)' },
  { id: '3', volid: 'local:backup/vzdump-qemu-102-2026_06_01-03_00_00.vma.zst', vm_name: 'app-staging',   vmid: 102, status: 'error',   size_bytes: 2147483648, checksum_ok: false, restore_test: 'failed',  verified_at: new Date(Date.now()-86400000).toISOString(), duration_s: 12,  message: 'Checksum invalide — archive corrompue' },
  { id: '4', volid: 'nfs-backup:backup/vzdump-lxc-200-2026_06_02-04_00_00.tar.zst', vm_name: 'nginx-lb',  vmid: 200, status: 'ok',      size_bytes: 524288000,  checksum_ok: true,  restore_test: 'passed',  verified_at: new Date(Date.now()-1800000).toISOString(), duration_s: 22,  message: 'Vérification réussie' },
]

const STATUS_COLOR: Record<string, { bg: string; text: string; icon: React.ReactNode }> = {
  ok:      { bg: '#10b98122', text: '#10b981', icon: <CheckCircle size={16} /> },
  warning: { bg: '#f59e0b22', text: '#f59e0b', icon: <AlertTriangle size={16} /> },
  error:   { bg: '#ef444422', text: '#ef4444', icon: <XCircle size={16} /> },
}

const RESTORE_COLOR: Record<string, { text: string; label: string }> = {
  passed:  { text: '#10b981', label: 'Passé' },
  failed:  { text: '#ef4444', label: 'Échoué' },
  skipped: { text: '#f59e0b', label: 'Ignoré' },
}

function fmt(bytes: number) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' Go'
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' Mo'
  return (bytes / 1e3).toFixed(0) + ' Ko'
}

export default function BackupVerify() {
  const addToast = useAppStore(s => s.addToast)
  const [results, setResults] = useState<VerifyResult[]>(DEMO_RESULTS)
  const [loading, setLoading] = useState(false)
  const [verifying, setVerifying] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    api.get<VerifyResult[]>('/backup-verify/results')
      .then(r => setResults(r.data))
      .catch(() => setResults(DEMO_RESULTS))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  const verify = async (volid: string, vm_name: string, id?: string) => {
    const key = id ?? 'all'
    setVerifying(key)
    try {
      await api.post('/backup-verify/verify', { volid, vm_name })
      addToast({ id: Date.now().toString(), message: `Vérification lancée pour ${vm_name}`, type: 'success' })
      load()
    } catch {
      addToast({ id: Date.now().toString(), message: 'Erreur lors de la vérification', type: 'error' })
    } finally {
      setVerifying(null)
    }
  }

  const verifyAll = () => {
    results.forEach(r => verify(r.volid, r.vm_name, r.id))
  }

  const countOk      = results.filter(r => r.status === 'ok').length
  const countWarning = results.filter(r => r.status === 'warning').length
  const countError   = results.filter(r => r.status === 'error').length

  return (
    <div className="flex-1 overflow-auto">
      <Header title="Vérification Sauvegardes" subtitle="Intégrité et test de restauration des backups" />

      <div className="p-6 space-y-6">
        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'OK',        count: countOk,      color: '#10b981', icon: <CheckCircle size={22} /> },
            { label: 'Warnings',  count: countWarning, color: '#f59e0b', icon: <AlertTriangle size={22} /> },
            { label: 'Erreurs',   count: countError,   color: '#ef4444', icon: <XCircle size={22} /> },
          ].map(k => (
            <div key={k.label} style={{ ...CARD, borderColor: k.count > 0 && k.color !== '#10b981' ? k.color : '#2a2a4a' }} className="rounded-xl p-4 flex items-center gap-3">
              <span style={{ color: k.color }}>{k.icon}</span>
              <div>
                <p className="text-2xl font-bold" style={{ color: k.color }}>{k.count}</p>
                <p className="text-xs text-gray-400">{k.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Header row */}
        <div className="flex justify-between items-center">
          <p className="text-sm text-gray-400">{results.length} sauvegarde(s) — {loading ? 'Chargement…' : 'À jour'}</p>
          <button
            onClick={verifyAll}
            disabled={verifying !== null}
            className="btn-primary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          >
            <ShieldCheck size={15} />
            Tout vérifier
          </button>
        </div>

        {/* Cards */}
        <div className="grid gap-4">
          {results.map(r => {
            const sc = STATUS_COLOR[r.status]
            const rc = RESTORE_COLOR[r.restore_test]
            return (
              <div key={r.id} style={CARD} className="rounded-xl p-5">
                <div className="flex flex-wrap items-start gap-4">
                  {/* Left */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span style={{ color: sc.text }}>{sc.icon}</span>
                      <span className="font-semibold text-white">{r.vm_name}</span>
                      <span className="text-xs text-gray-500">vmid {r.vmid}</span>
                      <span className="px-2 py-0.5 rounded text-xs font-medium ml-2" style={{ backgroundColor: sc.bg, color: sc.text }}>
                        {r.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 font-mono truncate max-w-xl">{r.volid}</p>
                    {r.message && (
                      <p className="text-xs mt-1" style={{ color: r.status === 'error' ? '#ef4444' : r.status === 'warning' ? '#f59e0b' : '#6b7280' }}>
                        {r.message}
                      </p>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="flex flex-wrap gap-3 items-center text-xs">
                    <div style={{ backgroundColor: '#1e1e3a', border: '1px solid #2a2a4a' }} className="rounded-lg px-3 py-2 text-center">
                      <p className="text-gray-400">Taille</p>
                      <p className="font-semibold text-white">{fmt(r.size_bytes)}</p>
                    </div>
                    <div style={{ backgroundColor: '#1e1e3a', border: '1px solid #2a2a4a' }} className="rounded-lg px-3 py-2 text-center">
                      <p className="text-gray-400">Checksum</p>
                      <p className="font-semibold" style={{ color: r.checksum_ok ? '#10b981' : '#ef4444' }}>
                        {r.checksum_ok ? '✓ OK' : '✗ KO'}
                      </p>
                    </div>
                    <div style={{ backgroundColor: '#1e1e3a', border: '1px solid #2a2a4a' }} className="rounded-lg px-3 py-2 text-center">
                      <p className="text-gray-400">Restore test</p>
                      <p className="font-semibold" style={{ color: rc.text }}>{rc.label}</p>
                    </div>
                    <div style={{ backgroundColor: '#1e1e3a', border: '1px solid #2a2a4a' }} className="rounded-lg px-3 py-2 text-center">
                      <div className="flex items-center gap-1 text-gray-400"><Clock size={11} /> Durée</div>
                      <p className="font-semibold text-white">{r.duration_s}s</p>
                    </div>
                    <div style={{ backgroundColor: '#1e1e3a', border: '1px solid #2a2a4a' }} className="rounded-lg px-3 py-2 text-center">
                      <p className="text-gray-400">Vérifié</p>
                      <p className="font-semibold text-white">{new Date(r.verified_at).toLocaleString('fr-FR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                    <button
                      onClick={() => verify(r.volid, r.vm_name, r.id)}
                      disabled={verifying !== null}
                      className="px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors"
                      style={{ backgroundColor: '#6366f122', color: '#818cf8', border: '1px solid #6366f1' }}
                    >
                      <RotateCcw size={12} />
                      Vérifier
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
