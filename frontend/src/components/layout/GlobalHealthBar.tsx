import { useEffect, useState } from 'react'
import { useAppStore } from '../../store/appStore'
import { getClusterHealth } from '../../api/healthScore'
import { NavLink } from 'react-router-dom'

function scoreColor(s: number) {
  if (s >= 90) return '#10b981'
  if (s >= 70) return '#f59e0b'
  if (s >= 50) return '#f97316'
  return '#ef4444'
}

function scoreLabel(s: number) {
  if (s >= 90) return 'Excellent'
  if (s >= 70) return 'Bon'
  if (s >= 50) return 'Dégradé'
  return 'Critique'
}

interface Props {
  expanded: boolean
}

export function GlobalHealthBar({ expanded }: Props) {
  const clusters = useAppStore(s => s.clusters)
  const [score, setScore] = useState<number | null>(null)

  useEffect(() => {
    if (!clusters.length) return
    // Prend le premier cluster disponible
    const cid = clusters[0]?.id
    if (!cid) return
    getClusterHealth(cid)
      .then(d => setScore(d.cluster_score))
      .catch(() => setScore(null))
  }, [clusters])

  if (score === null) return null

  const color = scoreColor(score)
  const radius = 10
  const circumference = 2 * Math.PI * radius
  const dash = (score / 100) * circumference

  return (
    <NavLink
      to="/node-health"
      className="flex items-center gap-2.5 px-3 py-2 mx-2 my-1 rounded-lg transition-colors hover:bg-[#1a1a2e]"
      title={expanded ? undefined : `Santé : ${score}/100`}
    >
      {/* Mini ring */}
      <div className="relative flex-shrink-0" style={{ width: 26, height: 26 }}>
        <svg width={26} height={26} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={13} cy={13} r={radius} fill="none" stroke="#2a2a4a" strokeWidth={2.5} />
          <circle
            cx={13} cy={13} r={radius}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeDasharray={`${dash} ${circumference}`}
            strokeLinecap="round"
          />
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center text-[9px] font-bold font-mono"
          style={{ color }}
        >
          {score}
        </span>
      </div>

      {expanded && (
        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-tight" style={{ color }}>
            {scoreLabel(score)}
          </p>
          <p className="text-[10px] text-gray-600 leading-tight">Santé système</p>
        </div>
      )}
    </NavLink>
  )
}
