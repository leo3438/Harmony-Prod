import { useEffect } from 'react'
import { CheckCircle, XCircle, Info, AlertTriangle, X } from './icon'
import { useAppStore } from '../../store/appStore'
import type { Toast, ToastType } from '../../store/appStore'
import clsx from 'clsx'

const AUTO_DISMISS_MS = 3500

const TOAST_STYLES: Record<ToastType, { bar: string; icon: React.ReactNode; text: string }> = {
  success: {
    bar:  'border-l-4 border-emerald-500',
    icon: <CheckCircle size={16} className="text-emerald-400 flex-shrink-0" />,
    text: 'text-emerald-300',
  },
  error: {
    bar:  'border-l-4 border-red-500',
    icon: <XCircle size={16} className="text-red-400 flex-shrink-0" />,
    text: 'text-red-300',
  },
  warning: {
    bar:  'border-l-4 border-yellow-500',
    icon: <AlertTriangle size={16} className="text-yellow-400 flex-shrink-0" />,
    text: 'text-yellow-300',
  },
  info: {
    bar:  'border-l-4 border-harmony-500',
    icon: <Info size={16} className="text-harmony-400 flex-shrink-0" />,
    text: 'text-harmony-300',
  },
}

function ToastItem({ toast }: { toast: Toast }) {
  const removeToast = useAppStore(s => s.removeToast)
  const style = TOAST_STYLES[toast.type]

  useEffect(() => {
    const timer = setTimeout(() => removeToast(toast.id), AUTO_DISMISS_MS)
    return () => clearTimeout(timer)
  }, [toast.id, removeToast])

  return (
    <div
      className={clsx(
        'flex items-start gap-3 rounded-lg px-4 py-3 shadow-xl text-sm',
        'animate-[slideIn_0.2s_ease-out]',
        style.bar
      )}
      style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
    >
      {style.icon}
      <span className={clsx('flex-1', style.text)}>{toast.message}</span>
      <button
        onClick={() => removeToast(toast.id)}
        className="text-gray-500 hover:text-gray-300 ml-1 flex-shrink-0"
      >
        <X size={14} />
      </button>
    </div>
  )
}

export function ToastContainer() {
  const toasts = useAppStore(s => s.toasts)
  if (!toasts.length) return null

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-80 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} />
        </div>
      ))}
    </div>
  )
}
