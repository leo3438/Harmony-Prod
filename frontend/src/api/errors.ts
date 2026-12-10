import { isAxiosError } from 'axios'

/** True when the server never answered: the operation may have started anyway. */
export const gotNoAnswer = (e: unknown) => isAxiosError(e) && !e.response

/** What to tell the user about a failed call. */
export function errorMessage(e: unknown): string {
  if (gotNoAnswer(e)) return 'Le serveur Harmony ne répond pas'
  if (isAxiosError(e)) return e.response?.data?.error || `Erreur ${e.response?.status}`
  return e instanceof Error ? e.message : 'Erreur inconnue'
}
