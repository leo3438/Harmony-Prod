import { Header } from '../../components/layout/Header'
import { SshTerminal } from '../../components/terminal/SshTerminal'

export default function Terminal() {
  return (
    <div className="flex flex-col h-full">
      <Header title="Terminal SSH" />
      <div className="px-4 md:px-6 pt-4 pb-4 flex-1 min-h-0">
        <SshTerminal />
      </div>
    </div>
  )
}
