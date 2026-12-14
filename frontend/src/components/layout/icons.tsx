import { useId } from 'react'
import { Archive, Bell, Grid, Home, Moon, Search, Sun } from '../ui/icon'

// Icônes du menu et de la barre du téléphone, en Papicons
export const SearchIcon = ({ size = 16 }: { size?: number }) => <Search size={size} />
export const MoonIcon = ({ className }: { className?: string }) => <Moon size={20} className={className} />
export const SunIcon = ({ className }: { className?: string }) => <Sun size={20} className={className} />
export const HomeIcon = () => <Home size={22} />
export const BackupsIcon = () => <Archive size={22} />
export const AlertsIcon = () => <Bell size={22} />
export const PagesIcon = () => <Grid size={22} />
// Papicons n'a pas de serveur : deux baies pleines, dans le même style
export const MachinesIcon = () => (
  <svg className="ico" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="3" y="3.5" width="18" height="7" rx="2.5" opacity=".35" /><rect x="3" y="13.5" width="18" height="7" rx="2.5" />
    <circle cx="7" cy="7" r="1.2" /><circle cx="7" cy="17" r="1.2" fill="var(--surf)" />
  </svg>
)

/** Logo d'Harmony : l'anneau et le point (fichier fourni par Arnaud) */
export function Logo({ size = 24 }: { size?: number }) {
  // Own gradient ids: a gradient defined in a hidden logo (menu on a phone) would not show
  const id = useId().replace(/:/g, '')
  return (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="flex-shrink-0">
    <defs>
      <linearGradient id={`r${id}`} x1="256" y1="6" x2="256" y2="506" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#36a6d8" /><stop offset="0.2" stopColor="#2f9dd1" /><stop offset="0.5" stopColor="#217cb4" />
        <stop offset="0.8" stopColor="#0e4c8f" /><stop offset="1" stopColor="#073f86" />
      </linearGradient>
      <linearGradient id={`d${id}`} x1="208.6" y1="303.4" x2="303.4" y2="208.6" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#0a5fa3" /><stop offset="0.46" stopColor="#1470b1" /><stop offset="0.54" stopColor="#1683be" /><stop offset="1" stopColor="#1e8cc6" />
      </linearGradient>
    </defs>
    <path fill={`url(#r${id})`} d="M60.83 99.76L221.95 99.76C263.33 99.76 417.89 146.12 402.21 279.67C400.00 298.48 356.26 375.31 363.36 360.35L483.18 360.35A250.00 250.00 0 0 0 60.83 99.76ZM451.17 412.24L290.05 412.24C248.67 412.24 94.11 365.88 109.79 232.33C112.00 213.52 155.74 136.69 148.64 151.65L28.82 151.65A250.00 250.00 0 0 0 451.17 412.24Z" />
    <circle cx="256" cy="256" r="67.74" fill={`url(#d${id})`} />
  </svg>
  )
}
