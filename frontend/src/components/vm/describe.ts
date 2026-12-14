import type { Vm } from '../../api/types'

/** Proxmox VM or container configuration, as read from the API */
export type VmConf = Record<string, unknown>

const OS: Record<string, string> = {
  l26: 'Linux', l24: 'Linux 2.4', win11: 'Windows 11', win10: 'Windows 10', win8: 'Windows 8', win7: 'Windows 7',
  wvista: 'Windows Vista', wxp: 'Windows XP', w2k8: 'Windows Server 2008', w2k: 'Windows 2000', solaris: 'Solaris',
  debian: 'Debian', ubuntu: 'Ubuntu', centos: 'CentOS', fedora: 'Fedora', alpine: 'Alpine', archlinux: 'Arch Linux',
  opensuse: 'openSUSE', gentoo: 'Gentoo', nixos: 'NixOS', devuan: 'Devuan', rocky: 'Rocky Linux', almalinux: 'AlmaLinux',
}
const ORDINAL = ['', 'premier', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième']

const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v))
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const fr = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })

export const osName = (c: VmConf | null) => OS[str(c?.ostype)] ?? ''

export function cores(vm: Vm, c: VmConf | null) {
  const n = c?.cores ? num(c.cores) * (num(c.sockets) || 1) : vm.maxcpu
  return n ? `${n} ${n > 1 ? 'processeurs' : 'processeur'}` : ''
}

/** « 8 Go de mémoire », d'après la configuration (en Mo) */
export function memory(vm: Vm, c: VmConf | null) {
  const mb = num(c?.memory)
  const go = mb ? mb / 1024 : vm.maxmem / 1024 ** 3
  return go ? `${fr(go)} Go de mémoire` : ''
}

/** « En marche depuis 12 jours. VM 104 sur pve1, cluster prod. Debian, 4 processeurs, 8 Go de mémoire. » */
export function specs(vm: Vm, c: VmConf | null, clusterName: string) {
  const what = `${vm.type === 'lxc' ? 'Conteneur' : 'VM'} ${vm.vmid} sur ${vm.node}, cluster ${clusterName}.`
  const parts = [osName(c), cores(vm, c), memory(vm, c)].filter(Boolean)
  return parts.length ? `${what} ${parts.join(', ')}.` : what
}

const DISK_KEYS = /^(scsi|virtio|sata|ide)\d+$|^rootfs$|^mp\d+$/

/** Premier disque : « scsi0, 64 Go sur local-zfs » (le lecteur CD est ignoré) */
export function mainDisk(c: VmConf | null) {
  if (!c) return ''
  const key = Object.keys(c).filter(k => DISK_KEYS.test(k) && !/media=cdrom/.test(str(c[k])))
    .sort((a, b) => (a === 'rootfs' ? -1 : b === 'rootfs' ? 1 : a.localeCompare(b, 'en', { numeric: true })))[0]
  if (!key) return ''
  const value = str(c[key])
  const storage = value.split(':')[0]
  const size = value.match(/size=(\d+(?:\.\d+)?)([KMGT])/)
  const go = size ? Number(size[1]) * { K: 1 / 1024 ** 2, M: 1 / 1024, G: 1, T: 1024 }[size[2] as 'K' | 'M' | 'G' | 'T'] : 0
  return `${key}${go ? `, ${fr(go)} Go` : ''}${storage ? ` sur ${storage}` : ''}`
}

const net0 = (c: VmConf | null) => str(c?.net0)

/** Adresse MAC de la première carte réseau */
export const mac = (c: VmConf | null) => net0(c).match(/([0-9A-F]{2}(?::[0-9A-F]{2}){5})/i)?.[1]?.toUpperCase() ?? ''

/** Adresse IP fixe d'un conteneur (Proxmox ne la connaît pas pour une VM sans agent) */
export const staticIp = (c: VmConf | null) => {
  const ip = net0(c).match(/(?:^|,)ip=([^,]+)/)?.[1] ?? ''
  return ip && ip !== 'dhcp' && ip !== 'manual' ? ip.replace(/\/\d+$/, '') : ''
}

/** « Oui, en deuxième », « Oui », « Non » */
export function autostart(c: VmConf | null) {
  if (!c) return ''
  if (!num(c.onboot)) return 'Non'
  const order = num(str(c.startup).match(/order=(\d+)/)?.[1])
  return order ? `Oui, en ${ORDINAL[order] ?? `position ${order}`}` : 'Oui'
}

export const note = (c: VmConf | null) => str(c?.description).trim()
