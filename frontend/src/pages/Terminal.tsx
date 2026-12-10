import { useState, useRef, useEffect, useCallback } from 'react'
import { TerminalSquare, Send, X, Wifi, WifiOff, Copy, ClipboardPaste, Check } from 'lucide-react'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

interface TerminalLine {
  id: number
  text: string
  type: 'output' | 'input' | 'info' | 'error'
}

// Par défaut : même origine que le frontend (le proxy Vite/prod relaie /api vers le backend).
const WS_BASE = import.meta.env.VITE_WS_BASE_URL
  ?? `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
const WS_URL = WS_BASE + '/api/terminal/ssh'

let lineId = 0
const nextId = () => ++lineId

export default function Terminal() {
  const [host,      setHost]      = useState('')
  const [port,      setPort]      = useState('22')
  const [username,  setUsername]  = useState('root')
  const [password,  setPassword]  = useState('')
  const [connected, setConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [lines,     setLines]     = useState<TerminalLine[]>([
    { id: nextId(), text: 'Harmony — Terminal SSH', type: 'info' },
    { id: nextId(), text: 'Entrez les informations de connexion et cliquez sur Connecter.', type: 'info' },
  ])
  const [input,     setInput]     = useState('')
  const [copied,    setCopied]    = useState(false)

  const wsRef      = useRef<WebSocket | null>(null)
  const outputRef  = useRef<HTMLDivElement>(null)
  const demoRef    = useRef(false)

  const addLine = useCallback((text: string, type: TerminalLine['type'] = 'output') => {
    setLines(prev => [...prev, { id: nextId(), text, type }])
  }, [])

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [lines])

  const connect = () => {
    if (!host.trim() || !username.trim()) return
    setConnecting(true)
    addLine(`Connexion à ${username}@${host}:${port}…`, 'info')

    try {
      const ws = new WebSocket(`${WS_URL}?host=${encodeURIComponent(host)}&port=${port}&username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`)

      ws.onopen = () => {
        setConnected(true)
        setConnecting(false)
        addLine(`Connecté à ${host}`, 'info')
      }

      ws.onmessage = (ev) => {
        const text = typeof ev.data === 'string' ? ev.data : String(ev.data)
        // Split multi-line messages
        for (const line of text.split('\n')) {
          if (line.trim()) addLine(line, 'output')
        }
      }

      ws.onerror = () => {
        addLine('Erreur WebSocket — vérifiez que le backend est en cours d\'exécution.', 'error')
        addLine('Mode démo activé (simulation locale).', 'info')
        setConnecting(false)
        demoRef.current = true
        // Demo: simulate a connection
        simulateDemo()
      }

      ws.onclose = () => {
        if (demoRef.current) return  // en mode démo, la fermeture du WS ne doit pas couper la session
        setConnected(false)
        addLine('Connexion fermée.', 'info')
      }

      wsRef.current = ws
    } catch {
      addLine('Impossible d\'ouvrir la connexion WebSocket.', 'error')
      setConnecting(false)
      simulateDemo()
    }
  }

  const simulateDemo = () => {
    setConnected(true)
    addLine(`[DEMO] Connexion simulée à ${username}@${host}`, 'info')
    addLine(`Linux pve-01 6.5.11-7-pve #1 SMP PREEMPT_DYNAMIC Proxmox 6.5.11-7 (2024-01-30)`, 'output')
    addLine(``, 'output')
    addLine(`root@pve-01:~#`, 'output')
  }

  const disconnect = () => {
    demoRef.current = false
    wsRef.current?.close()
    wsRef.current = null
    setConnected(false)
    addLine('Déconnecté.', 'info')
  }

  const sendCommand = () => {
    if (!input.trim()) return
    addLine(`$ ${input}`, 'input')

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(input + '\n')
    } else {
      // Demo mode: fake responses
      const cmd = input.trim().toLowerCase()
      if (cmd === 'ls' || cmd === 'ls -la') {
        addLine('total 48', 'output')
        addLine('drwx------ 4 root root 4096 Jan 15 08:00 .', 'output')
        addLine('drwxr-xr-x 1 root root 4096 Jan 15 08:00 ..', 'output')
        addLine('-rw-r--r-- 1 root root  570 Jan 15 08:00 .bashrc', 'output')
      } else if (cmd === 'uptime') {
        addLine(' 08:32:01 up 12 days, 14:20, 1 user,  load average: 1.24, 0.98, 0.85', 'output')
      } else if (cmd.startsWith('echo ')) {
        addLine(input.slice(5), 'output')
      } else if (cmd === 'hostname') {
        addLine('pve-01', 'output')
      } else if (cmd === 'whoami') {
        addLine('root', 'output')
      } else if (cmd === 'pwd') {
        addLine('/root', 'output')
      } else if (cmd === 'exit' || cmd === 'quit') {
        disconnect()
        return
      } else {
        addLine(`bash: ${input.split(' ')[0]}: command not found (mode démo)`, 'error')
      }
      addLine(`root@pve-01:~#`, 'output')
    }

    setInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') sendCommand()
  }

  // ── Copier / Coller ────────────────────────────────────────────────────────
  // Envoie un bloc multi-lignes au shell (exécution ligne par ligne, comme un vrai terminal).
  const pasteIntoTerminal = (raw: string) => {
    const text = raw.replace(/\r\n?/g, '\n')
    const cmds = text.split('\n')
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      cmds.forEach(l => { if (l.length) addLine(`$ ${l}`, 'input') })
      wsRef.current.send(text.endsWith('\n') ? text : text + '\n')   // le shell distant exécute chaque ligne
    } else {
      addLine(`# Collage de ${cmds.filter(c => c.trim()).length} commande(s) — connectez-vous en SSH pour exécuter`, 'info')
      cmds.forEach(l => { if (l.trim()) addLine(`$ ${l}`, 'input') })
    }
    setInput('')
  }

  // Paste clavier (Ctrl+V) : mono-ligne = comportement natif ; multi-lignes = exécution
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!text.includes('\n')) return  // une seule ligne : on laisse l'input gérer nativement
    e.preventDefault()
    pasteIntoTerminal(text)
  }

  // Bouton Coller : lit le presse-papier via l'API (utile si Ctrl+V est bloqué par le focus)
  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) return
      if (text.includes('\n')) pasteIntoTerminal(text)
      else setInput(prev => prev + text)
    } catch {
      addLine("Presse-papier inaccessible — autorisez l'accès dans le navigateur (cadenas → Presse-papiers).", 'error')
    }
  }

  // Bouton Copier : copie toute la sortie du terminal
  const copyOutput = async () => {
    try {
      await navigator.clipboard.writeText(lines.map(l => l.text).join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* ignore */ }
  }

  const lineColor: Record<TerminalLine['type'], string> = {
    output: '#e5e7eb',
    input:  '#818cf8',
    info:   '#6b7280',
    error:  '#f87171',
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <TerminalSquare size={20} style={{ color: '#818cf8' }} />
        <h1 className="text-lg font-semibold text-white">Terminal SSH</h1>
        <div className="ml-auto flex items-center gap-2">
          {connected
            ? <span className="flex items-center gap-1.5 text-xs text-emerald-400"><Wifi size={12} /> Connecté</span>
            : <span className="flex items-center gap-1.5 text-xs text-gray-500"><WifiOff size={12} /> Déconnecté</span>
          }
        </div>
      </div>

      <div className="flex flex-col flex-1 overflow-hidden p-4 gap-4">
        {/* Connection form */}
        {!connected && (
          <div className="card space-y-4 max-w-2xl">
            <h2 className="font-semibold text-white text-sm">Informations de connexion</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-gray-400 mb-1">Hôte / IP</label>
                <input
                  value={host} onChange={e => setHost(e.target.value)}
                  placeholder="192.168.1.10"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Port</label>
                <input
                  value={port} onChange={e => setPort(e.target.value)}
                  placeholder="22"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Utilisateur</label>
                <input
                  value={username} onChange={e => setUsername(e.target.value)}
                  placeholder="root"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                />
              </div>
            </div>
            <div className="flex gap-3 items-end">
              <div className="flex-1 max-w-xs">
                <label className="block text-xs text-gray-400 mb-1">Mot de passe</label>
                <input
                  type="password"
                  value={password} onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && !connecting && host && connect()}
                  placeholder="••••••••"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none"
                  style={INPUT}
                />
              </div>
              <button
                onClick={connect}
                disabled={connecting || !host.trim()}
                className="btn-primary flex items-center gap-2 text-sm disabled:opacity-40"
              >
                {connecting ? 'Connexion…' : 'Connecter'}
              </button>
            </div>
          </div>
        )}

        {/* Terminal output */}
        <div className="flex-1 flex flex-col rounded-xl overflow-hidden" style={{
          backgroundColor: '#020209',
          border: '1px solid #2a2a4a',
          fontFamily: 'ui-monospace, SFMono-Regular, "Cascadia Code", monospace',
        }}>
          {/* Titlebar */}
          <div className="flex items-center gap-2 px-4 py-2" style={{ borderBottom: '1px solid #1a1a2e', backgroundColor: '#0d0d18' }}>
            <div className="flex gap-1.5">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#ff5f57' }} />
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#febc2e' }} />
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#28c840' }} />
            </div>
            <span className="text-xs text-gray-500 ml-2">
              {connected ? `${username}@${host}` : 'terminal'}
            </span>
            <button onClick={copyOutput} title="Copier toute la sortie"
              className="ml-auto text-gray-600 hover:text-harmony-400 transition-colors flex items-center gap-1">
              {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span className="text-[10px]">{copied ? 'Copié' : 'Copier'}</span>
            </button>
            {connected && (
              <button onClick={disconnect} title="Déconnecter" className="text-gray-600 hover:text-red-400 transition-colors">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Lines */}
          <div ref={outputRef} className="flex-1 overflow-auto p-4 space-y-0.5">
            {lines.map(line => (
              <div key={line.id} className="text-xs leading-5 whitespace-pre-wrap break-all" style={{ color: lineColor[line.type] }}>
                {line.text || ' '}
              </div>
            ))}
          </div>

          {/* Input */}
          {connected && (
            <div className="flex items-center gap-2 px-4 py-3" style={{ borderTop: '1px solid #1a1a2e' }}>
              <span className="text-xs text-harmony-400 font-mono">$</span>
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                autoFocus
                placeholder="tapez ou collez une commande… (Ctrl+V supporte le multi-lignes)"
                className="flex-1 bg-transparent text-xs text-gray-200 focus:outline-none font-mono placeholder-gray-700"
              />
              <button onClick={pasteFromClipboard} title="Coller depuis le presse-papier"
                className="text-gray-500 hover:text-harmony-400 transition-colors">
                <ClipboardPaste size={14} />
              </button>
              <button onClick={sendCommand} title="Envoyer" className="text-gray-500 hover:text-harmony-400 transition-colors">
                <Send size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
