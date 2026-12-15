import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/client'
import { errorMessage } from '../api/errors'

interface State<T> { url: string | null; data: T | null; error: string | null }

/**
 * Reads `url` (null = nothing to read yet). On failure `error` is set and `data`
 * is dropped: a page never shows old or other values as if they were current.
 */
export function useFetch<T>(url: string | null) {
  const [state, setState] = useState<State<T>>({ url: null, data: null, error: null })
  const [loading, setLoading] = useState(false)
  const last = useRef(0)

  const reload = useCallback(async () => {
    const id = ++last.current
    if (!url) { setLoading(false); return }
    setLoading(true)
    let next: State<T>
    try {
      next = { url, data: (await api.get<T>(url, { timeout: 45_000 })).data, error: null }
    } catch (e) {
      next = { url, data: null, error: errorMessage(e) }
    }
    if (id !== last.current) return // a newer request replaced this one
    setState(next)
    setLoading(false)
  }, [url])

  useEffect(() => {
    const requests = last // the counter itself, not its value: the cleanup bumps it
    reload()
    return () => { requests.current++ }
  }, [reload])

  const current = state.url === url
  return { data: current ? state.data : null, error: current ? state.error : null, loading, reload }
}
