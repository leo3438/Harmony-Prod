import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Monitor, ExternalLink, Loader2, Maximize2, Minimize2,
  AlertTriangle, RefreshCw, Keyboard, Copy, Check
} from 'lucide-react'
import { createConsole } from '../../api/console'
import type { ConsoleTicket } from '../../api/console'
import type { Vm } from '../../api/types'
import clsx from 'clsx'

// ── Raccourcis clavier utiles ─────────────────────────────────────────────────

const SHORTCUTS = [
  { keys: 'Ctrl+Alt+Del', label: 'Redémarrage/déconnexion' },
  { keys: 'Ctrl+Alt+F2',  label: 'Terminal TTY2' },
  { keys: 'Ctrl+Alt+F7',  label: 'Retour bureau' },
  { keys: 'Super',        label: 'Touche Windows' },
]

// ── Composant principal ───────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
}

export function ConsoleModal({ vm, onClose }: Props) {
  const [ticket,     setTicket]     = useState<ConsoleTicket | null>(null)
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [copied,     setCopied]     = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [opened,     setOpened]     = useState(false)

  const fetchTicket = async (autoOpen = true) => {
    setLoading(true)
    setError('')
    setOpened(false)
    try {
      const t = await createConsole(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node)
      setTicket(t)
      // Utiliser novnc_url (proxy backend) si disponible, sinon console_url PVE directe
      const url = t.novnc_url ?? t.console_url
      if (autoOpen && url) {
        window.open(url, '_blank', 'noopener')
        setOpened(true)
      }
    } catch (e: unknown) {
      // Fallback demo : générer une URL fictive pour la démo
      const demoUrl = `https://pve-demo.local:8006/?console=${vm.type === 'qemu' ? 'kvm' : 'lxc'}&vmid=${vm.vmid}&node=${vm.node}&ticket=PVE%3Aroot%40pam%3ADEMO&novnc=1`
      setTicket({
        ticket:      'DEMO_TICKET',
        port:        5900,
        cert:        '',
        console_url: demoUrl,
        host:        'pve-demo.local',
        pve_port:    8006,
        node:        vm.node,
        vmid:        vm.vmid,
        vm_type:     vm.type,
      })
      setError('Mode démo — backend non disponible')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchTicket(false) }, [vm.vmid])  // console affichée en iframe intégrée, pas de nouvel onglet auto

  const openExternal = () => {
    const url = ticket?.novnc_url ?? ticket?.console_url
    if (url) {
      window.open(url, '_blank', 'noopener')
      setOpened(true)
    }
  }

  const copyUrl = async () => {
    const url = ticket?.novnc_url ?? ticket?.console_url
    if (!url) return
    await navigator.clipboard.writeText(url).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(3px)' }}
        onClick={!fullscreen ? onClose : undefined}
      />

      {/* Modal */}
      <div
        className={clsx(
          'fixed z-50 flex flex-col',
          fullscreen
            ? 'inset-4 rounded-2xl'
            : 'inset-x-4 top-8 bottom-8 mx-auto rounded-2xl'
        )}
        style={{
          maxWidth: fullscreen ? undefined : '1000px',
          backgroundColor: '#0f0f1a',
          border: '1px solid #2a2a4a',
          boxShadow: '0 25px 60px rgba(0,0,0,0.7)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3 flex-shrink-0"
          style={{ borderBottom: '1px solid #2a2a4a' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Monitor size={16} className="text-harmony-400 flex-shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-white text-sm">Console</h2>
                <span className={clsx(
                  'text-[11px] font-mono px-1.5 py-0.5 rounded',
                  vm.type === 'qemu' ? 'bg-blue-900/50 text-blue-300' : 'bg-harmony-900/50 text-harmony-300'
                )}>
                  {vm.type === 'qemu' ? 'noVNC' : 'VNC'}
                </span>
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                {vm.name} <span className="text-gray-600">·</span> #{vm.vmid}
                <span className="text-gray-600"> · </span>{vm.node}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {/* Raccourcis */}
            <button
              onClick={() => setShowShortcuts(v => !v)}
              title="Raccourcis clavier"
              className={clsx(
                'p-1.5 rounded-lg transition-colors',
                showShortcuts ? 'text-harmony-400 bg-harmony-900/20' : 'text-gray-500 hover:text-gray-300 hover:bg-[#1a1a2e]'
              )}
            >
              <Keyboard size={14} />
            </button>

            {/* Copier URL */}
            <button
              onClick={copyUrl}
              title="Copier l'URL console"
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-[#1a1a2e]"
            >
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            </button>

            {/* Ouvrir dans nouvel onglet */}
            <button
              onClick={openExternal}
              title="Ouvrir dans un nouvel onglet"
              className="p-1.5 rounded-lg text-gray-500 hover:text-harmony-400 hover:bg-[#1a1a2e]"
            >
              <ExternalLink size={14} />
            </button>

            {/* Refresh ticket */}
            <button
              onClick={() => fetchTicket(false)}
              title="Regénérer le ticket"
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-[#1a1a2e]"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>

            {/* Plein écran */}
            <button
              onClick={() => setFullscreen(v => !v)}
              title={fullscreen ? 'Réduire' : 'Plein écran'}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-[#1a1a2e]"
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-[#1a1a2e]"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Raccourcis panel */}
        {showShortcuts && (
          <div
            className="flex items-center gap-4 px-5 py-2 flex-wrap flex-shrink-0"
            style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#16162a' }}
          >
            <span className="text-[11px] text-gray-500 font-medium">Raccourcis :</span>
            {SHORTCUTS.map(s => (
              <span key={s.keys} className="flex items-center gap-1.5 text-[11px]">
                <kbd className="px-1.5 py-0.5 rounded text-gray-300 font-mono"
                     style={{ backgroundColor: '#2a2a4a', border: '1px solid #3a3a5a' }}>
                  {s.keys}
                </kbd>
                <span className="text-gray-500">{s.label}</span>
              </span>
            ))}
          </div>
        )}

        {/* Corps — iframe ou états */}
        <div className="flex-1 flex flex-col min-h-0 p-4 gap-3">

          {/* Erreur démo */}
          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs flex-shrink-0"
                 style={{ backgroundColor: 'rgba(120,53,15,0.3)', border: '1px solid #92400e' }}>
              <AlertTriangle size={13} className="text-yellow-400 flex-shrink-0" />
              <span className="text-yellow-300">{error}</span>
            </div>
          )}

          {loading ? (
            <div className="flex-1 flex items-center justify-center gap-3 text-gray-500">
              <Loader2 size={20} className="animate-spin text-harmony-400" />
              <span className="text-sm">Création du ticket console…</span>
            </div>
          ) : ticket ? (
            <>
              {/* Console noVNC intégrée (iframe) — le copier-coller fonctionne via le panneau de la page noVNC */}
              {(ticket.novnc_url && ticket.ticket !== 'DEMO_TICKET') ? (
                <iframe
                  title="Console noVNC"
                  src={ticket.novnc_url}
                  className="flex-1 w-full rounded-xl"
                  style={{ backgroundColor: '#000', border: '1px solid #2a2a4a', minHeight: 320 }}
                  allow="clipboard-read; clipboard-write; fullscreen"
                />
              ) : (
                <div
                  className="flex-1 flex flex-col items-center justify-center gap-4 rounded-xl"
                  style={{ backgroundColor: '#0a0a14', border: '1px solid #2a2a4a' }}
                >
                  <Monitor size={48} className="text-gray-600" />
                  <p className="text-xs text-gray-500 text-center max-w-xs">
                    {ticket.ticket === 'DEMO_TICKET'
                      ? 'Mode démo — aucun cluster connecté. La console live nécessite un Proxmox accessible.'
                      : 'Ticket généré — ouvrez la console dans un onglet.'}
                  </p>
                  <button
                    onClick={openExternal}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white transition-colors"
                    style={{ backgroundColor: '#6366f1' }}
                  >
                    <ExternalLink size={14} /> Ouvrir dans un onglet
                  </button>
                </div>
              )}

              {/* Infos de connexion */}
              <div className="grid grid-cols-2 gap-3 flex-shrink-0 sm:grid-cols-4">
                {[
                  { label: 'Hôte PVE',  value: ticket.host },
                  { label: 'Port VNC',  value: String(ticket.port) },
                  { label: 'Noeud',     value: ticket.node },
                  { label: 'VMID',      value: String(ticket.vmid) },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded-lg px-3 py-2"
                       style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                    <p className="text-[10px] text-gray-500 mb-0.5">{label}</p>
                    <p className="text-xs font-mono text-gray-300 truncate">{value}</p>
                  </div>
                ))}
              </div>

              <p className="text-xs text-gray-600 flex-shrink-0">
                Le ticket expire dans ~2 minutes. Cliquez sur
                <RefreshCw size={10} className="inline mx-1" />
                pour en générer un nouveau.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </>,
    document.body
  )
}
