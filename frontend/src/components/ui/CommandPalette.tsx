import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { canOpen } from '../../store/roles'
import { errorMessage } from '../../api/errors'
import { logout } from '../../api/access/auth'
import { getClusterVms } from '../../api/clusters'
import { listSslCerts, listSshKeys, listRunbooks, listDrPlans } from '../../api/nodes/sysadmin'
import type { Vm } from '../../api/types'
import type { SslCert, SshKey, Runbook, DrPlan } from '../../api/nodes/sysadmin'
import { usePlugins } from '../../hooks/usePlugins'
import { useTheme } from '../../hooks/useTheme'
import { ALL_PAGES, MAIN_PAGES, SETTINGS_PAGE, norm } from '../../navigation/pages'
import { SearchIcon } from '../layout/icons'

/** One line of results: name on the left, what it is on the right */
interface Item {
  key: string
  label: string
  note: string
  urgent?: boolean
  words?: string
  run: () => void
}

const MAX = 8
const daysUntil = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 86400000)

/** Recherche ⌘K, comme la maquette : pages (même hors du menu), machines, actions */
export function CommandPalette() {
  const navigate = useNavigate()
  const { clusters, commandPaletteOpen, setCommandPaletteOpen, vms: storeVms } = useAppStore()
  const { user, clearAuth } = useAuthStore(s => ({ user: s.user, clearAuth: s.clearAuth }))
  const { isEnabled } = usePlugins()
  const { theme, toggle } = useTheme()

  const [query, setQuery] = useState('')
  const [vms, setVms] = useState<Vm[]>([])
  const [certs, setCerts] = useState<SslCert[]>([])
  const [sshKeys, setSshKeys] = useState<SshKey[]>([])
  const [runbooks, setRunbooks] = useState<Runbook[]>([])
  const [drPlans, setDrPlans] = useState<DrPlan[]>([])
  const [loading, setLoading] = useState(false)
  // What could not be read: its results are missing
  const [unread, setUnread] = useState<string[]>([])
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => setCommandPaletteOpen(false), [setCommandPaletteOpen])

  useEffect(() => {
    if (!commandPaletteOpen) return
    setQuery(''); setActive(0); setLoading(true); setUnread([])
    setVms(Object.values(storeVms).flat())
    const missed: string[] = []
    const miss = (what: string) => (e: unknown) => { missed.push(`${what} : ${errorMessage(e)}`); throw e }
    Promise.allSettled([
      Promise.all(clusters.map(c => getClusterVms(c.id).then(l => l.map(v => ({ ...v, cluster_id: c.id })))
        .catch(e => { missed.push(`${c.name} : ${errorMessage(e)}`); return [] as Vm[] }))).then(l => l.flat()),
      listSslCerts().catch(miss('Certificats SSL')),
      listSshKeys().catch(miss('Clés SSH')),
      listRunbooks().catch(miss('Procédures')),
      listDrPlans().catch(miss('Plans de reprise')),
    ]).then(([vmRes, sslRes, sshRes, rbRes, drRes]) => {
      if (vmRes.status === 'fulfilled' && vmRes.value.length) setVms(vmRes.value)
      if (sslRes.status === 'fulfilled') setCerts(sslRes.value)
      if (sshRes.status === 'fulfilled') setSshKeys(sshRes.value)
      if (rbRes.status === 'fulfilled') setRunbooks(rbRes.value)
      if (drRes.status === 'fulfilled') setDrPlans(drRes.value)
      setUnread(missed)
    }).finally(() => setLoading(false))
    // storeVms only seeds the list while the clusters answer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commandPaletteOpen, clusters])

  useEffect(() => {
    if (commandPaletteOpen) setTimeout(() => inputRef.current?.focus(), 30)
  }, [commandPaletteOpen])

  const go = useCallback((path: string) => () => { navigate(path); close() }, [navigate, close])

  const items: Item[] = useMemo(() => {
    const clusterName = (id: string) => clusters.find(c => c.id === id)?.name ?? id
    const several = clusters.length > 1
    const pages = ALL_PAGES
      .filter(p => (!p.plugin || isEnabled(p.plugin)) && canOpen(user, p.path))
      .map(p => ({ key: 'p' + p.path, label: p.label, note: 'Page', words: p.words, run: go(p.path) }))
    const machines = vms.filter(v => !v.template).map(v => ({
      key: `m${v.cluster_id}/${v.vmid}`, label: v.name || `${v.vmid}`,
      note: `${v.type === 'lxc' ? 'Conteneur' : 'Machine'} ${v.vmid}${several ? `, ${clusterName(v.cluster_id)}` : ''}`,
      words: `${v.vmid} ${v.node} ${v.tags ?? ''}`,
      run: go(`/vms/${v.cluster_id}/${v.type}/${v.vmid}`),
    }))
    const actions: Item[] = [
      { key: 'a-theme', label: theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre', note: 'Action', words: 'couleurs mode',
        run: () => { toggle(); close() } },
    ]
    if (user) actions.push({ key: 'a-logout', label: 'Se déconnecter', note: 'Action', words: 'déconnexion quitter',
      run: async () => { close(); try { await logout() } catch { /* session locale fermée quand même */ } clearAuth(); navigate('/login') } })
    const others: Item[] = [
      ...certs.map(c => {
        const days = daysUntil(c.expires_at)
        return { key: 'c' + c.id, label: c.name, words: c.domain, urgent: days < 30, run: go('/ssl-certs'),
          note: days < 0 ? 'Certificat expiré' : `Certificat, expire dans ${days} j` }
      }),
      ...sshKeys.map(k => ({ key: 'k' + k.id, label: k.name, note: 'Clé SSH', words: `${k.username} ${k.vm_name ?? ''}`, run: go('/ssh-keys') })),
      ...runbooks.map(r => ({ key: 'r' + r.id, label: r.title, note: 'Procédure', words: `${r.category} ${r.tags}`, run: go('/runbooks') })),
      ...drPlans.map(d => ({ key: 'd' + d.id, label: d.name, note: 'Plan de reprise', words: d.description, run: go('/dr-plans') })),
    ]
    return [...pages, ...machines, ...actions, ...others]
  }, [clusters, vms, certs, sshKeys, runbooks, drPlans, user, isEnabled, theme, toggle, go, close, clearAuth, navigate])

  const found = useMemo(() => {
    const q = norm(query.trim())
    if (!q) {
      // Sans texte : le menu principal, puis les réglages
      const first = new Set([...MAIN_PAGES, SETTINGS_PAGE].map(p => 'p' + p.path))
      return items.filter(i => first.has(i.key)).slice(0, MAX)
    }
    const starts = (i: Item) => norm(i.label).startsWith(q)
    return items
      .filter(i => norm(`${i.label} ${i.words ?? ''} ${i.note}`).includes(q))
      .sort((a, b) => Number(starts(b)) - Number(starts(a)))
      .slice(0, MAX)
  }, [items, query])

  const current = Math.min(active, Math.max(found.length - 1, 0))

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(current + 1, found.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(current - 1, 0)) }
    if (e.key === 'Enter' && found[current]) { e.preventDefault(); found[current].run() }
  }

  if (!commandPaletteOpen) return null

  return createPortal(
    <div className="fade fixed inset-0 z-50 flex justify-center items-start"
      style={{ background: 'var(--scrim)', padding: '12vh 16px 16px' }}
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <div className="pop" role="dialog" aria-label="Rechercher"
        style={{ width: '100%', maxWidth: 640, background: 'var(--surf)', border: '1px solid var(--ctl)', borderRadius: 6, boxShadow: '0 12px 32px var(--shadow)', overflow: 'hidden', color: 'var(--ink)' }}>

        <label className="flex items-center" style={{ gap: 10, padding: '0 16px', height: 56, borderBottom: '1px solid var(--line)' }}>
          <span style={{ color: 'var(--acc)', display: 'inline-flex' }}><SearchIcon size={16} /></span>
          <span className="sr-only">Page, machine ou action</span>
          <input ref={inputRef} value={query} autoComplete="off" placeholder="Page, machine ou action"
            onChange={e => { setQuery(e.target.value); setActive(0) }} onKeyDown={onKey}
            style={{ flexGrow: 1, minWidth: 0, border: 0, outline: 0, font: "17px 'IBM Plex Sans', sans-serif", color: 'var(--ink)', background: 'transparent' }} />
          {loading && <span className="spin" style={{ color: 'var(--mut)' }} aria-label="Lecture en cours" />}
          <span className="k">Échap</span>
        </label>

        <div ref={listRef} style={{ padding: 6, minHeight: 336, maxHeight: '60vh', overflowY: 'auto' }}>
          {unread.length > 0 && (
            <p role="alert" style={{ margin: '4px 6px 8px', fontSize: 13, lineHeight: 1.45, color: 'var(--warn)' }}>
              Recherche incomplète, non lu : {unread.join(' ; ')}
            </p>
          )}
          {found.map((it, i) => (
            <button key={it.key} type="button" data-idx={i} onClick={it.run} onMouseEnter={() => setActive(i)}
              className="flex items-center w-full text-left"
              style={{ gap: 12, padding: '0 12px', height: 40, borderRadius: 4, border: 0, cursor: 'pointer', fontSize: 14,
                color: 'var(--ink)', background: i === current ? 'var(--accT)' : 'transparent', transition: 'background-color .08s' }}>
              <span className="truncate" style={{ flexGrow: 1 }}>{it.label}</span>
              <span style={{ fontSize: 13, color: it.urgent ? 'var(--err)' : 'var(--mut)', whiteSpace: 'nowrap' }}>{it.note}</span>
            </button>
          ))}
          {found.length === 0 && (
            <p style={{ margin: 0, padding: '16px 12px', fontSize: 14, color: 'var(--mut)' }}>
              Rien ne correspond à « {query} ». Essayez un nom de machine, un numéro de VM ou un mot comme « pare-feu ».
            </p>
          )}
        </div>

        <div className="flex flex-wrap" style={{ gap: '6px 18px', padding: '12px 16px', borderTop: '1px solid var(--line)', background: 'var(--bg)', fontSize: 13, color: 'var(--mut)' }}>
          <span><span className="k">↑</span> <span className="k">↓</span> pour choisir</span>
          <span><span className="k">Entrée</span> pour ouvrir</span>
          <span className="hidden sm:block" style={{ flexGrow: 1, textAlign: 'right' }}>Toutes les pages d'Harmony sont ici, même hors du menu.</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
