import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Header } from '../../components/layout/Header'
import { SearchIcon } from '../../components/layout/icons'
import { useAuthStore } from '../../store/authStore'
import { canOpen } from '../../store/roles'
import { usePlugins } from '../../hooks/usePlugins'
import { PAGE_GROUPS, norm } from '../../navigation/pages'

/** Every page outside the menu, by theme */
export default function AllPages() {
  const user = useAuthStore(s => s.user)
  const { isEnabled } = usePlugins()
  const [query, setQuery] = useState('')
  const q = norm(query.trim())

  const groups = PAGE_GROUPS
    .map(g => ({
      ...g,
      pages: g.pages.filter(p => (!p.plugin || isEnabled(p.plugin)) && canOpen(user, p.path)
        && (!q || norm(`${p.label} ${p.words ?? ''}`).includes(q))),
    }))
    .filter(g => g.pages.length > 0)

  return (
    <div className="flex flex-col">
      <Header title="Toutes les pages" clusterPicker={false}
        />
      <div className="px-4 md:px-6 pt-4 pb-16 md:px-6 flex flex-col" style={{ gap: 28 }}>
        <label className="flex items-center" style={{ maxWidth: 420, gap: 8, height: 36, padding: '0 10px', border: '1px solid var(--ctl)', borderRadius: 4, background: 'var(--surf)', color: 'var(--mut)' }}>
          <SearchIcon />
          <span className="sr-only">Filtrer</span>
          <input type="text" value={query} placeholder="Filtrer, par exemple « pare-feu »" onChange={e => setQuery(e.target.value)}
            style={{ flexGrow: 1, minWidth: 0, border: 0, outline: 0, font: "14px 'IBM Plex Sans', sans-serif", color: 'var(--ink)', background: 'transparent' }} />
        </label>

        {groups.length === 0 && <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Aucune page ne correspond.</p>}

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '28px 40px' }}>
          {groups.map(g => (
            <section key={g.title} className="flex flex-col" style={{ gap: 6 }}>
              <h2 style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 500, color: 'var(--mut)' }}>{g.title}</h2>
              {g.pages.map(p => (
                <Link key={p.path} to={p.path} className="nav" style={{ margin: '0 -10px' }}>{p.label}</Link>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
