import api from '../client'

export interface EventWebhook {
  id: string
  name: string
  url: string
  events: string[]
  webhook_type: string
  enabled: boolean
  created_at: string
}

const URL = '/event-webhooks'

export const listEventWebhooks = (): Promise<EventWebhook[]> =>
  api.get<EventWebhook[]>(URL).then(r => r.data)

export const createEventWebhook = (wh: Omit<EventWebhook, 'id' | 'created_at'>): Promise<EventWebhook> =>
  api.post<EventWebhook>(URL, wh).then(r => r.data)

export const deleteEventWebhook = (id: string): Promise<void> =>
  api.delete(`${URL}/${id}`).then(() => undefined)

export const testEventWebhook = (id: string): Promise<void> =>
  api.post(`${URL}/${id}/test`).then(() => undefined)

export const toggleEventWebhook = (id: string, enabled: boolean): Promise<EventWebhook> =>
  api.patch<EventWebhook>(`${URL}/${id}`, { enabled }).then(r => r.data)
