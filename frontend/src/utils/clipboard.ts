import { useAppStore } from '../store/appStore'

/** Copies the text and says so in a toast */
export async function copyText(text: string, done = 'Copié', failed = 'Copie impossible : le navigateur la refuse') {
  const { addToast } = useAppStore.getState()
  try {
    await navigator.clipboard.writeText(text)
    addToast(done, 'success')
  } catch {
    addToast(failed, 'error')
  }
}
