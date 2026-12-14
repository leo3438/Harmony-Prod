import api from '../client'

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
  api.get('/kb/config').then(r => r.data)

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
  api.get('/kb/search', { params: { q, top_k: topK } }).then(r => r.data)

export const chatKb = (
  message: string,
  history: ChatMessage[],
): Promise<{ answer: string; sources: KbSearchResult[] }> =>
  api.post('/kb/chat', { message, history }).then(r => r.data)

export const listKbArticles = (): Promise<KbArticle[]> =>
  api.get('/kb/articles').then(r => r.data)

export const generateArticle = (ticketId: string): Promise<KbArticle> =>
  api.post(`/kb/articles/generate/${ticketId}`).then(r => r.data)

export const deleteKbArticle = (id: string): Promise<void> =>
  api.delete(`/kb/articles/${id}`).then(() => undefined)

export const markHelpful = (id: string): Promise<void> =>
  api.post(`/kb/articles/${id}/helpful`).then(() => undefined)

export const getKbStats = (): Promise<KbStats> =>
  api.get('/kb/stats').then(r => r.data)
