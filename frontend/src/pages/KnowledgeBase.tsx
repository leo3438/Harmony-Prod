import { useAppStore } from '../store/appStore'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useRef } from 'react'
import {
  BookOpen, Search, MessageSquare, FileText, Settings2,
  Sparkles, RefreshCw, Loader2, Trash2, ThumbsUp, Eye,
  ChevronDown, ChevronUp, Plus, X, AlertCircle, CheckCircle2,
} from 'lucide-react'
import clsx from 'clsx'
import {
  getKbConfig, saveKbConfig, syncKb, searchKb, chatKb,
  listKbArticles, generateArticle, deleteKbArticle, markHelpful, getKbStats, testKbLlm,
} from '../api/knowledgeBase'
import type { KbConfig, KbSearchResult, KbArticle, KbStats, ChatMessage } from '../api/knowledgeBase'

// ── Styles constants ──────────────────────────────────────────────────────────
const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const BG   = '#0f0f1a'

// ── Score bar component ───────────────────────────────────────────────────────
function ScoreBar({ score }: { score: number }) {
  const pct = Math.round(score * 100)
  const color = pct >= 70 ? '#34d399' : pct >= 40 ? '#f59e0b' : '#818cf8'
  return (
    <div className="flex items-center gap-2 flex-shrink-0">
      <div className="w-16 h-1.5 rounded-full bg-gray-800 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-[10px] text-gray-500">{pct}%</span>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
export default function KnowledgeBase() {
  const [activeTab, setActiveTab] = useState<'search' | 'chat' | 'articles' | 'config'>('search')

  const addToast = useAppStore(s => s.addToast)
  const [error, setError] = useState<string | null>(null)
  const [configLoaded, setConfigLoaded] = useState(false)

  // Stats
  const [stats, setStats] = useState<KbStats | null>(null)
  const [syncing, setSyncing] = useState(false)

  // Search tab
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<KbSearchResult[]>([])
  const [searchAnswer, setSearchAnswer] = useState<string | null>(null)
  const [searchBackend, setSearchBackend] = useState('')

  // Chat tab
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatSources, setChatSources] = useState<KbSearchResult[]>([])
  const [chatLoading, setChatLoading] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)

  // Articles tab
  const [articles, setArticles] = useState<KbArticle[]>([])
  const [articlesLoading, setArticlesLoading] = useState(false)
  const [generateTicketId, setGenerateTicketId] = useState('')
  const [generating, setGenerating] = useState(false)
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null)

  // Config tab
  const [config, setConfig] = useState<KbConfig>({
    llm_provider: 'none', claude_api_key: '', ollama_url: 'http://localhost:11434',
    ollama_model: 'llama3', embedding_backend: 'auto', tickets_indexed: 0,
  })
  const [configSaving, setConfigSaving] = useState(false)
  const [testingLlm, setTestingLlm] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)
  const [configSaved, setConfigSaved] = useState(false)

  // ── Load stats + config on mount ──────────────────────────────────────────────
  useEffect(() => {
    loadStats()
    getKbConfig().then(c => { setConfig(c); setConfigLoaded(true) }).catch(e => setError(errorMessage(e)))
    if (activeTab === 'articles') loadArticles()
  }, [])

  useEffect(() => {
    if (activeTab === 'articles') loadArticles()
  }, [activeTab])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatHistory])

  const loadStats = async () => {
    try {
      setStats(await getKbStats())
    } catch (e) {
      setStats(null)
      setError(errorMessage(e))
    }
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      const result = await syncKb()
      await loadStats()
      setStats(prev => prev ? { ...prev, tickets_indexed: result.indexed } : null)
    } catch (e) {
      addToast(`Synchronisation impossible : ${errorMessage(e)}`, 'error')
    } finally {
      setSyncing(false)
    }
  }

  // ── Search ─────────────────────────────────────────────────────────────────
  const handleSearch = async (q?: string) => {
    const searchQ = q ?? query
    if (!searchQ.trim()) return
    if (q) setQuery(q)
    setSearching(true)
    setSearchResults([])
    setSearchAnswer(null)
    try {
      const res = await searchKb(searchQ, 5)
      setSearchResults(res.results)
      setSearchAnswer(res.answer ?? null)
      setSearchBackend(res.backend)
    } catch (e) {
      addToast(`Recherche impossible : ${errorMessage(e)}`, 'error')
    } finally {
      setSearching(false)
    }
  }

  const QUICK_SUGGESTIONS = ['CPU élevé', 'VM ne démarre pas', 'Espace disque', 'Migration échouée', 'Réseau coupé']

  // ── Chat ───────────────────────────────────────────────────────────────────
  const handleChat = async () => {
    if (!chatInput.trim() || chatLoading) return
    const userMessage: ChatMessage = { role: 'user', content: chatInput }
    const newHistory = [...chatHistory, userMessage]
    setChatHistory(newHistory)
    setChatInput('')
    setChatLoading(true)
    try {
      const res = await chatKb(chatInput, chatHistory)
      const assistantMsg: ChatMessage = { role: 'assistant', content: res.answer }
      setChatHistory([...newHistory, assistantMsg])
      setChatSources(res.sources)
    } catch (e) {
      const errMsg: ChatMessage = { role: 'assistant', content: `Pas de réponse : ${errorMessage(e)}` }
      setChatHistory([...newHistory, errMsg])
    } finally {
      setChatLoading(false)
    }
  }

  // ── Articles ───────────────────────────────────────────────────────────────
  const loadArticles = async () => {
    setArticlesLoading(true)
    try {
      const data = await listKbArticles()
      setArticles(data)
    } catch (e) {
      setArticles([])
      setError(errorMessage(e))
    } finally {
      setArticlesLoading(false)
    }
  }

  const handleGenerate = async () => {
    if (!generateTicketId.trim()) return
    setGenerating(true)
    try {
      const article = await generateArticle(generateTicketId)
      setArticles(prev => [article, ...prev])
      setGenerateTicketId('')
    } catch (e) {
      addToast(`Article non généré : ${errorMessage(e)}`, 'error')
    } finally {
      setGenerating(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteKbArticle(id)
      setArticles(prev => prev.filter(a => a.id !== id))
    } catch (e) {
      addToast(`Article non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const handleHelpful = async (id: string) => {
    await markHelpful(id)
    setArticles(prev => prev.map(a => a.id === id ? { ...a, helpful: a.helpful + 1 } : a))
  }

  // ── Config ─────────────────────────────────────────────────────────────────
  const handleSaveConfig = async () => {
    setConfigSaving(true)
    setConfigSaved(false)
    try {
      await saveKbConfig(config)
      setConfigSaved(true)
      setTimeout(() => setConfigSaved(false), 3000)
      await loadStats()
    } catch (e) {
      addToast(`Configuration non enregistrée : ${errorMessage(e)}`, 'error')
    } finally {
      setConfigSaving(false)
    }
  }

  const handleTestLlm = async () => {
    setTestingLlm(true)
    setTestResult(null)
    await handleSaveConfig()
    try {
      const res = await testKbLlm()
      setTestResult({ success: res.success, message: res.message })
    } catch {
      setTestResult({ success: false, message: 'Erreur de connexion' })
    } finally {
      setTestingLlm(false)
    }
  }

  // ── Tabs ───────────────────────────────────────────────────────────────────
  const TABS = [
    { id: 'search',   label: 'Recherche',     icon: <Search size={13} /> },
    { id: 'chat',     label: 'Chatbot',        icon: <MessageSquare size={13} /> },
    { id: 'articles', label: 'Articles KB',    icon: <FileText size={13} /> },
    { id: 'config',   label: 'Configuration', icon: <Settings2 size={13} /> },
  ] as const

  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: BG }}>
      {/* ── Header ── */}
      <div className="flex-shrink-0 px-6 pt-5 pb-0" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <BookOpen size={20} className="text-violet-400" />
            <h1 className="text-xl font-bold text-white">Base de connaissances</h1>
            {stats && (
              <span className="text-xs px-2 py-0.5 rounded-full text-violet-300"
                style={{ backgroundColor: 'rgba(124,58,237,0.15)', border: '1px solid rgba(124,58,237,0.3)' }}>
                {stats.tickets_indexed} tickets indexés
              </span>
            )}
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-violet-400 hover:bg-violet-900/20 transition-colors disabled:opacity-50"
            style={{ border: '1px solid rgba(124,58,237,0.3)' }}
          >
            {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            Synchroniser
          </button>
        </div>

        <div className="flex gap-0 overflow-x-auto">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={clsx(
                'flex items-center gap-1.5 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap',
                activeTab === tab.id
                  ? 'border-violet-500 text-violet-400'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              )}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Tab content ── */}
      <div className="flex-1 overflow-auto p-6">
        <LoadError message={error} />

        {/* ─────────────────── SEARCH TAB ─────────────────── */}
        {activeTab === 'search' && (
          <div className="max-w-3xl mx-auto space-y-4">
            {/* Search bar */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Rechercher dans les tickets résolus…"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                className="flex-1 px-4 py-2.5 rounded-lg text-sm text-gray-200 placeholder-gray-600 outline-none"
                style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
              />
              <button
                onClick={() => handleSearch()}
                disabled={searching || !query.trim()}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors disabled:opacity-50"
              >
                {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                Chercher
              </button>
            </div>

            {/* Quick suggestions */}
            <div className="flex flex-wrap gap-2">
              {QUICK_SUGGESTIONS.map(s => (
                <button
                  key={s}
                  onClick={() => handleSearch(s)}
                  className="text-xs px-3 py-1 rounded-full text-gray-400 hover:text-violet-300 transition-colors"
                  style={{ border: '1px solid rgba(42,42,74,0.8)' }}
                >
                  {s}
                </button>
              ))}
            </div>

            {/* LLM answer */}
            {searchAnswer && (
              <div className="rounded-xl p-4 space-y-2"
                style={{ background: 'linear-gradient(135deg, rgba(124,58,237,0.1), rgba(99,102,241,0.1))', border: '1px solid rgba(124,58,237,0.3)' }}>
                <div className="flex items-center gap-2">
                  <Sparkles size={14} className="text-violet-400" />
                  <span className="text-xs font-semibold text-violet-300 uppercase tracking-wide">Réponse synthétisée</span>
                </div>
                <p className="text-sm text-gray-200 leading-relaxed whitespace-pre-wrap">{searchAnswer}</p>
              </div>
            )}

            {/* Results */}
            {searching && (
              <div className="flex items-center justify-center py-12 gap-2 text-gray-500">
                <Loader2 size={18} className="animate-spin text-violet-400" />
                <span className="text-sm">Recherche en cours…</span>
              </div>
            )}

            {!searching && searchResults.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-3">
                  <span>{searchResults.length} résultat(s)</span>
                  <span>Backend : {searchBackend}</span>
                </div>
                {searchResults.map(r => (
                  <div key={r.id} className="rounded-xl p-4 hover:bg-white/2 transition-colors" style={CARD}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <span className="text-sm font-medium text-gray-200">
                        {String(r.metadata?.title ?? r.id)}
                      </span>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full text-violet-300"
                          style={{ backgroundColor: 'rgba(124,58,237,0.15)' }}>
                          {r.source}
                        </span>
                        <ScoreBar score={r.score} />
                      </div>
                    </div>
                    <p className="text-xs text-gray-500 leading-relaxed line-clamp-3">{r.content}</p>
                  </div>
                ))}
              </div>
            )}

            {!searching && query && searchResults.length === 0 && (
              <div className="rounded-xl p-10 text-center" style={CARD}>
                <Search size={32} className="text-gray-700 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucun résultat trouvé pour <strong>"{query}"</strong></p>
                <p className="text-xs text-gray-600 mt-1">Essayez de synchroniser la KB ou modifiez votre requête.</p>
              </div>
            )}
          </div>
        )}

        {/* ─────────────────── CHAT TAB ─────────────────── */}
        {activeTab === 'chat' && (
          <div className="max-w-3xl mx-auto flex flex-col h-full" style={{ minHeight: '500px' }}>
            {/* Config banner if no LLM */}
            {stats?.llm_provider === 'none' && (
              <div className="flex items-start gap-2 rounded-lg p-3 mb-4 text-xs text-amber-300"
                style={{ backgroundColor: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.2)' }}>
                <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                Configurez un LLM pour des réponses générées automatiquement. En attendant, les tickets similaires sont affichés.
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-auto space-y-4 mb-4 pr-1" style={{ minHeight: '300px' }}>
              {chatHistory.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                  <MessageSquare size={36} className="text-gray-700" />
                  <p className="text-sm text-gray-400 max-w-xs">
                    Je peux répondre à vos questions sur l'infrastructure à partir des tickets résolus.
                  </p>
                </div>
              ) : (
                chatHistory.map((msg, i) => (
                  <div
                    key={i}
                    className={clsx('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}
                  >
                    <div
                      className={clsx(
                        'max-w-[75%] rounded-xl px-4 py-3 text-sm leading-relaxed',
                        msg.role === 'user'
                          ? 'text-white'
                          : 'text-gray-200'
                      )}
                      style={msg.role === 'user'
                        ? { backgroundColor: 'rgba(99,102,241,0.3)', border: '1px solid rgba(99,102,241,0.4)' }
                        : CARD
                      }
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      {/* Sources for assistant messages */}
                      {msg.role === 'assistant' && i === chatHistory.length - 1 && chatSources.length > 0 && (
                        <div className="mt-3 pt-2 border-t border-gray-700/50 space-y-1">
                          <p className="text-[10px] text-gray-500 uppercase tracking-wide mb-1">Sources</p>
                          {chatSources.slice(0, 3).map(s => (
                            <div key={s.id} className="text-[11px] text-violet-400 truncate">
                              {String(s.metadata?.title ?? s.id)} — {Math.round(s.score * 100)}%
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex justify-start">
                  <div className="rounded-xl px-4 py-3" style={CARD}>
                    <Loader2 size={14} className="animate-spin text-violet-400" />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Input + actions */}
            <div className="flex-shrink-0">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Posez votre question…"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleChat()}
                  className="flex-1 px-4 py-2.5 rounded-lg text-sm text-gray-200 placeholder-gray-600 outline-none"
                  style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
                />
                <button
                  onClick={handleChat}
                  disabled={chatLoading || !chatInput.trim()}
                  className="px-4 py-2.5 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors disabled:opacity-50"
                >
                  Envoyer
                </button>
              </div>
              {chatHistory.length > 0 && (
                <button
                  onClick={() => { setChatHistory([]); setChatSources([]) }}
                  className="mt-2 text-xs text-gray-600 hover:text-gray-400 transition-colors"
                >
                  Vider la conversation
                </button>
              )}
            </div>
          </div>
        )}

        {/* ─────────────────── ARTICLES TAB ─────────────────── */}
        {activeTab === 'articles' && (
          <div className="max-w-4xl mx-auto space-y-4">
            {/* Generate from ticket */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="ID ticket Zammad (ex: 42)"
                value={generateTicketId}
                onChange={e => setGenerateTicketId(e.target.value)}
                className="flex-1 max-w-xs px-3 py-2 rounded-lg text-sm text-gray-200 placeholder-gray-600 outline-none"
                style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
              />
              <button
                onClick={handleGenerate}
                disabled={generating || !generateTicketId.trim()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-violet-400 hover:bg-violet-900/20 transition-colors disabled:opacity-50"
                style={{ border: '1px solid rgba(124,58,237,0.3)' }}
              >
                {generating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                Générer depuis ticket
              </button>
            </div>

            {articlesLoading ? (
              <div className="flex items-center justify-center py-12 gap-2 text-gray-500">
                <Loader2 size={18} className="animate-spin text-violet-400" />
              </div>
            ) : articles.length === 0 ? (
              <div className="rounded-xl p-10 text-center" style={CARD}>
                <FileText size={32} className="text-gray-700 mx-auto mb-3" />
                <p className="text-sm text-gray-400">Aucun article KB</p>
                <p className="text-xs text-gray-600 mt-1">Générez des articles depuis des tickets Zammad ou synchronisez.</p>
              </div>
            ) : (
              <div className="grid gap-3">
                {articles.map(article => {
                  const expanded = expandedArticle === article.id
                  return (
                    <div key={article.id} className="rounded-xl p-4" style={CARD}>
                      {/* Header */}
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-semibold text-gray-200 mb-1">{article.title}</h3>
                          {article.tags && (
                            <div className="flex flex-wrap gap-1">
                              {article.tags.split(',').filter(Boolean).map(tag => (
                                <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded-full text-violet-300"
                                  style={{ backgroundColor: 'rgba(124,58,237,0.12)' }}>
                                  {tag.trim()}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => handleHelpful(article.id)}
                            className="flex items-center gap-1 text-xs text-gray-500 hover:text-emerald-400 transition-colors"
                          >
                            <ThumbsUp size={12} /> {article.helpful}
                          </button>
                          <span className="flex items-center gap-1 text-xs text-gray-600">
                            <Eye size={12} /> {article.views}
                          </span>
                          <button
                            onClick={() => handleDelete(article.id)}
                            className="p-1 text-gray-600 hover:text-red-400 transition-colors"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Problem */}
                      <div className="mb-2">
                        <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Problème</p>
                        <p className="text-xs text-gray-400 line-clamp-2">{article.problem}</p>
                      </div>

                      {/* Solution */}
                      <div>
                        <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Solution</p>
                        <p className={clsx('text-xs text-gray-300 leading-relaxed whitespace-pre-wrap', !expanded && 'line-clamp-3')}>
                          {article.solution}
                        </p>
                        {article.solution && article.solution.length > 200 && (
                          <button
                            onClick={() => setExpandedArticle(expanded ? null : article.id)}
                            className="mt-1 text-[11px] text-violet-400 hover:text-violet-300 flex items-center gap-1"
                          >
                            {expanded ? <><ChevronUp size={11} /> Voir moins</> : <><ChevronDown size={11} /> Voir plus</>}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ─────────────────── CONFIG TAB ─────────────────── */}
        {activeTab === 'config' && (
          <div className="max-w-lg mx-auto space-y-6">

            {/* Embedding backend info */}
            <div className="rounded-xl p-5" style={CARD}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Moteur d'embeddings</h2>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-violet-400" />
                <span className="text-sm text-gray-200">Backend actif</span>
                <span className="text-xs text-violet-300 font-mono ml-auto">{stats?.backend ?? 'chargement…'}</span>
              </div>
              <p className="text-xs text-gray-600 mt-2">
                sentence-transformers (all-MiniLM-L6-v2) si disponible, sinon BM25 textuel.
              </p>
            </div>

            {/* LLM config */}
            <div className="rounded-xl p-5 space-y-4" style={CARD}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">LLM pour la synthèse</h2>

              {/* Provider select */}
              <div>
                <label className="text-xs text-gray-400 block mb-1.5">Fournisseur</label>
                <select
                  value={config.llm_provider}
                  onChange={e => setConfig(p => ({ ...p, llm_provider: e.target.value as KbConfig['llm_provider'] }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                  style={{ backgroundColor: BG, border: '1px solid #2a2a4a' }}
                >
                  <option value="none">Aucun — afficher les tickets uniquement</option>
                  <option value="claude">Claude API (Anthropic)</option>
                  <option value="ollama">Ollama (local)</option>
                </select>
              </div>

              {/* Claude API key */}
              {config.llm_provider === 'claude' && (
                <div>
                  <label className="text-xs text-gray-400 block mb-1.5">
                    Clé API Anthropic —{' '}
                    <a href="https://console.anthropic.com" target="_blank" rel="noopener noreferrer"
                      className="text-violet-400 hover:underline">console.anthropic.com</a>
                  </label>
                  <input
                    type="password"
                    placeholder="sk-ant-…"
                    value={config.claude_api_key}
                    onChange={e => setConfig(p => ({ ...p, claude_api_key: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: BG, border: '1px solid #2a2a4a' }}
                  />
                </div>
              )}

              {/* Ollama config */}
              {config.llm_provider === 'ollama' && (
                <>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1.5">URL Ollama</label>
                    <input
                      type="text"
                      value={config.ollama_url}
                      onChange={e => setConfig(p => ({ ...p, ollama_url: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                      style={{ backgroundColor: BG, border: '1px solid #2a2a4a' }}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1.5">Modèle</label>
                    <input
                      type="text"
                      value={config.ollama_model}
                      onChange={e => setConfig(p => ({ ...p, ollama_model: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                      style={{ backgroundColor: BG, border: '1px solid #2a2a4a' }}
                    />
                  </div>
                </>
              )}

              {/* Test LLM button */}
              {config.llm_provider !== 'none' && (
                <button
                  onClick={handleTestLlm}
                  disabled={testingLlm || !configLoaded}
                  className="flex items-center gap-1.5 text-sm text-violet-400 hover:text-violet-300 transition-colors disabled:opacity-50"
                >
                  {testingLlm ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  Tester la connexion LLM
                </button>
              )}

              {/* Test result */}
              {testResult && (
                <div className={clsx(
                  'flex items-start gap-2 rounded-lg p-3 text-xs',
                  testResult.success
                    ? 'text-emerald-300'
                    : 'text-red-300'
                )}
                  style={{
                    backgroundColor: testResult.success
                      ? 'rgba(52,211,153,0.08)'
                      : 'rgba(248,113,113,0.08)',
                    border: `1px solid ${testResult.success ? 'rgba(52,211,153,0.2)' : 'rgba(248,113,113,0.2)'}`,
                  }}
                >
                  {testResult.success ? <CheckCircle2 size={13} /> : <X size={13} />}
                  {testResult.message}
                </div>
              )}
            </div>

            {/* Sync section */}
            <div className="rounded-xl p-5 space-y-3" style={CARD}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Synchronisation Zammad</h2>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-400">Dernière sync</span>
                <span className="text-gray-300 font-mono text-xs">
                  {stats?.last_sync_at
                    ? new Date(stats.last_sync_at).toLocaleString('fr-FR')
                    : 'Jamais'}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-400">Tickets indexés</span>
                <span className="text-gray-300 font-mono">{stats?.tickets_indexed ?? 0}</span>
              </div>
              <button
                onClick={handleSync}
                disabled={syncing}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-violet-400 hover:bg-violet-900/20 transition-colors disabled:opacity-50"
                style={{ border: '1px solid rgba(124,58,237,0.3)' }}
              >
                {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                Synchroniser maintenant
              </button>
              <p className="text-xs text-gray-600">Seuls les tickets fermés/résolus sont indexés.</p>
            </div>

            {/* Save button */}
            <button
              onClick={handleSaveConfig}
              disabled={configSaving || !configLoaded}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors disabled:opacity-50"
            >
              {configSaving ? <Loader2 size={14} className="animate-spin" /> : null}
              {configSaved ? 'Configuration sauvegardée !' : 'Sauvegarder'}
            </button>
          </div>
        )}

      </div>
    </div>
  )
}
