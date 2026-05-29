import type { HypervisorType } from '../../api/types'

const HYPERVISOR_CONFIG: Record<HypervisorType, { label: string; color: string; bgColor: string }> = {
  proxmox: { label: 'Proxmox', color: '#e4a11b', bgColor: 'rgba(228,161,27,0.15)' },
  vmware:  { label: 'VMware',  color: '#61AFE0', bgColor: 'rgba(97,175,224,0.15)' },
  libvirt: { label: 'KVM',     color: '#22c55e', bgColor: 'rgba(34,197,94,0.15)' },
  xcpng:   { label: 'XCP-ng',  color: '#a855f7', bgColor: 'rgba(168,85,247,0.15)' },
  hyperv:  { label: 'Hyper-V', color: '#3b82f6', bgColor: 'rgba(59,130,246,0.15)' },
  docker:  { label: 'Docker',  color: '#0ea5e9', bgColor: 'rgba(14,165,233,0.15)' },
  aws:     { label: 'AWS EC2', color: '#f97316', bgColor: 'rgba(249,115,22,0.15)' },
}

interface HypervisorBadgeProps {
  type?: HypervisorType
}

export function HypervisorBadge({ type = 'proxmox' }: HypervisorBadgeProps) {
  const cfg = HYPERVISOR_CONFIG[type] ?? HYPERVISOR_CONFIG.proxmox
  return (
    <span
      className="text-[10px] font-bold px-1.5 py-0.5 rounded"
      style={{ color: cfg.color, backgroundColor: cfg.bgColor }}
    >
      {cfg.label}
    </span>
  )
}
