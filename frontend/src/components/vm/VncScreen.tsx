import { useEffect, useRef, useState } from 'react'
import { ClipboardPaste, Keyboard, Maximize2, RefreshCw } from '../ui/icon'
import type RFB from '@novnc/novnc'
import { useAppStore } from '../../store/appStore'

const wsBase = () => import.meta.env.VITE_WS_BASE_URL ?? window.location.origin.replace(/^http/, 'ws')
const BUTTON = 'flex items-center gap-1.5 px-2 py-1 rounded-lg text-gray-400 hover:text-white hover:bg-[var(--hov)] disabled:opacity-40'

export interface VncTarget { clusterId: string; vmType: string; vmid: number; node: string }

/** Address of the console in its own tab */
export const consoleUrl = ({ clusterId, vmType, vmid, node }: VncTarget) =>
  `/console?${new URLSearchParams({ cluster: clusterId, type: vmType, vmid: String(vmid), node })}`

/** The screen of a VM. Protocol: see backend/harmony/api/console.py */
export function VncScreen({ clusterId, vmType, vmid, node }: VncTarget) {
  const addToast = useAppStore(s => s.addToast)
  const [status, setStatus] = useState<'connecting' | 'on' | 'off'>('connecting')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const vnc = useRef<RFB | null>(null)

  useEffect(() => {
    let left = false
    let ws: WebSocket | undefined
    let reason = ''
    const end = (message: string) => {
      vnc.current = null
      if (left) return
      setStatus('off')
      setError(reason || message)
    }
    setStatus('connecting')
    setError('')

    const start = async () => {
      const { default: Rfb } = await import('@novnc/novnc')
      if (left) return
      const path = [clusterId, 'vms', vmType, vmid].map(encodeURIComponent).join('/')
      const socket = ws = new WebSocket(`${wsBase()}/api/clusters/${path}/vncws?node=${encodeURIComponent(node)}`)
      socket.binaryType = 'arraybuffer'
      socket.onclose = () => end('Connexion au serveur Harmony perdue ou refusée.')
      socket.onmessage = ev => {
        const msg = JSON.parse(ev.data)
        if (msg.type !== 'ready') { reason = msg.message; return }
        // From here noVNC handles the socket
        let shown = false
        const rfb = new Rfb(screen.current!, socket, { credentials: { password: msg.password } })
        vnc.current = rfb
        rfb.scaleViewport = true
        rfb.addEventListener('connect', () => {
          if (left) return
          shown = true
          setStatus('on')
          rfb.focus()
        })
        rfb.addEventListener('securityfailure', () => { reason = 'Proxmox a refusé le mot de passe de la console.' })
        rfb.addEventListener('disconnect', () => end(shown
          ? 'Console déconnectée.'
          : "La console s'est fermée avant de s'afficher : la VM est peut-être arrêtée."))
        // What is copied in the VM
        rfb.addEventListener('clipboard', e => {
          const text = (e as CustomEvent<{ text: string }>).detail.text
          if (text) navigator.clipboard?.writeText(text).catch(() => {})
        })
      }
    }
    start().catch(() => end('La console ne se charge pas : rechargez la page.'))

    return () => {
      left = true
      if (vnc.current) vnc.current.disconnect()
      else ws?.close()
      vnc.current = null
    }
  }, [clusterId, vmType, vmid, node, attempt])

  const paste = async () => {
    try {
      vnc.current?.clipboardPasteFrom(await navigator.clipboard.readText())
      addToast('Presse-papier envoyé : faites Ctrl+V dans la VM', 'success')
    } catch {
      addToast("Le navigateur refuse l'accès au presse-papier (il faut l'autoriser, et être en HTTPS)", 'error')
    }
    vnc.current?.focus()
  }

  const on = status === 'on'
  return (
    <div ref={box} className="flex flex-col h-full min-h-0" style={{ backgroundColor: 'var(--side)' }}>
      <div className="flex items-center gap-1 flex-wrap px-3 py-1.5 text-xs flex-shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
        <span className={`w-2 h-2 rounded-full ${on ? 'bg-emerald-400' : status === 'off' ? 'bg-red-400' : 'bg-yellow-400'}`} />
        {error
          ? <span role="alert" className="text-yellow-300 mx-1">{error}</span>
          : <span className="text-gray-300 mx-1">{on ? 'Connecté' : 'Connexion à la console…'}</span>}
        <span className="flex-1" />
        <button onClick={paste} disabled={!on} className={BUTTON}><ClipboardPaste size={13} /> Coller</button>
        <button onClick={() => { vnc.current?.sendCtrlAltDel(); vnc.current?.focus() }} disabled={!on} className={BUTTON}><Keyboard size={13} /> Ctrl+Alt+Suppr</button>
        <button onClick={() => box.current?.requestFullscreen?.().catch(() => {})} className={BUTTON}><Maximize2 size={13} /> Plein écran</button>
        <button onClick={() => setAttempt(n => n + 1)} className={BUTTON}><RefreshCw size={13} /> Reconnecter</button>
      </div>
      <div ref={screen} className="flex-1 min-h-0 overflow-hidden bg-black" />
    </div>
  )
}
