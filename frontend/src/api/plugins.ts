import api from './client'

export interface PluginSettingsField {
  key: string
  label: string
  type: 'string' | 'secret' | 'boolean' | 'number'
  required?: boolean
  default?: string | boolean | number
  placeholder?: string
}

export interface Plugin {
  id: string
  name: string
  version: string
  category: string
  description: string
  icon: string
  color: string
  enabled: boolean
  available: boolean
  missing_deps: string[]
  settings_schema: PluginSettingsField[]
  settings: Record<string, unknown>
  hooks: string[]
}

// Demo data complète
const DEMO_PLUGINS: Plugin[] = [
  { id: 'plugin-zammad',     name: 'Zammad',            version: '1.0.0', category: 'integrations', description: 'Ticketing & helpdesk Zammad : tickets auto sur alerte, onglet tickets par VM, widget dashboard.',  icon: 'ticket',    color: '#2563eb', enabled: false, available: true,  missing_deps: [], settings_schema: [{ key: 'url', label: 'URL Zammad', type: 'string', required: true, placeholder: 'https://zammad.mondomaine.com' }, { key: 'token', label: 'Token API', type: 'secret', required: true }], settings: {}, hooks: ['on_alert', 'on_maintenance_start'] },
  { id: 'plugin-pfsense',    name: 'pfSense',           version: '1.0.0', category: 'networking',   description: "Gestion pfSense depuis l'interface : interfaces, firewall, DHCP, routes via XML-RPC.",              icon: 'shield',    color: '#dc2626', enabled: false, available: true,  missing_deps: [], settings_schema: [], settings: {}, hooks: [] },
  { id: 'plugin-wireguard',  name: 'WireGuard',         version: '1.0.0', category: 'networking',   description: 'Configurer des tunnels WireGuard sur les nœuds Proxmox : génération de clés, gestion des peers.',   icon: 'radio',     color: '#7c3aed', enabled: false, available: true,  missing_deps: [], settings_schema: [{ key: 'default_port', label: 'Port par défaut', type: 'number', default: 51820 }, { key: 'default_subnet', label: 'Subnet par défaut', type: 'string', default: '10.8.0.0/24' }], settings: {}, hooks: [] },
  { id: 'plugin-ansible',    name: 'Ansible Runner',    version: '1.0.0', category: 'automation',   description: "Exécuter des playbooks Ansible sur vos VMs depuis l'interface, avec suivi des jobs en temps réel.", icon: 'terminal',  color: '#ea580c', enabled: false, available: true,  missing_deps: [], settings_schema: [{ key: 'ansible_path', label: 'Chemin ansible-playbook', type: 'string', default: 'ansible-playbook' }, { key: 'inventory_dir', label: 'Dossier inventaire', type: 'string', default: '/etc/ansible' }], settings: {}, hooks: [] },
  { id: 'plugin-ldap',       name: 'LDAP / Active Directory', version: '1.0.0', category: 'auth',  description: 'Authentification LDAP/AD en plus des comptes locaux. Nécessite le paquet Python ldap3.',            icon: 'users',     color: '#0891b2', enabled: false, available: false, missing_deps: ['ldap3'], settings_schema: [{ key: 'url', label: 'URL LDAP', type: 'string', required: true, placeholder: 'ldap://dc.mondomaine.com' }, { key: 'base_dn', label: 'Base DN', type: 'string', required: true }], settings: {}, hooks: ['on_login'] },
  { id: 'plugin-reports',    name: 'Rapports PDF / CSV', version: '1.0.0', category: 'reporting',  description: "Générer des rapports d'inventaire VMs et métriques nœuds en PDF ou CSV.",                          icon: 'file-text', color: '#16a34a', enabled: false, available: true,  missing_deps: [], settings_schema: [{ key: 'company_name', label: 'Nom société (PDF)', type: 'string', default: 'ArmonyProx' }], settings: {}, hooks: [] },
  { id: 'plugin-kubernetes', name: 'Kubernetes',        version: '1.0.0', category: 'containers',  description: 'Gérer les clusters Kubernetes hébergés sur Proxmox : pods, déploiements, services.',                icon: 'layers',    color: '#2563eb', enabled: false, available: false, missing_deps: ['kubernetes'], settings_schema: [{ key: 'kubeconfig', label: 'Kubeconfig (base64)', type: 'secret', required: false }], settings: {}, hooks: [] },
  { id: 'plugin-gpu',        name: 'GPU Passthrough',   version: '1.0.0', category: 'hardware',    description: 'Gérer le passthrough PCI/GPU sur les VMs QEMU : liste des devices, assignation.',                   icon: 'cpu',       color: '#7c3aed', enabled: false, available: true,  missing_deps: [], settings_schema: [], settings: {}, hooks: [] },
  { id: 'plugin-sdn',        name: 'SDN / VLAN Manager', version: '1.0.0', category: 'networking', description: 'Gérer les zones SDN et VNets Proxmox depuis l\'interface.',                                         icon: 'network',   color: '#0891b2', enabled: false, available: true,  missing_deps: [], settings_schema: [], settings: {}, hooks: [] },
  { id: 'plugin-ipam',       name: 'IPAM',              version: '1.0.0', category: 'networking',  description: 'Inventaire des adresses IP, ping status, sous-réseaux.',                                            icon: 'map-pin',   color: '#ea580c', enabled: false, available: true,  missing_deps: [], settings_schema: [], settings: {}, hooks: [] },
]

export const listPlugins = (): Promise<Plugin[]> =>
  api.get<Plugin[]>('/plugins').then(r => r.data).catch(() => DEMO_PLUGINS)

export const enablePlugin = (id: string): Promise<void> =>
  api.post(`/plugins/${id}/enable`).then(() => undefined)

export const disablePlugin = (id: string): Promise<void> =>
  api.post(`/plugins/${id}/disable`).then(() => undefined)

export const getPluginSettings = (id: string): Promise<Record<string, unknown>> =>
  api.get(`/plugins/${id}/settings`).then(r => r.data).catch(() => ({}))

export const savePluginSettings = (id: string, settings: Record<string, unknown>): Promise<void> =>
  api.put(`/plugins/${id}/settings`, settings).then(() => undefined)

// Rétrocompatibilité pour l'ancienne interface PluginInfo (hyperviseurs)
export interface PluginInfo { id: string; name: string; description: string; package: string; status: 'installed' | 'not_installed' | 'checking' }
export async function checkPlugin(id: string): Promise<{ status: string; version?: string }> {
  const r = await api.post(`/plugins/${id}/check`)
  return r.data
}
