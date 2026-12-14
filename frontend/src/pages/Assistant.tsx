import { useState, useRef, useEffect, useCallback } from 'react'
import { Bot, Send, Trash2, Zap } from '../components/ui/icon'
import { chatAssistant, getAssistantContext } from '../api/assistant'
import type { ChatMessage, AssistantContext } from '../api/assistant'
import { errorMessage } from '../api/errors'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT_STYLE = { backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }

const QUICK_PROMPTS = [
  'État du cluster',
  'Alertes actives',
  'Performances CPU',
  'Mémoire disponible',
  'Migrations possibles',
  'Dernière sauvegarde',
]

const WELCOME: ChatMessage = {
  role: 'assistant',
  content: 'Bonjour ! Je suis votre assistant Harmony. Comment puis-je vous aider ?',
}

export default function Assistant() {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [ctx, setCtx] = useState<AssistantContext | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    getAssistantContext().then(setCtx).catch(() => {})
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const providerLabel = useCallback((): string => {
    // We don't have direct provider info here — use ctx as proxy
    if (ctx && ctx.cluster_count > 0) return 'Connecté'
    return 'Aucun cluster'
  }, [ctx])

  const sendMessage = useCallback(async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || loading) return

    const userMsg: ChatMessage = { role: 'user', content: trimmed }
    setMessages(prev => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const history = [...messages, userMsg].slice(-6)
      const res = await chatAssistant(trimmed, history)
      setMessages(prev => [...prev, { role: 'assistant', content: res.answer }])
    } catch (e) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `Pas de réponse : ${errorMessage(e)}`,
      }])
    } finally {
      setLoading(false)
    }
  }, [loading, messages])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(input)
    }
  }

  const clearConversation = () => {
    setMessages([WELCOME])
  }

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <Bot size={20} className="text-harmony-400" />
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Assistant IA</h1>
        <span
          className="ml-2 px-2 py-0.5 rounded-full text-xs font-medium"
          style={{ backgroundColor: 'var(--hov)', color: 'var(--acc)', border: '1px solid var(--line)' }}
        >
          <Zap size={10} className="inline mr-1" />
          {providerLabel()}
        </span>
        <button
          onClick={clearConversation}
          className="ml-auto flex items-center gap-1.5 text-xs text-gray-500 hover:text-red-400 transition-colors"
          title="Effacer la conversation"
        >
          <Trash2 size={14} />
          <span className="hidden sm:inline">Effacer</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left panel — Quick prompts */}
        <div
          className="hidden md:flex flex-col w-1/3 p-4 gap-3 overflow-y-auto"
          style={{ borderRight: '1px solid var(--line)' }}
        >
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
            Raccourcis
          </p>
          <div className="grid grid-cols-1 gap-2">
            {QUICK_PROMPTS.map(prompt => (
              <button
                key={prompt}
                onClick={() => sendMessage(prompt)}
                disabled={loading}
                className="text-left px-3 py-2.5 rounded-lg text-sm text-gray-300 hover:text-white transition-colors disabled:opacity-40"
                style={CARD}
              >
                {prompt}
              </button>
            ))}
          </div>
          {ctx && (
            <div className="mt-auto pt-4" style={{ borderTop: '1px solid var(--line)' }}>
              <p className="text-xs text-gray-500 mb-2">Contexte infra</p>
              <div className="space-y-1 text-xs text-gray-400">
                <div className="flex justify-between">
                  <span>Clusters</span>
                  <span className="text-white">{ctx.cluster_count}</span>
                </div>
                <div className="flex justify-between">
                  <span>Nœuds</span>
                  <span className="text-white">{ctx.node_count}</span>
                </div>
                <div className="flex justify-between">
                  <span>VMs / LXCs</span>
                  <span className="text-white">{ctx.vm_count}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right panel — Chat */}
        <div className="flex flex-col flex-1 overflow-hidden">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-harmony-500/20 flex items-center justify-center flex-shrink-0 mr-2 mt-0.5">
                    <Bot size={14} className="text-harmony-400" />
                  </div>
                )}
                <div
                  className="max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"
                  style={
                    msg.role === 'user'
                      ? { backgroundColor: 'var(--accT)', color: 'var(--ink)' }
                      : CARD
                  }
                >
                  <span style={{ color: msg.role === 'user' ? 'var(--ink)' : 'var(--ink2)' }}>
                    {msg.content}
                  </span>
                </div>
              </div>
            ))}

            {/* Typing indicator */}
            {loading && (
              <div className="flex justify-start">
                <div className="w-7 h-7 rounded-full bg-harmony-500/20 flex items-center justify-center flex-shrink-0 mr-2 mt-0.5">
                  <Bot size={14} className="text-harmony-400" />
                </div>
                <div
                  className="rounded-2xl px-4 py-3 flex items-center gap-1.5"
                  style={CARD}
                >
                  <span className="w-2 h-2 rounded-full bg-harmony-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 rounded-full bg-harmony-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 rounded-full bg-harmony-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input bar */}
          <div className="p-4" style={{ borderTop: '1px solid var(--line)' }}>
            <div
              className="flex items-end gap-2 rounded-xl px-3 py-2"
              style={INPUT_STYLE}
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Posez une question sur votre infrastructure… (Entrée pour envoyer)"
                rows={1}
                className="field-area flex-1 resize-none"
                style={{ maxHeight: '120px' }}
                onInput={e => {
                  const el = e.currentTarget
                  el.style.height = 'auto'
                  el.style.height = `${el.scrollHeight}px`
                }}
              />
              <button
                onClick={() => sendMessage(input)}
                disabled={loading || !input.trim()}
                className="flex-shrink-0 p-1.5 rounded-lg text-harmony-400 hover:text-harmony-300 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                <Send size={16} />
              </button>
            </div>
            <p className="text-xs text-gray-600 mt-1.5 text-center">
              Maj+Entrée pour sauter une ligne
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
