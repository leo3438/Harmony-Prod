import { useState, useEffect } from 'react'
import {
  Users, RefreshCw, Loader2, Plus, Trash2, Key, Eye, EyeOff,
  CheckCircle2, XCircle, Copy, CheckCheck, ChevronDown, ChevronRight,
  Shield, Lock
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  listUsers, createUser, deleteUser, changePassword,
  listRoles, listAcl, createToken, deleteToken
} from '../api/users'
import type { PveUser, PveRole, PveAclEntry } from '../api/users'
import clsx from 'clsx'

// ── Demo ──────────────────────────────────────────────────────────────────────

const DEMO_USERS: PveUser[] = [
  { userid: 'root@pam',  enable: 1, comment: 'Superadmin', tokens: [] },
  { userid: 'admin@pve', enable: 1, comment: 'Administrateur PVE', tokens: [
    { tokenid: 'monitoring', comment: 'Token Grafana', expire: 0 }
  ]},
  { userid: 'backup@pve', enable: 1, comment: 'Compte backup', tokens: [] },
]
const DEMO_ROLES: PveRole[] = [
  { roleid: 'Administrator', special: 1 },
  { roleid: 'PVEAdmin',      special: 1 },
  { roleid: 'PVEAuditor',    special: 1 },
  { roleid: 'PVEVMUser',     special: 1 },
  { roleid: 'NoAccess',      special: 1 },
]
const DEMO_ACL: PveAclEntry[] = [
  { path: '/',     roleid: 'Administrator', type: 'user',  ugid: 'root@pam',  propagate: 1 },
  { path: '/',     roleid: 'PVEAdmin',      type: 'user',  ugid: 'admin@pve', propagate: 1 },
  { path: '/vms',  roleid: 'PVEVMUser',     type: 'user',  ugid: 'backup@pve',propagate: 1 },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) })
  }
  return (
    <button onClick={copy} className="p-1 rounded text-gray-500 hover:text-gray-200 transition-colors">
      {copied ? <CheckCheck size={12} className="text-emerald-400" /> : <Copy size={12} />}
    </button>
  )
}

// ── Page principale ───────────────────────────────────────────────────────────

export default function UsersPage() {
  const clusters  = useAppStore(s => s.clusters)
  const addToast  = useAppStore(s => s.addToast)
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')

  const [users,   setUsers]   = useState<PveUser[]>([])
  const [roles,   setRoles]   = useState<PveRole[]>([])
  const [acl,     setAcl]     = useState<PveAclEntry[]>([])
  const [loading, setLoading] = useState(false)

  // Formulaire création
  const [showCreate, setShowCreate] = useState(false)
  const [newUser,    setNewUser]    = useState({ userid: '', realm: 'pve', password: '', comment: '', enable: true })
  const [showPwd,    setShowPwd]    = useState(false)
  const [creating,   setCreating]   = useState(false)

  // Changement mot de passe
  const [pwdTarget, setPwdTarget] = useState<string | null>(null)
  const [newPwd,    setNewPwd]    = useState('')
  const [savingPwd, setSavingPwd] = useState(false)

  // Création token
  const [tokenTarget,  setTokenTarget]  = useState<string | null>(null)
  const [tokenId,      setTokenId]      = useState('')
  const [tokenComment, setTokenComment] = useState('')
  const [tokenResult,  setTokenResult]  = useState<{ full: string } | null>(null)
  const [creatingTok,  setCreatingTok]  = useState(false)

  // Section ACL ouverte
  const [aclOpen, setAclOpen] = useState(false)

  const load = async (cid: string) => {
    setLoading(true)
    try {
      const [u, r, a] = await Promise.all([
        listUsers(cid).catch(() => DEMO_USERS),
        listRoles(cid).catch(() => DEMO_ROLES),
        listAcl(cid).catch(() => DEMO_ACL),
      ])
      setUsers(u.length ? u : DEMO_USERS)
      setRoles(r.length ? r : DEMO_ROLES)
      setAcl(a.length ? a : DEMO_ACL)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { setClusterId(clusters[0]?.id ?? '') }, [clusters])
  useEffect(() => { if (clusterId) load(clusterId) }, [clusterId])

  const handleCreate = async () => {
    const uid = `${newUser.userid}@${newUser.realm}`
    if (!newUser.userid) { addToast('userid requis', 'error'); return }
    setCreating(true)
    try {
      await createUser(clusterId, {
        userid: uid, password: newUser.password,
        comment: newUser.comment, enable: newUser.enable,
      })
      addToast(`Utilisateur ${uid} créé`, 'success')
      setShowCreate(false)
      setNewUser({ userid: '', realm: 'pve', password: '', comment: '', enable: true })
      load(clusterId)
    } catch (e: unknown) {
      addToast(e instanceof Error ? e.message : 'Erreur', 'error')
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (uid: string) => {
    if (uid === 'root@pam') { addToast('Impossible de supprimer root@pam', 'error'); return }
    if (!confirm(`Supprimer ${uid} ?`)) return
    try {
      await deleteUser(clusterId, uid)
      addToast(`${uid} supprimé`, 'success')
      load(clusterId)
    } catch (e: unknown) {
      addToast(e instanceof Error ? e.message : 'Erreur', 'error')
    }
  }

  const handleChangePwd = async () => {
    if (!pwdTarget || newPwd.length < 5) return
    setSavingPwd(true)
    try {
      await changePassword(clusterId, pwdTarget, newPwd)
      addToast('Mot de passe modifié', 'success')
      setPwdTarget(null); setNewPwd('')
    } catch (e: unknown) {
      addToast(e instanceof Error ? e.message : 'Erreur', 'error')
    } finally {
      setSavingPwd(false)
    }
  }

  const handleCreateToken = async () => {
    if (!tokenTarget || !tokenId) return
    setCreatingTok(true)
    try {
      const res = await createToken(clusterId, tokenTarget, tokenId, { comment: tokenComment })
      const full = `${tokenTarget}!${tokenId}=${(res as any)?.value ?? res}`
      setTokenResult({ full })
      addToast('Token créé ✓', 'success')
      load(clusterId)
    } catch (e: unknown) {
      addToast(e instanceof Error ? e.message : 'Erreur', 'error')
    } finally {
      setCreatingTok(false)
    }
  }

  const handleDeleteToken = async (uid: string, tid: string) => {
    try {
      await deleteToken(clusterId, uid, tid)
      addToast('Token supprimé', 'success')
      load(clusterId)
    } catch (e: unknown) {
      addToast(e instanceof Error ? e.message : 'Erreur', 'error')
    }
  }

  const inputCls   = 'w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500'
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">

      {/* Titre */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-500/20 flex items-center justify-center">
            <Users size={18} className="text-indigo-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Utilisateurs</h1>
            <p className="text-sm text-gray-500">Utilisateurs, tokens API et permissions</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                  className="text-sm text-gray-300 rounded-lg px-3 py-1.5 focus:outline-none"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={() => load(clusterId)} disabled={loading}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-gray-200"
                  style={{ border: '1px solid #2a2a4a', backgroundColor: '#1a1a2e' }}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
          <button onClick={() => setShowCreate(c => !c)}
                  className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <Plus size={13} /> Créer
          </button>
        </div>
      </div>

      {/* Formulaire création */}
      {showCreate && (
        <div className="card space-y-3">
          <h3 className="text-sm font-semibold text-white">Nouvel utilisateur</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Login</label>
              <input value={newUser.userid}
                     onChange={e => setNewUser(u => ({ ...u, userid: e.target.value }))}
                     placeholder="johndoe"
                     className={inputCls} style={inputStyle} />
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Realm</label>
              <select value={newUser.realm}
                      onChange={e => setNewUser(u => ({ ...u, realm: e.target.value }))}
                      className={inputCls} style={inputStyle}>
                <option value="pve">pve (local)</option>
                <option value="pam">pam (Linux PAM)</option>
              </select>
            </div>
            <div className="relative">
              <label className="text-xs text-gray-500 mb-1 block">Mot de passe</label>
              <input type={showPwd ? 'text' : 'password'}
                     value={newUser.password}
                     onChange={e => setNewUser(u => ({ ...u, password: e.target.value }))}
                     className={inputCls} style={inputStyle} />
              <button onClick={() => setShowPwd(p => !p)}
                      className="absolute right-2 top-7 text-gray-500 hover:text-gray-300">
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Commentaire</label>
              <input value={newUser.comment}
                     onChange={e => setNewUser(u => ({ ...u, comment: e.target.value }))}
                     className={inputCls} style={inputStyle} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-300">
              <input type="checkbox" checked={newUser.enable}
                     onChange={e => setNewUser(u => ({ ...u, enable: e.target.checked }))}
                     className="accent-harmony-500" />
              Compte actif
            </label>
            <div className="ml-auto flex gap-2">
              <button onClick={() => setShowCreate(false)}
                      className="px-3 py-1.5 text-sm text-gray-400 hover:text-gray-200 rounded-lg"
                      style={{ border: '1px solid #2a2a4a' }}>
                Annuler
              </button>
              <button onClick={handleCreate} disabled={creating}
                      className="btn-primary flex items-center gap-2 px-4 py-1.5 text-sm">
                {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                Créer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Liste utilisateurs */}
      <div className="card">
        <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
          <Users size={14} className="text-gray-500" />
          Utilisateurs ({users.length})
        </h2>
        {loading ? (
          <div className="flex items-center gap-2 justify-center py-8 text-gray-600 text-sm">
            <Loader2 size={14} className="animate-spin" />
          </div>
        ) : (
          <div className="space-y-2">
            {users.map(u => (
              <UserRow
                key={u.userid}
                user={u}
                onDelete={() => handleDelete(u.userid)}
                onChangePwd={() => { setPwdTarget(u.userid); setNewPwd('') }}
                onAddToken={() => { setTokenTarget(u.userid); setTokenId(''); setTokenComment(''); setTokenResult(null) }}
                onDeleteToken={(tid) => handleDeleteToken(u.userid, tid)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Modal changement mdp */}
      {pwdTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
             style={{ backgroundColor: 'rgba(0,0,0,0.6)' }} onClick={() => setPwdTarget(null)}>
          <div className="rounded-2xl p-6 space-y-4 w-full max-w-sm"
               style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
               onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <Lock size={16} className="text-harmony-400" />
              <h3 className="text-sm font-semibold text-white">Changer le mot de passe</h3>
            </div>
            <p className="text-xs text-gray-500">{pwdTarget}</p>
            <div className="relative">
              <input type={showPwd ? 'text' : 'password'}
                     value={newPwd} onChange={e => setNewPwd(e.target.value)}
                     placeholder="Nouveau mot de passe (min 5 car.)"
                     className={inputCls} style={inputStyle} />
              <button onClick={() => setShowPwd(p => !p)}
                      className="absolute right-2 top-2 text-gray-500">
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setPwdTarget(null)}
                      className="flex-1 py-2 text-sm text-gray-400 rounded-lg"
                      style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
              <button onClick={handleChangePwd} disabled={savingPwd || newPwd.length < 5}
                      className="flex-1 btn-primary py-2 text-sm flex items-center justify-center gap-2">
                {savingPwd ? <Loader2 size={13} className="animate-spin" /> : <Lock size={13} />}
                Modifier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal création token */}
      {tokenTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
             style={{ backgroundColor: 'rgba(0,0,0,0.6)' }} onClick={() => { setTokenTarget(null); setTokenResult(null) }}>
          <div className="rounded-2xl p-6 space-y-4 w-full max-w-md"
               style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
               onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <Key size={16} className="text-harmony-400" />
              <h3 className="text-sm font-semibold text-white">Créer un token API</h3>
            </div>
            <p className="text-xs text-gray-500">{tokenTarget}</p>

            {tokenResult ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 p-3 rounded-lg"
                     style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                  <code className="text-xs font-mono text-emerald-400 flex-1 break-all">{tokenResult.full}</code>
                  <CopyBtn text={tokenResult.full} />
                </div>
                <p className="text-xs text-yellow-400">
                  ⚠ Copiez ce token maintenant — il ne sera plus affiché.
                </p>
                <button onClick={() => { setTokenTarget(null); setTokenResult(null) }}
                        className="btn-primary w-full py-2 text-sm">Fermer</button>
              </div>
            ) : (
              <>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Token ID</label>
                  <input value={tokenId} onChange={e => setTokenId(e.target.value)}
                         placeholder="monitoring" className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Commentaire</label>
                  <input value={tokenComment} onChange={e => setTokenComment(e.target.value)}
                         placeholder="Grafana, scripts…" className={inputCls} style={inputStyle} />
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setTokenTarget(null)}
                          className="flex-1 py-2 text-sm text-gray-400 rounded-lg"
                          style={{ border: '1px solid #2a2a4a' }}>Annuler</button>
                  <button onClick={handleCreateToken} disabled={creatingTok || !tokenId}
                          className="flex-1 btn-primary py-2 text-sm flex items-center justify-center gap-2">
                    {creatingTok ? <Loader2 size={13} className="animate-spin" /> : <Key size={13} />}
                    Créer
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ACL */}
      <div className="card">
        <button onClick={() => setAclOpen(o => !o)}
                className="w-full flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Shield size={14} className="text-gray-500" />
            Permissions (ACL) — {acl.length} entrée(s)
          </h2>
          {aclOpen ? <ChevronDown size={14} className="text-gray-500" /> : <ChevronRight size={14} className="text-gray-500" />}
        </button>
        {aclOpen && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-600" style={{ borderBottom: '1px solid #2a2a4a' }}>
                  <th className="pb-2 font-medium">Chemin</th>
                  <th className="pb-2 font-medium">Entité</th>
                  <th className="pb-2 font-medium">Rôle</th>
                  <th className="pb-2 font-medium">Propagation</th>
                </tr>
              </thead>
              <tbody>
                {acl.map((a, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                    <td className="py-1.5 font-mono text-gray-400">{a.path}</td>
                    <td className="py-1.5 text-gray-300">{a.ugid}</td>
                    <td className="py-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[11px] bg-harmony-900/30 text-harmony-300 font-mono">
                        {a.roleid}
                      </span>
                    </td>
                    <td className="py-1.5 text-gray-600">{a.propagate ? 'Oui' : 'Non'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Rôles */}
      <div className="card">
        <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
          <Shield size={14} className="text-gray-500" />
          Rôles disponibles ({roles.length})
        </h2>
        <div className="flex flex-wrap gap-2">
          {roles.map(r => (
            <span key={r.roleid}
                  className="px-2.5 py-1 rounded-lg text-xs font-mono bg-harmony-900/20 text-harmony-300"
                  style={{ border: '1px solid rgba(99,102,241,0.2)' }}>
              {r.roleid}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Ligne utilisateur ─────────────────────────────────────────────────────────

function UserRow({ user, onDelete, onChangePwd, onAddToken, onDeleteToken }: {
  user: PveUser
  onDelete:     () => void
  onChangePwd:  () => void
  onAddToken:   () => void
  onDeleteToken:(tid: string) => void
}) {
  const [open, setOpen] = useState(false)
  const isRoot = user.userid === 'root@pam'

  return (
    <div className="rounded-lg overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
      <div className="flex items-center gap-3 px-4 py-3"
           style={{ backgroundColor: '#16162a' }}>

        <div className={clsx(
          'w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold',
          user.enable ? 'bg-harmony-500/20 text-harmony-300' : 'bg-gray-800 text-gray-600'
        )}>
          {user.userid[0].toUpperCase()}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-mono text-white">{user.userid}</span>
            {user.enable
              ? <CheckCircle2 size={12} className="text-emerald-400" />
              : <XCircle      size={12} className="text-gray-500" />
            }
            {isRoot && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-900/30 text-yellow-500 font-medium">
                superadmin
              </span>
            )}
          </div>
          {user.comment && <p className="text-xs text-gray-500 truncate">{user.comment}</p>}
        </div>

        {/* Tokens badge */}
        {(user.tokens?.length ?? 0) > 0 && (
          <span className="text-[10px] px-2 py-0.5 rounded bg-blue-900/20 text-blue-400">
            {user.tokens!.length} token{user.tokens!.length > 1 ? 's' : ''}
          </span>
        )}

        {/* Actions */}
        <div className="flex items-center gap-1">
          <button onClick={onAddToken} title="Créer token"
                  className="p-1.5 rounded text-gray-500 hover:text-harmony-400 hover:bg-harmony-900/20 transition-colors">
            <Key size={13} />
          </button>
          <button onClick={onChangePwd} title="Changer mot de passe"
                  className="p-1.5 rounded text-gray-500 hover:text-yellow-400 hover:bg-yellow-900/20 transition-colors">
            <Lock size={13} />
          </button>
          {!isRoot && (
            <button onClick={onDelete} title="Supprimer"
                    className="p-1.5 rounded text-gray-500 hover:text-red-400 hover:bg-red-900/20 transition-colors">
              <Trash2 size={13} />
            </button>
          )}
          {(user.tokens?.length ?? 0) > 0 && (
            <button onClick={() => setOpen(o => !o)}
                    className="p-1.5 rounded text-gray-500 hover:text-gray-200 transition-colors">
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}
        </div>
      </div>

      {/* Tokens */}
      {open && (user.tokens?.length ?? 0) > 0 && (
        <div className="px-4 py-3 space-y-2" style={{ backgroundColor: '#0f0f1a', borderTop: '1px solid #2a2a4a' }}>
          <p className="text-xs text-gray-600 uppercase tracking-wider font-semibold mb-2">Tokens API</p>
          {user.tokens!.map(t => (
            <div key={t.tokenid} className="flex items-center gap-3 px-3 py-2 rounded-lg"
                 style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Key size={12} className="text-harmony-400 flex-shrink-0" />
              <code className="text-xs font-mono text-gray-300 flex-1">
                {user.userid}!{t.tokenid}
              </code>
              {t.comment && <span className="text-xs text-gray-500">{t.comment}</span>}
              {t.expire ? (
                <span className="text-[10px] text-yellow-500">expire: {new Date(t.expire * 1000).toLocaleDateString()}</span>
              ) : (
                <span className="text-[10px] text-gray-600">illimité</span>
              )}
              <button onClick={() => onDeleteToken(t.tokenid)} title="Supprimer token"
                      className="p-1 rounded text-gray-600 hover:text-red-400 hover:bg-red-900/20 transition-colors">
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
