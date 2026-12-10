import { useEffect, useId, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useAppStore } from '../../store/appStore'

// Same origin as the page: the session cookie is only sent there
const wsUrl = () =>
  (import.meta.env.VITE_WS_BASE_URL ?? window.location.origin.replace(/^http/, 'ws')) + '/api/terminal/ssh'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }
const FIELD = 'text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none min-w-0'

type Status = 'off' | 'connecting' | 'on'

/** A real SSH terminal. Protocol: see backend/harmony/api/terminal.py */
export function SshTerminal() {
  const clusters = useAppStore(s => s.clusters)
  const hostsId = useId()
  const [host, setHost] = useState('')
  const [port, setPort] = useState('22')
  const [username, setUsername] = useState('root')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<Status>('off')
  const [error, setError] = useState('')

  const box = useRef<HTMLDivElement>(null)
  const term = useRef<XTerm | null>(null)
  const socket = useRef<WebSocket | null>(null)

  useEffect(() => {
    const xterm = new XTerm({
      fontSize: 13, cursorBlink: true, scrollback: 5000,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", monospace',
      theme: { background: '#020209' },
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    xterm.open(box.current!)

    const send = (msg: object) => {
      if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(msg))
    }
    xterm.onData(data => send({ type: 'input', data }))
    xterm.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }))
    // Let the browser handle Ctrl+V, and Ctrl+C when some text is selected
    xterm.attachCustomKeyEventHandler(e =>
      !(e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'v' || (e.key === 'c' && xterm.hasSelection()))))

    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(box.current!)
    term.current = xterm
    return () => {
      observer.disconnect()
      socket.current?.close()
      socket.current = null
      xterm.dispose()
    }
  }, [])

  const disconnect = () => {
    socket.current?.close()
    socket.current = null
    setStatus('off')
  }

  const connect = (e: React.FormEvent) => {
    e.preventDefault()
    const xterm = term.current!
    const credentials = { host, port: Number(port), username, password }
    const ws = new WebSocket(wsUrl())
    socket.current = ws
    setStatus('connecting')
    setError('')
    setPassword('')
    let ended = ''

    ws.onopen = () => {
      xterm.reset()
      // Sent here, never in the address: servers write addresses in their logs
      ws.send(JSON.stringify({ ...credentials, cols: xterm.cols, rows: xterm.rows }))
    }
    ws.onmessage = ev => {
      // A socket left behind must not write in the next session
      if (socket.current !== ws) return
      const msg = JSON.parse(ev.data)
      if (msg.type === 'output') xterm.write(msg.data)
      else if (msg.type === 'connected') { setStatus('on'); xterm.focus() }
      else if (msg.type === 'closed') ended = 'Session terminée.'
      else if (msg.type === 'error') ended = msg.message
    }
    ws.onclose = () => {
      if (socket.current !== ws) return
      socket.current = null
      setStatus('off')
      setError(ended || 'Connexion au serveur Harmony perdue ou refusée.')
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a', backgroundColor: '#020209' }}>
      <div className="flex-shrink-0 p-2" style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0d0d18' }}>
        {status === 'off' ? (
          <form onSubmit={connect} className="flex flex-wrap gap-2" autoComplete="off">
            <input value={host} onChange={e => setHost(e.target.value.trim())} placeholder="Hôte ou IP" aria-label="Hôte" list={hostsId} className={`${FIELD} flex-1`} style={INPUT} />
            <datalist id={hostsId}>{clusters.map(c => <option key={c.id} value={c.host}>{c.name}</option>)}</datalist>
            <input value={port} onChange={e => setPort(e.target.value.trim())} aria-label="Port" className={`${FIELD} w-20`} style={INPUT} />
            <input value={username} onChange={e => setUsername(e.target.value.trim())} placeholder="Utilisateur" aria-label="Utilisateur" className={`${FIELD} w-28`} style={INPUT} />
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Mot de passe" aria-label="Mot de passe" autoComplete="off" className={`${FIELD} flex-1`} style={INPUT} />
            <button type="submit" disabled={!host || !username || !/^\d+$/.test(port)} className="btn-primary text-sm disabled:opacity-40">Connecter</button>
          </form>
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${status === 'on' ? 'bg-emerald-400' : 'bg-yellow-400'}`} />
            <span className="text-gray-300">{status === 'on' ? `${username}@${host}` : `Connexion à ${host}…`}</span>
            <button onClick={disconnect} className="ml-auto text-gray-400 hover:text-red-400">Déconnecter</button>
          </div>
        )}
        {error && <p className="text-xs text-yellow-300 mt-2" role="alert">{error}</p>}
      </div>
      <div className="flex-1 min-h-0 p-2">
        <div ref={box} className="h-full overflow-hidden" />
      </div>
    </div>
  )
}
