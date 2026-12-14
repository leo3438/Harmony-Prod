import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Vm } from '../../api/types'
import { VmHeader, stateSentence } from './VmHeader'
import { autostart, mac, mainDisk, specs, staticIp } from './describe'
import { dayDate, snapshotLine } from './VmSummary'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const vm = { vmid: 104, name: 'web-01', node: 'pve1', type: 'qemu', status: 'running', cpu: 0.1, maxcpu: 4,
  mem: 1, maxmem: 8 * 1024 ** 3, disk: 0, maxdisk: 1, uptime: 12 * 86400, cluster_id: 'c1' } as Vm
const config = { ostype: 'l26', cores: 2, sockets: 2, memory: 8192, onboot: 1, startup: 'order=2',
  ide2: 'local:iso/debian.iso,media=cdrom', scsi0: 'local-zfs:vm-104-disk-0,size=64G',
  net0: 'virtio=bc:24:11:5a:0e:31,bridge=vmbr0', description: 'Ne pas redémarrer en journée.' }

let root: Root
let host: HTMLElement
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })

const header = (props: Partial<Parameters<typeof VmHeader>[0]> = {}) => {
  const onAction = vi.fn()
  act(() => root.render(<MemoryRouter><VmHeader vm={vm} config={config} clusterName="prod" canAct running={null}
    onAction={onAction} onConsole={() => {}} sections={[]} onSection={() => {}} proxmoxUrl="#" {...props} /></MemoryRouter>))
  return onAction
}
const click = (text: string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent === text)!.click())

it('describes the machine in one sentence', () => {
  expect(specs(vm, config, 'prod')).toBe('VM 104 sur pve1, cluster prod. Linux, 4 processeurs, 8 Go de mémoire.')
  expect(stateSentence(vm).text).toBe('En marche depuis 12 jours.')
  expect(stateSentence({ ...vm, status: 'stopped' }).text).toBe('Arrêtée.')
})

it('reads the disk, the network card and the boot order from the config', () => {
  expect(mainDisk(config)).toBe('scsi0, 64 Go sur local-zfs')
  expect(mac(config)).toBe('BC:24:11:5A:0E:31')
  expect(autostart(config)).toBe('Oui, en deuxième')
  expect(autostart({ onboot: 0 })).toBe('Non')
  expect(staticIp({ net0: 'name=eth0,bridge=vmbr0,ip=10.0.0.8/24' })).toBe('10.0.0.8')
  expect(staticIp({ net0: 'name=eth0,ip=dhcp' })).toBe('')
})

it('asks before a restart and quotes the note of the machine', () => {
  const onAction = header()
  click('Redémarrer')
  expect(onAction).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Redémarrer web-01 maintenant ? Note de cette machine : « Ne pas redémarrer en journée. »')
  click('Annuler')
  click('Redémarrer')
  act(() => (host.querySelector('[role=alertdialog] .btn.bp') as HTMLButtonElement).click())
  expect(onAction).toHaveBeenCalledWith('reboot')
})

it('shows only the console and the menu to a read-only account', () => {
  header({ canAct: false })
  const labels = [...host.querySelectorAll('button')].map(b => b.textContent)
  expect(labels).not.toContain('Redémarrer')
  expect(labels).not.toContain('Arrêter')
  expect(labels).toContain('Ouvrir la console')
})

it('says what is being done while Proxmox works', () => {
  header({ running: 'reboot' })
  expect(host.textContent).toContain('Redémarrage en cours.')
})

it('writes dates the way people say them', () => {
  const now = new Date(2026, 11, 14, 16, 0)
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime() / 1000
  expect(dayDate(at(14, 3), now)).toBe("Aujourd'hui, 03:00")
  expect(dayDate(at(13, 3), now)).toBe('Hier, 03:00')
  expect(dayDate(at(8, 3), now)).toBe('08/12, 03:00')
  expect(snapshotLine({ name: 'avant-maj', snaptime: at(14, 15, 2) }, now)).toBe("avant-maj, créé aujourd'hui à 15:02")
  expect(snapshotLine({ name: 'vieux', snaptime: at(8, 9) }, now)).toBe('vieux, créé le 08/12 à 09:00')
})
