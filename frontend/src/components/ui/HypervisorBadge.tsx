import type { HypervisorType } from '../../api/types'

const HYPERVISOR_CONFIG: Record<HypervisorType, { label: string; color: string; bgColor: string }> = {
  proxmox: { label: 'Proxmox', color: 'var(--warn)', bgColor: 'color-mix(in srgb, var(--warn) 15%, transparent)' },
  vmware:  { label: 'VMware',  color: 'var(--acc)', bgColor: 'color-mix(in srgb, var(--acc) 15%, transparent)' },
  libvirt: { label: 'KVM',     color: 'var(--ok)', bgColor: 'color-mix(in srgb, var(--ok) 15%, transparent)' },
  xcpng:   { label: 'XCP-ng',  color: 'var(--acc)', bgColor: 'color-mix(in srgb, var(--acc) 15%, transparent)' },
  hyperv:  { label: 'Hyper-V', color: 'var(--acc)', bgColor: 'color-mix(in srgb, var(--acc) 15%, transparent)' },
  docker:  { label: 'Docker',  color: 'var(--acc)', bgColor: 'color-mix(in srgb, var(--acc) 15%, transparent)' },
  aws:     { label: 'AWS EC2', color: 'var(--warn)', bgColor: 'color-mix(in srgb, var(--warn) 15%, transparent)' },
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
