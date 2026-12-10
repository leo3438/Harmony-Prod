import { useState, useRef, useEffect, useCallback } from 'react'
import { Columns, X, Wifi, WifiOff, Send, TerminalSquare } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const WS_BASE = import.meta.env.VITE_WS_BASE_URL
  ?? `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
const WS_URL = WS_BASE + '/api/terminal/ssh'

const DEMO_NODES = ['pve01', 'pve02', 'pve03', 'pve04']

type LineType = 'output' | 'input' | 'info' | 'error'

interface TermLine {
  id: number
  text: string
  type: LineType
}

let globalLineId = 0
const nextLineId = () => ++globalLineId

const LINE_COLORS: Record<LineType, string> = {
  output: '#e5e7eb',
  input:  '#818cf8',
  info:   '#6b7280',
  error:  '#f87171',
}

// ── TerminalPane ───────────────────────────────────────────────────────────────

interface TerminalPaneProps {
  paneId: number
  nodes: string[]
  onClose: (id: number) => void
}

function TerminalPane({ paneId, nodes, onClose }: TerminalPaneProps) {
  const [selectedNode, setSelectedNode] = useState(nodes[0] ?? 'pve01')
  const [connected, setConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [input, setInput] = useState('')
  const [lines, setLines] = useState<TermLine[]>([
    { id: nextLineId(), text: `Pane ${paneId} — prêt`, type: 'info' },
  ])

  const wsRef = useRef<WebSocket | null>(null)
  const outputRef = useRef<HTMLDivElement>(null)

  const addLine = useCallback((text: string, type: LineType = 'output') => {
    setLines(prev => [...prev, { id: nextLineId(), text, type }])
  }, [])

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [lines])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [])

  const simulateDemo = useCallback(() => {
    setConnected(true)
    setConnecting(false)
    addLine(`[DEMO] Connexion simulée à root@${selectedNode}`, 'info')
    addLine(`Linux ${selectedNode} 6.5.11-7-pve #1 SMP PREEMPT_DYNAMIC Proxmox 6.5.11-7`, 'output')
    addLine(``, 'output')
    addLine(`root@${selectedNode}:~#`, 'output')
  }, [selectedNode, addLine])

  const connect = useCallback(() => {
    if (connecting || connected) return
    setConnecting(true)
    addLine(`Connexion à root@${selectedNode}…`, 'info')

    try {
      const ws = new WebSocket(
        `${WS_URL}?host=${encodeURIComponent(selectedNode)}&port=22&username=root&password=&pane=${paneId}`
      )

      ws.onopen = () => {
        setConnected(true)
        setConnecting(false)
        addLine(`Connecté à ${selectedNode}`, 'info')
      }

      ws.onmessage = (ev) => {
        const text = typeof ev.data === 'string' ? ev.data : String(ev.data)
        for (const line of text.split('\n')) {
          if (line.trim()) addLine(line, 'output')
        }
      }

      ws.onerror = () => {
        addLine('Erreur WebSocket — mode démo activé.', 'error')
        ws.close()
        simulateDemo()
      }

      ws.onclose = () => {
        if (connected) {
          setConnected(false)
          addLine('Connexion fermée.', 'info')
        }
      }

      wsRef.current = ws
    } catch {
      addLine('Impossible d\'ouvrir le WebSocket.', 'error')
      setConnecting(false)
      simulateDemo()
    }
  }, [connecting, connected, selectedNode, paneId, addLine, simulateDemo])

  const disconnect = useCallback(() => {
    wsRef.current?.close()
    wsRef.current = null
    setConnected(false)
    addLine('Déconnecté.', 'info')
  }, [addLine])

  const sendCommand = useCallback(() => {
    if (!input.trim()) return
    addLine(`$ ${input}`, 'input')

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(input + '\n')
    } else {
      // Demo responses
      const cmd = input.trim().toLowerCase()
      if (cmd === 'ls' || cmd === 'ls -la') {
        addLine('total 32', 'output')
        addLine('drwx------ 3 root root 4096 Jan 15 08:00 .', 'output')
        addLine('-rw-r--r-- 1 root root  570 Jan 15 08:00 .bashrc', 'output')
      } else if (cmd === 'uptime') {
        addLine(` ${new Date().toLocaleTimeString()} up 12 days,  1 user,  load average: 0.82, 0.74, 0.69`, 'output')
      } else if (cmd === 'hostname') {
        addLine(selectedNode, 'output')
      } else if (cmd === 'whoami') {
        addLine('root', 'output')
      } else if (cmd === 'pwd') {
        addLine('/root', 'output')
      } else if (cmd.startsWith('echo ')) {
        addLine(input.slice(5), 'output')
      } else if (cmd === 'exit' || cmd === 'quit') {
        disconnect()
        setInput('')
        return
      } else {
        addLine(`bash: ${input.split(' ')[0]}: command not found (mode démo)`, 'error')
      }
      addLine(`root@${selectedNode}:~#`, 'output')
    }
    setInput('')
  }, [input, addLine, selectedNode, disconnect])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') sendCommand()
  }

  // Coller multi-lignes : envoyé au shell ligne par ligne (comme un vrai terminal)
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!text.includes('\n')) return  // mono-ligne : paste natif
    e.preventDefault()
    const norm = text.replace(/\r\n?/g, '\n')
    norm.split('\n').forEach(l => { if (l.length) addLine(`$ ${l}`, 'input') })
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(norm.endsWith('\n') ? norm : norm + '\n')
    }
    setInput('')
  }

  const statusDot = connecting
    ? 'bg-yellow-400'
    : connected
    ? 'bg-emerald-400'
    : 'bg-red-500'

  return (
    <div className="flex flex-col rounded-xl overflow-hidden h-full" style={CARD}>
      {/* Pane header */}
      <div
        className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
        style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0d0d18' }}
      >
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot}`} />
        <select
          value={selectedNode}
          onChange={e => { setSelectedNode(e.target.value); if (connected) disconnect() }}
          disabled={connected || connecting}
          className="text-xs text-gray-300 bg-transparent focus:outline-none flex-1 cursor-pointer disabled:cursor-default"
        >
          {nodes.map(n => (
            <option key={n} value={n} style={{ backgroundColor: '#16162a' }}>{n}</option>
          ))}
        </select>
        {!connected && !connecting && (
          <button
            onClick={connect}
            className="text-xs px-2 py-0.5 rounded text-harmony-400 hover:text-harmony-300 transition-colors"
            style={{ border: '1px solid #2a2a4a' }}
          >
            <Wifi size={12} className="inline mr-1" />
            Connect
          </button>
        )}
        {(connected || connecting) && (
          <button
            onClick={disconnect}
            className="text-xs px-2 py-0.5 rounded text-gray-400 hover:text-red-400 transition-colors"
            style={{ border: '1px solid #2a2a4a' }}
          >
            <WifiOff size={12} className="inline mr-1" />
            Disco
          </button>
        )}
        <button
          onClick={() => onClose(paneId)}
          className="text-gray-600 hover:text-gray-300 transition-colors ml-1"
        >
          <X size={13} />
        </button>
      </div>

      {/* Terminal output */}
      <div
        ref={outputRef}
        className="flex-1 overflow-auto p-3 space-y-0.5"
        style={{ backgroundColor: '#020209', fontFamily: 'ui-monospace, SFMono-Regular, "Cascadia Code", monospace' }}
      >
        {lines.map(line => (
          <div
            key={line.id}
            className="text-xs leading-5 whitespace-pre-wrap break-all"
            style={{ color: LINE_COLORS[line.type] }}
          >
            {line.text || ' '}
          </div>
        ))}
      </div>

      {/* Input */}
      {connected && (
        <div
          className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
          style={{
            borderTop: '1px solid #1a1a2e',
            backgroundColor: '#020209',
            fontFamily: 'ui-monospace, SFMono-Regular, "Cascadia Code", monospace',
          }}
        >
          <span className="text-xs text-harmony-400">$</span>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="commande… (Ctrl+V multi-lignes)"
            className="flex-1 bg-transparent text-xs text-gray-200 focus:outline-none placeholder-gray-700"
          />
          <button onClick={sendCommand} className="text-gray-500 hover:text-harmony-400 transition-colors">
            <Send size={12} />
          </button>
        </div>
      )}
    </div>
  )
}

// ── Layout options ─────────────────────────────────────────────────────────────

type LayoutCount = 1 | 2 | 4

const LAYOUT_ICONS: { count: LayoutCount; label: string }[] = [
  { count: 1, label: '1' },
  { count: 2, label: '2' },
  { count: 4, label: '4' },
]

let paneIdCounter = 0
const newPaneId = () => ++paneIdCounter

// ── MultiTerminal page ─────────────────────────────────────────────────────────

export default function MultiTerminal() {
  const [layout, setLayout] = useState<LayoutCount>(2)
  const [paneIds, setPaneIds] = useState<number[]>(() => [newPaneId(), newPaneId()])

  const changeLayout = (count: LayoutCount) => {
    setLayout(count)
    setPaneIds(prev => {
      if (prev.length < count) {
        const add = count - prev.length
        return [...prev, ...Array.from({ length: add }, () => newPaneId())]
      }
      return prev.slice(0, count)
    })
  }

  const closePane = (id: number) => {
    setPaneIds(prev => {
      const next = prev.filter(p => p !== id)
      if (next.length === 0) return [newPaneId()]
      const newLayout = Math.min(layout, next.length) as LayoutCount
      setLayout(newLayout)
      return next
    })
  }

  const gridClass = layout === 1
    ? 'grid-cols-1'
    : layout === 2
    ? 'grid-cols-1 md:grid-cols-2'
    : 'grid-cols-1 md:grid-cols-2'

  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: '#0f0f1a' }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 flex-shrink-0" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <Columns size={20} className="text-harmony-400" />
        <h1 className="text-lg font-semibold text-white">Terminal Multi-Fenêtres</h1>

        {/* Layout selector */}
        <div className="ml-auto flex items-center gap-1">
          {LAYOUT_ICONS.map(({ count, label }) => (
            <button
              key={count}
              onClick={() => changeLayout(count)}
              className="px-3 py-1.5 rounded-lg text-xs transition-colors"
              style={layout === count ? { backgroundColor: '#4f46e5', color: '#fff' } : INPUT_STYLE as React.CSSProperties}
              title={`${count} panneau${count > 1 ? 'x' : ''}`}
            >
              <TerminalSquare size={12} className="inline mr-1" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Pane grid */}
      <div className={`flex-1 overflow-hidden p-3 grid ${gridClass} gap-3`} style={{ minHeight: 0 }}>
        {paneIds.map(id => (
          <TerminalPane
            key={id}
            paneId={id}
            nodes={DEMO_NODES}
            onClose={closePane}
          />
        ))}
      </div>
    </div>
  )
}
