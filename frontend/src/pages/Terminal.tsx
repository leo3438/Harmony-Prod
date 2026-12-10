import { Header } from '../components/layout/Header'
import { SshTerminal } from '../components/terminal/SshTerminal'

export default function Terminal() {
  return (
    <div className="flex flex-col h-full">
      <Header title="Terminal SSH" />
      <div className="flex-1 min-h-0 p-4">
        <SshTerminal />
      </div>
    </div>
  )
}
