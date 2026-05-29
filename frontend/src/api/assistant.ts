import api from './client'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  answer: string
  context_used: boolean
}

export interface AssistantContext {
  cluster_count: number
  node_count: number
  vm_count: number
  timestamp: string
}

export async function chatAssistant(
  message: string,
  history: ChatMessage[]
): Promise<ChatResponse> {
  const r = await api.post('/api/assistant/chat', { message, history })
  return r.data as ChatResponse
}

export async function getAssistantContext(): Promise<AssistantContext | null> {
  try {
    const r = await api.get('/api/assistant/context')
    return r.data as AssistantContext
  } catch {
    return null
  }
}
