import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { AuthGuard } from './components/auth/AuthGuard'
import { ToastContainer } from './components/ui/ToastContainer'
import Account from './pages/access/Account'
import Accounts from './pages/access/Accounts'
import ApiKeys from './pages/access/ApiKeys'
import Audit from './pages/access/Audit'
import ChangeFreeze from './pages/access/ChangeFreeze'
import CredentialVault from './pages/access/CredentialVault'
import Login from './pages/access/Login'
import OidcSettings from './pages/access/OidcSettings'
import UnixUsers from './pages/access/UnixUsers'
import UsersPage from './pages/access/Users'
import AnsibleRunner from './pages/automation/AnsibleRunner'
import Assistant from './pages/automation/Assistant'
import KnowledgeBase from './pages/automation/KnowledgeBase'
import PostInstallScripts from './pages/automation/PostInstallScripts'
import Prometheus from './pages/automation/Prometheus'
import Reports from './pages/automation/Reports'
import ServiceInventory from './pages/automation/ServiceInventory'
import TerraformExport from './pages/automation/TerraformExport'
import VmYaml from './pages/automation/VmYaml'
import ZammadSettings from './pages/automation/ZammadSettings'
import BackupCalendar from './pages/backups/BackupCalendar'
import BackupHistory from './pages/backups/BackupHistory'
import BackupVerify from './pages/backups/BackupVerify'
import Ceph from './pages/backups/Ceph'
import DrPlan from './pages/backups/DrPlan'
import EventTimeline from './pages/backups/EventTimeline'
import RestoreWizard from './pages/backups/RestoreWizard'
import Storage from './pages/backups/Storage'
import ZfsManager from './pages/backups/ZfsManager'
import ApiDocs from './pages/clients/ApiDocs'
import ClientPortal from './pages/clients/ClientPortal'
import Clients from './pages/clients/Clients'
import CostEstimator from './pages/clients/CostEstimator'
import TechDocs from './pages/clients/TechDocs'
import Capacity from './pages/machines/Capacity'
import ConsoleTab from './pages/machines/ConsoleTab'
import CreateVmWizard from './pages/machines/CreateVmWizard'
import CrossMigration from './pages/machines/CrossMigration'
import GpuManager from './pages/machines/GpuManager'
import Kubernetes from './pages/machines/Kubernetes'
import LiveMigration from './pages/machines/LiveMigration'
import Migration from './pages/machines/Migration'
import MultiTerminal from './pages/machines/MultiTerminal'
import Pools from './pages/machines/Pools'
import Tasks from './pages/machines/Tasks'
import Terminal from './pages/machines/Terminal'
import VirtualMachines from './pages/machines/VirtualMachines'
import VmDetail from './pages/machines/VmDetail'
import VncConsole from './pages/machines/VncConsole'
import AlertRules from './pages/monitoring/AlertRules'
import Alerts from './pages/monitoring/Alerts'
import ChangeLog from './pages/monitoring/ChangeLog'
import Cmdb from './pages/monitoring/Cmdb'
import EventWebhooks from './pages/monitoring/EventWebhooks'
import LogAggregation from './pages/monitoring/LogAggregation'
import LogViewer from './pages/monitoring/LogViewer'
import NotificationSettings from './pages/monitoring/NotificationSettings'
import Runbooks from './pages/monitoring/Runbooks'
import SlaOverview from './pages/monitoring/SlaOverview'
import Firewall from './pages/network/Firewall'
import IPAM from './pages/network/IPAM'
import NetworkManager from './pages/network/NetworkManager'
import PortScanner from './pages/network/PortScanner'
import SdnManager from './pages/network/SdnManager'
import SshKeyInventory from './pages/network/SshKeyInventory'
import SslCerts from './pages/network/SslCerts'
import WireGuard from './pages/network/WireGuard'
import ConfigDrift from './pages/nodes/ConfigDrift'
import CronManager from './pages/nodes/CronManager'
import HwHealth from './pages/nodes/HwHealth'
import NodeHealth from './pages/nodes/NodeHealth'
import NodeMaintenance from './pages/nodes/NodeMaintenance'
import Nodes from './pages/nodes/Nodes'
import PackageInventory from './pages/nodes/PackageInventory'
import PatchManager from './pages/nodes/PatchManager'
import ProcessMonitor from './pages/nodes/ProcessMonitor'
import RollingUpdate from './pages/nodes/RollingUpdate'
import Scheduler from './pages/nodes/Scheduler'
import SystemdServices from './pages/nodes/SystemdServices'
import AllPages from './pages/overview/AllPages'
import Dashboard from './pages/overview/Dashboard'
import HypervisorOverview from './pages/overview/HypervisorOverview'
import Topology from './pages/overview/Topology'
import AddCluster from './pages/settings/AddCluster'
import PluginMarketplace from './pages/settings/PluginMarketplace'
import Settings from './pages/settings/Settings'
import NotFound from './pages/errors/NotFound'
// Sysadmin ops features
// Sysadmin features

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Page de connexion — hors layout */}
        <Route path="/login" element={<Login />} />
        {/* Portail client — hors layout admin */}
        <Route path="/portal" element={<AuthGuard><ClientPortal /></AuthGuard>} />

        {/* Console VNC dans son onglet */}
        <Route path="/console" element={<AuthGuard><ConsoleTab /></AuthGuard>} />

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
          <Route path="/pages"      element={<AllPages />} />
          <Route path="/prometheus" element={<Prometheus />} />
          <Route path="/firewall"   element={<Firewall />} />
          <Route path="/users"      element={<UsersPage />} />
          <Route path="/scheduler"            element={<Scheduler />} />
          <Route path="/audit"               element={<Audit />} />
          <Route path="/add-cluster"         element={<AddCluster />} />
          <Route path="/edit-cluster/:id"    element={<AddCluster />} />
          <Route path="/hypervisor-overview" element={<HypervisorOverview />} />
          <Route path="/ceph"           element={<Ceph />} />
          <Route path="/zfs"            element={<ZfsManager />} />
          <Route path="/event-webhooks" element={<EventWebhooks />} />
          <Route path="/capacity"       element={<Capacity />} />
          <Route path="/backup-history"    element={<BackupHistory />} />
          <Route path="/live-migration"    element={<LiveMigration />} />
          <Route path="/network"           element={<NetworkManager />} />
          <Route path="/pools"             element={<Pools />} />
          <Route path="/sdn"               element={<SdnManager />} />
          <Route path="/gpu"               element={<GpuManager />} />
          <Route path="/reports"           element={<Reports />} />
          <Route path="/ansible"           element={<AnsibleRunner />} />
          <Route path="/vnc"               element={<VncConsole />} />
          <Route path="/marketplace"       element={<PluginMarketplace />} />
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
          <Route path="/credentials"   element={<CredentialVault />} />
          <Route path="/maintenance"   element={<NodeMaintenance />} />
          <Route path="/wireguard"     element={<WireGuard />} />
          <Route path="/zammad"        element={<ZammadSettings />} />
          <Route path="/kb"            element={<KnowledgeBase />} />
          <Route path="/account"          element={<Account />} />
          <Route path="/timeline"         element={<EventTimeline />} />
          <Route path="/backup-calendar"  element={<BackupCalendar />} />
          <Route path="/change-freeze"    element={<ChangeFreeze />} />
          <Route path="/terraform"        element={<TerraformExport />} />
          <Route path="/vm-yaml"          element={<VmYaml />} />
          <Route path="/accounts"         element={<Accounts />} />
          <Route path="/oidc-settings"    element={<OidcSettings />} />
          <Route path="/assistant"        element={<Assistant />} />
          <Route path="/rolling-update"   element={<RollingUpdate />} />
          <Route path="/multi-terminal"   element={<MultiTerminal />} />
          <Route path="/terminal"         element={<Terminal />} />
          <Route path="/clients"           element={<Clients />} />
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
          <Route path="*"                 element={<NotFound />} />
        </Route>
      </Routes>
      <ToastContainer />
    </BrowserRouter>
  )
}
