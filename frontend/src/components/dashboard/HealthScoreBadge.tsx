interface Props {
  score: number
  size?: 'sm' | 'md' | 'lg'
}

function scoreColor(score: number): string {
  if (score >= 90) return '#10b981'
  if (score >= 70) return '#f59e0b'
  if (score >= 50) return '#f97316'
  return '#ef4444'
}

export function HealthScoreBadge({ score, size = 'sm' }: Props) {
  const color = scoreColor(score)

  if (size === 'sm') {
    return (
      <span
        className="text-xs font-bold font-mono px-1.5 py-0.5 rounded"
        style={{ color, backgroundColor: `${color}20`, border: `1px solid ${color}40` }}
      >
        {score}
      </span>
    )
  }

  if (size === 'md') {
    const radius = 16
    const circumference = 2 * Math.PI * radius
    const dash = (score / 100) * circumference

    return (
      <div className="relative inline-flex items-center justify-center" style={{ width: 40, height: 40 }}>
        <svg width={40} height={40} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={20} cy={20} r={radius} fill="none" stroke="#2a2a4a" strokeWidth={3} />
          <circle
            cx={20} cy={20} r={radius}
            fill="none"
            stroke={color}
            strokeWidth={3}
            strokeDasharray={`${dash} ${circumference}`}
            strokeLinecap="round"
          />
        </svg>
        <span
          className="absolute text-xs font-bold font-mono"
          style={{ color }}
        >
          {score}
        </span>
      </div>
    )
  }

  // lg
  const radius = 32
  const circumference = 2 * Math.PI * radius

  const dash = (score / 100) * circumference

  return (
    <div className="relative inline-flex flex-col items-center justify-center" style={{ width: 80, height: 80 }}>
      <svg width={80} height={80} style={{ position: 'absolute', top: 0, left: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={40} cy={40} r={radius} fill="none" stroke="#2a2a4a" strokeWidth={5} />
        <circle
          cx={40} cy={40} r={radius}
          fill="none"
          stroke={color}
          strokeWidth={5}
          strokeDasharray={`${dash} ${circumference}`}
          strokeLinecap="round"
        />
      </svg>
      <span className="text-lg font-bold font-mono" style={{ color }}>{score}</span>
      <span className="text-[10px] text-gray-500">Santé</span>
    </div>
  )
}
