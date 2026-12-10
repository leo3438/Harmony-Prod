import { AlertTriangle } from 'lucide-react'

export function LoadError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-red-300 bg-red-900/20 border border-red-500/30">
      <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
      <span className="break-words min-w-0">Lecture impossible : {message}</span>
    </div>
  )
}
