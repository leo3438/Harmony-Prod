import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage, gotNoAnswer } from '../api/errors'
import { getTaskStatus } from '../api/machines/tasks'

const POLL_MS = 2000
const MAX_MISSES = 5

export type Task =
  | { phase: 'idle' | 'starting' | 'running' }
  | { phase: 'done'; warnings: boolean }
  /** unknown: it may have succeeded, Harmony cannot tell */
  | { phase: 'failed' | 'unknown'; message: string }

/**
 * Starts a Proxmox task and follows it to its end. Proxmox accepts a task before
 * running it: only the end tells whether it worked.
 */
export function useTask() {
  const [task, setTask] = useState<Task>({ phase: 'idle' })
  const current = useRef(0)

  // Leaving the page stops the follow-up, not the task
  useEffect(() => () => { current.current++ }, [])

  const reset = useCallback(() => { current.current++; setTask({ phase: 'idle' }) }, [])

  const run = useCallback(async (clusterId: string, start: () => Promise<{ upid: string }>) => {
    const id = ++current.current
    const set = (t: Task) => { if (id === current.current) setTask(t) }
    set({ phase: 'starting' })

    let upid: string
    try {
      upid = (await start()).upid
    } catch (e) {
      return set({ phase: gotNoAnswer(e) ? 'unknown' : 'failed', message: errorMessage(e) })
    }
    const node = upid?.split(':')[1]
    if (!node) return set({ phase: 'failed', message: "Proxmox n'a pas lancé la tâche" })

    set({ phase: 'running' })
    for (let misses = 0; misses < MAX_MISSES;) {
      await new Promise(r => setTimeout(r, POLL_MS))
      if (id !== current.current) return
      try {
        const { status, exitstatus = '' } = await getTaskStatus(clusterId, node, upid)
        misses = 0
        if (status !== 'stopped') continue
        const warnings = exitstatus.startsWith('WARNINGS')
        return set(exitstatus === 'OK' || warnings
          ? { phase: 'done', warnings }
          : { phase: 'failed', message: exitstatus || 'Échec sans explication de Proxmox' })
      } catch {
        misses++
      }
    }
    set({ phase: 'unknown', message: 'Le suivi de la tâche a été perdu' })
  }, [])

  return { task, run, reset }
}
