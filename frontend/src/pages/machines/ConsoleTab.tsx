import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { VncScreen } from '../../components/vm/VncScreen'

/** A console alone in its tab */
export default function ConsoleTab() {
  const [params] = useSearchParams()
  const get = (name: string) => params.get(name) ?? ''
  const vmid = get('vmid')
  useEffect(() => { document.title = `Console ${vmid}, Harmony` }, [vmid])
  return (
    <div className="h-screen">
      <VncScreen clusterId={get('cluster')} vmType={get('type')} vmid={Number(vmid)} node={get('node')} />
    </div>
  )
}
