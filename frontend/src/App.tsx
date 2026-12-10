import { useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { AuthGuard } from './components/auth/AuthGuard'
import Dashboard from './pages/Dashboard'
import Topology from './pages/Topology'
import VirtualMachines from './pages/VirtualMachines'
import VmDetail from './pages/VmDetail'
import Nodes from './pages/Nodes'
import Alerts from './pages/Alerts'
import Storage from './pages/Storage'
import Tasks from './pages/Tasks'
import Migration from './pages/Migration'
import Settings from './pages/Settings'
import Prometheus from './pages/Prometheus'
import Firewall from './pages/Firewall'
import UsersPage from './pages/Users'
import Scheduler from './pages/Scheduler'
import Audit from './pages/Audit'
import Login from './pages/Login'
import Provision from './pages/Provision'
import NetworkManager from './pages/NetworkManager'
import Pools from './pages/Pools'
import Templates from './pages/Templates'
import BackupPolicies from './pages/BackupPolicies'
import Heatmap from './pages/Heatmap'
import Terminal from './pages/Terminal'
import AddCluster from './pages/AddCluster'
import HypervisorOverview from './pages/HypervisorOverview'
import CrossMigration from './pages/CrossMigration'
import Ceph from './pages/Ceph'
import ZfsManager from './pages/ZfsManager'
import EventWebhooks from './pages/EventWebhooks'
import Capacity from './pages/Capacity'
import BackupHistory from './pages/BackupHistory'
import LiveMigration from './pages/LiveMigration'
import SdnManager from './pages/SdnManager'
import GpuManager from './pages/GpuManager'
import Reports from './pages/Reports'
import AnsibleRunner from './pages/AnsibleRunner'
import VncConsole from './pages/VncConsole'
import PluginMarketplace from './pages/PluginMarketplace'
// Phase 3 pages
import NodeHealth from './pages/NodeHealth'
import NotificationSettings from './pages/NotificationSettings'
import Kubernetes from './pages/Kubernetes'
import IPAM from './pages/IPAM'
import CostEstimator from './pages/CostEstimator'
import ApiKeys from './pages/ApiKeys'
import LogViewer from './pages/LogViewer'
import CreateVmWizard from './pages/CreateVmWizard'
import ServiceInventory from './pages/ServiceInventory'
import PostInstallScripts from './pages/PostInstallScripts'
import CredentialVault from './pages/CredentialVault'
import NodeMaintenance from './pages/NodeMaintenance'
import WireGuard from './pages/WireGuard'
import ZammadSettings from './pages/ZammadSettings'
import KnowledgeBase from './pages/KnowledgeBase'
import TotpSetup from './pages/TotpSetup'
import EventTimeline from './pages/EventTimeline'
import BackupCalendar from './pages/BackupCalendar'
import ChangeFreeze from './pages/ChangeFreeze'
import TerraformExport from './pages/TerraformExport'
import VmYaml from './pages/VmYaml'
import OidcSettings from './pages/OidcSettings'
import Assistant from './pages/Assistant'
import RollingUpdate from './pages/RollingUpdate'
import MultiTerminal from './pages/MultiTerminal'
import Clients from './pages/Clients'
import ClientPortal from './pages/ClientPortal'
import ApiDocs from './pages/ApiDocs'
import AlertRules from './pages/AlertRules'
import TechDocs from './pages/TechDocs'
// Sysadmin ops features
import SystemdServices from './pages/SystemdServices'
import ProcessMonitor from './pages/ProcessMonitor'
import PackageInventory from './pages/PackageInventory'
import UnixUsers from './pages/UnixUsers'
import CronManager from './pages/CronManager'
import PortScanner from './pages/PortScanner'
import BackupVerify from './pages/BackupVerify'
import Cmdb from './pages/Cmdb'
import ChangeLog from './pages/ChangeLog'
import VmFirewallPage from './pages/VmFirewallPage'
// Sysadmin features
import SlaOverview from './pages/SlaOverview'
import PatchManager from './pages/PatchManager'
import SslCerts from './pages/SslCerts'
import ConfigDrift from './pages/ConfigDrift'
import SshKeyInventory from './pages/SshKeyInventory'
import Runbooks from './pages/Runbooks'
import DrPlan from './pages/DrPlan'
import HwHealth from './pages/HwHealth'
import RestoreWizard from './pages/RestoreWizard'
import LogAggregation from './pages/LogAggregation'
import { getClusters } from './api/clusters'
import { useAppStore, DEMO_CLUSTERS } from './store/appStore'
import { AUTH_ENABLED, useAuthStore } from './store/authStore'

export default function App() {
  const setClusters = useAppStore(s => s.setClusters)
  const token = useAuthStore(s => s.token)
  const isClient = useAuthStore(s => s.user?.role === 'client')

  // Chargement des clusters réels au démarrage, puis à chaque connexion
  // Si le backend est indisponible, on bascule sur les clusters démo
  useEffect(() => {
    if (AUTH_ENABLED && (!token || isClient)) return
    getClusters()
      .then(data => { setClusters(data?.length ? data : DEMO_CLUSTERS) })
      .catch(() => { setClusters(DEMO_CLUSTERS) })
  }, [setClusters, token, isClient])

  return (
    <BrowserRouter>
      <Routes>
        {/* Page de connexion — hors layout */}
        <Route path="/login" element={<Login />} />
        {/* Portail client — hors layout admin */}
        <Route path="/portal" element={<AuthGuard><ClientPortal /></AuthGuard>} />

        {/* Layout principal — protégé par AuthGuard */}
        <Route element={<AuthGuard><AppLayout /></AuthGuard>}>
          <Route path="/"           element={<Dashboard />} />
          <Route path="/topology"   element={<Topology />} />
          <Route path="/vms"        element={<VirtualMachines />} />
          <Route path="/vms/:clusterId/:vmType/:vmid" element={<VmDetail />} />
          <Route path="/nodes"      element={<Nodes />} />
          <Route path="/alerts"     element={<Alerts />} />
          <Route path="/storage"    element={<Storage />} />
          <Route path="/tasks"      element={<Tasks />} />
          <Route path="/migration"        element={<Migration />} />
          <Route path="/cross-migration"  element={<CrossMigration />} />
          <Route path="/settings"   element={<Settings />} />
          <Route path="/prometheus" element={<Prometheus />} />
          <Route path="/firewall"   element={<Firewall />} />
          <Route path="/users"      element={<UsersPage />} />
          <Route path="/scheduler"            element={<Scheduler />} />
          <Route path="/audit"               element={<Audit />} />
          <Route path="/add-cluster"         element={<AddCluster />} />
          <Route path="/hypervisor-overview" element={<HypervisorOverview />} />
          <Route path="/ceph"           element={<Ceph />} />
          <Route path="/zfs"            element={<ZfsManager />} />
          <Route path="/event-webhooks" element={<EventWebhooks />} />
          <Route path="/capacity"       element={<Capacity />} />
          <Route path="/backup-history"    element={<BackupHistory />} />
          <Route path="/live-migration"    element={<LiveMigration />} />
          <Route path="/sdn"               element={<SdnManager />} />
          <Route path="/gpu"               element={<GpuManager />} />
          <Route path="/reports"           element={<Reports />} />
          <Route path="/ansible"           element={<AnsibleRunner />} />
          <Route path="/vnc"               element={<VncConsole />} />
          <Route path="/marketplace"       element={<PluginMarketplace />} />
          {/* Phase 3 routes */}
          <Route path="/node-health"        element={<NodeHealth />} />
          <Route path="/notifications"      element={<NotificationSettings />} />
          <Route path="/kubernetes"         element={<Kubernetes />} />
          <Route path="/ipam"               element={<IPAM />} />
          <Route path="/costs"              element={<CostEstimator />} />
          <Route path="/api-keys"           element={<ApiKeys />} />
          <Route path="/logs"               element={<LogViewer />} />
          <Route path="/create-vm"          element={<CreateVmWizard />} />
          <Route path="/inventory"          element={<ServiceInventory />} />
          <Route path="/postinstall"        element={<PostInstallScripts />} />
          {/* Phase 5 routes */}
          <Route path="/credentials"   element={<CredentialVault />} />
          <Route path="/maintenance"   element={<NodeMaintenance />} />
          <Route path="/wireguard"     element={<WireGuard />} />
          <Route path="/zammad"        element={<ZammadSettings />} />
          <Route path="/kb"            element={<KnowledgeBase />} />
          {/* Phase 6 routes */}
          <Route path="/totp-setup"       element={<TotpSetup />} />
          <Route path="/timeline"         element={<EventTimeline />} />
          <Route path="/backup-calendar"  element={<BackupCalendar />} />
          {/* Phase 7 routes */}
          <Route path="/change-freeze"    element={<ChangeFreeze />} />
          <Route path="/terraform"        element={<TerraformExport />} />
          <Route path="/vm-yaml"          element={<VmYaml />} />
          <Route path="/oidc-settings"    element={<OidcSettings />} />
          {/* Phase 8 routes */}
          <Route path="/assistant"        element={<Assistant />} />
          <Route path="/rolling-update"   element={<RollingUpdate />} />
          <Route path="/multi-terminal"   element={<MultiTerminal />} />
          <Route path="/terminal"         element={<Terminal />} />
          <Route path="/clients"           element={<Clients />} />
          {/* Sysadmin features */}
          <Route path="/sla"              element={<SlaOverview />} />
          <Route path="/patch-manager"    element={<PatchManager />} />
          <Route path="/ssl-certs"        element={<SslCerts />} />
          <Route path="/config-drift"     element={<ConfigDrift />} />
          <Route path="/ssh-keys"         element={<SshKeyInventory />} />
          <Route path="/runbooks"         element={<Runbooks />} />
          <Route path="/dr-plans"         element={<DrPlan />} />
          <Route path="/hw-health"        element={<HwHealth />} />
          <Route path="/restore-wizard"   element={<RestoreWizard />} />
          <Route path="/log-aggregation"  element={<LogAggregation />} />
          <Route path="/api-docs"           element={<ApiDocs />} />
          <Route path="/alert-rules"        element={<AlertRules />} />
          <Route path="/tech-docs"          element={<TechDocs />} />
          <Route path="/systemd-services"  element={<SystemdServices />} />
          <Route path="/process-monitor"   element={<ProcessMonitor />} />
          <Route path="/packages"          element={<PackageInventory />} />
          <Route path="/unix-users"        element={<UnixUsers />} />
          <Route path="/cron-manager"      element={<CronManager />} />
          <Route path="/port-scanner"      element={<PortScanner />} />
          <Route path="/backup-verify"     element={<BackupVerify />} />
          <Route path="/cmdb"              element={<Cmdb />} />
          <Route path="/change-log"        element={<ChangeLog />} />
          <Route path="/vm-firewall"       element={<VmFirewallPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
