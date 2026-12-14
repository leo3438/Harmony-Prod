import { useState } from 'react'
import { FileDown, Loader2 } from './icon'
import api from '../../api/client'
import { Swap } from './Swap'

interface Props {
  endpoint: string          // ex: '/sysadmin-report/pdf'
  params?: Record<string, string>
  filename?: string
  label?: string
  className?: string
}

export function ExportPdfButton({ endpoint, params, filename = 'report.pdf', label = 'Export PDF', className = '' }: Props) {
  const [loading, setLoading] = useState(false)

  const download = async () => {
    setLoading(true)
    try {
      const res = await api.get(endpoint, {
        params,
        responseType: 'blob',
      })
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('PDF export failed', e)
    } finally {
      setLoading(false)
    }
  }

  return (
    <button
      onClick={download}
      disabled={loading}
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors disabled:opacity-50 ${className}`}
      style={{ border: '1px solid color-mix(in srgb, var(--acc) 30%, transparent)', color: 'var(--acc)' }}
    >
      <Swap>{loading ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}</Swap>
      {label}
    </button>
  )
}
