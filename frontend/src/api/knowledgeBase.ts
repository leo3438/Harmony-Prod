import api from './client'

export interface KbConfig {
  llm_provider: 'none' | 'claude' | 'ollama'
  claude_api_key: string
  ollama_url: string
  ollama_model: string
  embedding_backend: string
  last_sync_at?: string
  tickets_indexed: number
}

export interface KbSearchResult {
  id: string
  content: string
  score: number
  source: string
  metadata: Record<string, unknown>
}

export interface KbSearchResponse {
  results: KbSearchResult[]
  answer?: string
  backend: string
}

export interface KbArticle {
  id: string
  ticket_id?: string
  title: string
  problem: string
  solution: string
  tags: string
  views: number
  helpful: number
  created_at: string
}

export interface KbStats {
  tickets_indexed: number
  articles_count: number
  last_sync_at?: string
  backend: string
  llm_provider: string
}

export interface ChatMessage { role: 'user' | 'assistant'; content: string }

export const getKbConfig = (): Promise<KbConfig> =>
  api.get('/kb/config').then(r => r.data).catch(() => ({
    llm_provider: 'none' as const,
    claude_api_key: '',
    ollama_url: 'http://localhost:11434',
    ollama_model: 'llama3',
    embedding_backend: 'auto',
    tickets_indexed: 0,
  }))

export const saveKbConfig = (cfg: Partial<KbConfig>): Promise<void> =>
  api.put('/kb/config', cfg).then(() => undefined)

export const testKbLlm = (): Promise<{ success: boolean; message: string; provider: string }> =>
  api.post('/kb/test-llm').then(r => r.data).catch(e => ({
    success: false,
    message: String(e),
    provider: 'unknown',
  }))

export const syncKb = (): Promise<{ indexed: number; duration_ms: number }> =>
  api.post('/kb/sync').then(r => r.data)

export const searchKb = (q: string, topK = 5): Promise<KbSearchResponse> =>
  api.get('/kb/search', { params: { q, top_k: topK } }).then(r => r.data).catch(() => ({
    results: DEMO_RESULTS,
    answer: undefined,
    backend: 'demo',
  }))

export const chatKb = (
  message: string,
  history: ChatMessage[],
): Promise<{ answer: string; sources: KbSearchResult[] }> =>
  api.post('/kb/chat', { message, history }).then(r => r.data).catch(() => ({
    answer: 'Mode démo — configurez Zammad et un LLM pour des réponses réelles.',
    sources: DEMO_RESULTS.slice(0, 2),
  }))

export const listKbArticles = (): Promise<KbArticle[]> =>
  api.get('/kb/articles').then(r => r.data).catch(() => DEMO_ARTICLES)

export const generateArticle = (ticketId: string): Promise<KbArticle> =>
  api.post(`/kb/articles/generate/${ticketId}`).then(r => r.data)

export const deleteKbArticle = (id: string): Promise<void> =>
  api.delete(`/kb/articles/${id}`).then(() => undefined)

export const markHelpful = (id: string): Promise<void> =>
  api.post(`/kb/articles/${id}/helpful`).then(() => undefined)

export const getKbStats = (): Promise<KbStats> =>
  api.get('/kb/stats').then(r => r.data).catch(() => ({
    tickets_indexed: 5,
    articles_count: 3,
    backend: 'demo',
    llm_provider: 'none',
  }))

// ── Demo fallback data ─────────────────────────────────────────────────────────

const DEMO_RESULTS: KbSearchResult[] = [
  {
    id: 'demo-1',
    content: 'CPU pve02 > 90% — Solution: Redémarrage VM + ajout vCPU',
    score: 0.92,
    source: 'ticket',
    metadata: { title: 'CPU pve02 > 90%' },
  },
  {
    id: 'demo-2',
    content: 'Disque /var/log plein — Solution: logrotate + suppression logs > 30j',
    score: 0.78,
    source: 'ticket',
    metadata: { title: 'Disque /var/log plein' },
  },
]

const DEMO_ARTICLES: KbArticle[] = [
  {
    id: 'a1',
    ticket_id: 'demo-1',
    title: 'Résoudre CPU > 90% sur nœud Proxmox',
    problem: 'Un nœud Proxmox dépasse régulièrement 90% CPU.',
    solution:
      '1. Identifier la VM consommatrice\n2. Redémarrer ou migrer la VM\n3. Augmenter les vCPU si nécessaire',
    tags: 'cpu,performance,proxmox',
    views: 12,
    helpful: 4,
    created_at: '2026-01-15T10:00:00Z',
  },
  {
    id: 'a2',
    ticket_id: 'demo-2',
    title: 'Disque /var/log saturé',
    problem: 'Le disque racine est plein à cause des logs applicatifs.',
    solution:
      '1. sudo logrotate -f /etc/logrotate.conf\n2. find /var/log -name "*.log" -mtime +30 -delete\n3. Configurer logrotate',
    tags: 'disque,logs,maintenance',
    views: 8,
    helpful: 6,
    created_at: '2026-01-20T14:00:00Z',
  },
]
