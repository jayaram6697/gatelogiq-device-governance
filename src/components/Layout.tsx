import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Bell,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileBarChart,
  FileText,
  LayoutDashboard,
  Menu,
  MonitorSmartphone,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { acknowledgeMockAlert, deviceRecords, writeAuditEvent } from '../data/deviceStore'
import { accessPolicyRecords } from '../data/policyStore'
import { alerts, mdmProviders, tenants, users, workspaces } from '../data/mockData'
import type { AlertType } from '../types'
import { formatAdminTime } from '../pages/mdmUtils'

type SidebarItem = {
  label: string
  to: string
  path: string
  icon: LucideIcon
  activeTab?: string
  permission?: string
  platformAdminOnly?: boolean
  matchChildren?: boolean
}

const menuGroups: Array<{ heading: string; items: SidebarItem[] }> = [
  {
    heading: 'OVERVIEW',
    items: [{ label: 'Dashboard', to: '/', path: '/', icon: LayoutDashboard }],
  },
  {
    heading: 'GOVERNANCE',
    items: [
      { label: 'Devices', to: '/devices', path: '/devices', icon: MonitorSmartphone, matchChildren: true },
      { label: 'Approvals Queue', to: '/approvals', path: '/approvals', icon: ClipboardCheck },
      { label: 'Compliance Rules', to: '/policies?tab=compliance', path: '/policies', icon: ShieldCheck, activeTab: 'compliance' },
      { label: 'PWAs', to: '/policies?tab=pwa', path: '/policies', icon: AppWindow, activeTab: 'pwa' },
    ],
  },
  {
    heading: 'MONITORING',
    items: [
      { label: 'Tracking', to: '/policies?tab=tracking', path: '/policies', icon: Activity, activeTab: 'tracking' },
      { label: 'Alerts', to: '/audit?tab=alerts', path: '/audit', icon: Bell, activeTab: 'alerts' },
      { label: 'Audit Logs', to: '/audit?tab=audit', path: '/audit', icon: FileText, activeTab: 'audit' },
      { label: 'Reports', to: '/audit?tab=reports', path: '/audit', icon: FileBarChart, activeTab: 'reports' },
    ],
  },
  {
    heading: 'SETTINGS',
    items: [
      { label: 'MDM Settings', to: '/settings?tab=mdm', path: '/settings', icon: Settings, activeTab: 'mdm', permission: 'settings.manage' },
      { label: 'Admin Access', to: '/settings/admin-access', path: '/settings/admin-access', icon: UserPlus, platformAdminOnly: true },
    ],
  },
]

function activeTabForPath(path: string, requestedTab: string | null) {
  const tab = requestedTab?.toLowerCase() ?? ''
  if (path === '/policies') {
    if (tab === 'pwa' || tab === 'access') return 'pwa'
    if (tab === 'tracking') return 'tracking'
    return 'compliance'
  }
  if (path === '/audit') return tab === 'alerts' || tab === 'reports' ? tab : 'audit'
  if (path === '/settings') return tab === 'mdm' || tab === 'integrations' ? 'mdm' : ''
  return ''
}

function isSidebarItemActive(item: SidebarItem, pathname: string, requestedTab: string | null) {
  if (item.label === 'Alerts' && pathname === '/alerts') return true
  const matchesPath = item.path === '/'
    ? pathname === '/'
    : item.matchChildren
      ? pathname === item.path || pathname.startsWith(`${item.path}/`)
      : pathname === item.path
  if (!matchesPath) return false
  if (item.activeTab) return activeTabForPath(item.path, requestedTab) === item.activeTab
  return true
}

function alertGroup(type: AlertType) {
  if (type === 'approval_needed') return 'Approval request'
  if (type === 'compliance_failed' || type === 'policy_violation') return 'Compliance'
  if (['stale_provider', 'provider_error', 'device_not_seen'].includes(type)) return 'Sync'
  if (['command_failed', 'retired_device_active'].includes(type)) return 'Command result'
  return 'Security'
}

const environmentMode = import.meta.env.MODE.toLowerCase()
const environmentName = environmentMode === 'production'
  ? 'Production'
  : environmentMode === 'staging'
    ? 'Staging'
    : 'Development'
const environmentShortName = environmentName === 'Production'
  ? 'Prod'
  : environmentName === 'Staging'
    ? 'Stage'
    : 'Dev'

export function Layout() {
  const { user, signOut } = useAuth()
  const canSwitchTenants = user?.role.permissions.includes('tenants.manage') ?? false
  const [menuOpen, setMenuOpen] = useState(false)
  const [tenantId, setTenantId] = useState(() => canSwitchTenants ? tenants[0]?.id ?? '' : user?.tenant_id ?? '')
  const [workspaceId, setWorkspaceId] = useState(workspaces[0].id)
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState('')
  const [alertReason, setAlertReason] = useState('')
  const [alertError, setAlertError] = useState('')
  const [alertRevision, setAlertRevision] = useState(0)
  const [adminMenuOpen, setAdminMenuOpen] = useState(false)
  const [supportMode, setSupportMode] = useState(false)
  const [supportReason, setSupportReason] = useState('')
  const [supportError, setSupportError] = useState('')
  const [supportUntil, setSupportUntil] = useState<number | null>(null)
  const [registryVersion, setRegistryVersion] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [securityDismissed, setSecurityDismissed] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const requestedMenuTab = new URLSearchParams(location.search).get('tab')
  const visibleMenuGroups = menuGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      (!item.permission || (user?.role.permissions.includes(item.permission) ?? false)) &&
      (!item.platformAdminOnly || user?.role.id === 'role-platform-admin'),
    ),
  })).filter((group) => group.items.length > 0)

  const availableTenants = canSwitchTenants ? tenants : tenants.filter((tenant) => tenant.id === user?.tenant_id)
  const activeTenant = availableTenants.find((tenant) => tenant.id === tenantId) ?? availableTenants[0]
  const availableWorkspaces = workspaces.filter((workspace) => workspace.tenantId === activeTenant?.id)
  const activeWorkspace =
    availableWorkspaces.find((workspace) => workspace.id === workspaceId) ?? availableWorkspaces[0]
  const activeWorkspaceId = activeWorkspace?.id ?? ''
  const visibleAlerts = alerts.filter((alert) => alert.tenant_id === tenantId && alert.workspace_id === activeWorkspaceId)
  const unreadCount = visibleAlerts.filter((alert) => alert.unread).length
  const searchResults = (() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return []
    return deviceRecords.filter((device) => {
      if (device.tenant_id !== tenantId) return false
      const assigned = users.find((user) => user.id === device.assigned_user_id)
      return `${device.device_id} ${device.name} ${device.provider_device_id} ${assigned?.name ?? ''} ${assigned?.email ?? ''}`
        .toLowerCase()
        .includes(query)
    }).slice(0, 8)
  })()

  useEffect(() => {
    if (mobileSearchOpen) searchInputRef.current?.focus()
  }, [mobileSearchOpen])

  useEffect(() => {
    const openGlobalSearch = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"]'))) return
      event.preventDefault()
      setMobileSearchOpen(true)
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', openGlobalSearch)
    return () => window.removeEventListener('keydown', openGlobalSearch)
  }, [])

  useEffect(() => {
    const refreshRegistry = () => setRegistryVersion((value) => value + 1)
    window.addEventListener('mdm-admin-data-updated', refreshRegistry)
    return () => window.removeEventListener('mdm-admin-data-updated', refreshRegistry)
  }, [])

  useEffect(() => {
    const initialTimer = window.setTimeout(() => setCurrentTime(Date.now()), 0)
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000)
    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!supportMode || supportUntil === null) return
    const remaining = Math.max(0, supportUntil - currentTime)
    const timer = window.setTimeout(() => {
      writeAuditEvent({
        tenant_id: tenantId,
        workspace_id: activeWorkspaceId,
        action: 'support_mode.disable',
        target_type: 'tenant',
        target_id: tenantId,
        reason: 'Time-limited support mode expired.',
        before: { support_mode: true },
        after: { support_mode: false },
        metadata: { expired: true },
      })
      setSupportMode(false)
      setSupportUntil(null)
    }, remaining)
    return () => window.clearTimeout(timer)
  }, [supportMode, supportUntil, tenantId, activeWorkspaceId, currentTime])

  const closeMenu = () => setMenuOpen(false)

  const acknowledgeAlert = () => {
    if (!alertReason.trim()) {
      setAlertError('Enter a reason to acknowledge this alert.')
      return
    }
    if (!acknowledgeMockAlert(acknowledgingAlertId, alertReason)) {
      setAlertError('This alert is no longer open. Refresh the notification panel.')
      return
    }
    setAcknowledgingAlertId('')
    setAlertReason('')
    setAlertError('')
    setAlertRevision((value) => value + 1)
  }

  const updateSupportMode = () => {
    if (!user || !user.role.permissions.includes('settings.manage')) return
    if (!supportReason.trim()) {
      setSupportError('Enter a reason for changing support mode.')
      return
    }
    const enabling = !supportMode
    writeAuditEvent({
      tenant_id: tenantId,
      workspace_id: activeWorkspaceId,
      action: enabling ? 'support_mode.enable' : 'support_mode.disable',
      target_type: 'tenant',
      target_id: tenantId,
      reason: supportReason,
      before: { support_mode: supportMode },
      after: { support_mode: enabling, expires_in_minutes: enabling ? 30 : null },
      metadata: { support_actor: user.id },
    })
    setSupportMode(enabling)
    setSupportUntil(enabling ? Date.now() + 30 * 60 * 1000 : null)
    setSupportReason('')
    setSupportError('')
  }

  const staleProviders = mdmProviders.filter((provider) =>
    provider.status !== 'connected' ||
    !provider.last_sync_at ||
    currentTime - new Date(provider.last_sync_at).getTime() > 24 * 60 * 60 * 1000,
  )
  const tenantPolicy = accessPolicyRecords.find((policy) => policy.tenant_id === tenantId && policy.workspace_id === activeWorkspaceId)
  const workspaceDevices = deviceRecords.filter((device) => device.tenant_id === tenantId && device.workspace_id === activeWorkspaceId)
  const policyFailed = Boolean((tenantPolicy && (!tenantPolicy.enabled || !tenantPolicy.allowed)) ||
    workspaceDevices.some((device) => device.compliance_state === 'noncompliant'))
  const securityMessages = [
    activeTenant?.status === 'suspended' ? 'Tenant is suspended; protected access must remain blocked.' : '',
    staleProviders.length ? `Stale or unavailable MDM integration: ${staleProviders.map((provider) => provider.name).join(', ')}.` : '',
    policyFailed ? 'Policy failure detected: review access policy and non-compliant devices.' : '',
    supportMode ? `Privileged support mode is active until ${supportUntil ? formatAdminTime(new Date(supportUntil).toISOString()) : 'disabled'}.` : '',
  ].filter(Boolean)
  const securitySummary = securityMessages.join(' ')

  if (!user) return null
  if (!activeTenant) return <main className="content error-state" role="alert">Your account is not assigned to an active company. Contact your platform administrator.</main>

  return (
    <div className="app-shell">
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand-row">
          <NavLink className="brand" to="/" onClick={closeMenu}>
            <span className="sidebar-brand-mark" aria-hidden="true"><ShieldCheck size={19} /></span>
            <span className="sidebar-brand-copy"><span>GateLogiq</span><small>Enterprise MDM</small></span>
          </NavLink>
          <button className="icon-button close-menu sidebar-collapse" type="button" aria-label="Close menu" onClick={closeMenu}><ChevronLeft size={17} aria-hidden="true" /></button>
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {visibleMenuGroups.map((group) => <section className="sidebar-nav-group" key={group.heading} aria-label={group.heading.toLowerCase()}>
            <h2 className="sidebar-group-heading"><span className="sidebar-group-dot" aria-hidden="true" />{group.heading}</h2>
            <div className="sidebar-group-items">
              {group.items.map((item) => {
                const Icon = item.icon
                const isActive = isSidebarItemActive(item, location.pathname, requestedMenuTab)
                return <Link
                  key={item.label}
                  to={item.to}
                  className={isActive ? 'nav-item active' : 'nav-item'}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  title={item.label}
                  onClick={closeMenu}
                >
                  <span className="nav-item-icon"><Icon size={16} aria-hidden="true" /></span>
                  <span className="nav-item-label">{item.label}</span>
                  {isActive && <ChevronRight className="nav-item-chevron" size={14} aria-hidden="true" />}
                </Link>
              })}
            </div>
          </section>)}
        </nav>
        <div className="sidebar-footer" aria-label="Policy engine status">
          <span className="sidebar-footer-dot" aria-hidden="true" />
          <span className="sidebar-footer-label">Policy engine synced</span>
          <span className="sidebar-footer-live">LIVE</span>
        </div>
      </aside>

      {menuOpen && <button className="sidebar-backdrop" type="button" aria-label="Close menu" onClick={closeMenu} />}

      <div className="main-area">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={22} /></button>
          <div className={`global-search-wrap${mobileSearchOpen ? ' mobile-search-open' : ''}`}>
            <button
              className="mobile-search-toggle icon-button"
              type="button"
              aria-label={mobileSearchOpen ? 'Close global search' : 'Open global search'}
              aria-controls="global-search-input"
              aria-expanded={mobileSearchOpen}
              onClick={() => {
                if (mobileSearchOpen) setSearchQuery('')
                setMobileSearchOpen((open) => !open)
              }}
            >
              {mobileSearchOpen ? <X size={18} aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
            </button>
            <label className="search-box">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">Global search</span>
              <input id="global-search-input" ref={searchInputRef} type="search" placeholder="Search device, provider ID or user" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearchQuery('')
                  setMobileSearchOpen(false)
                }
                if (event.key === 'Enter' && searchResults[0]) {
                  navigate(`/devices/${searchResults[0].device_id}?workspaceId=${searchResults[0].workspace_id}`)
                  setSearchQuery('')
                  setMobileSearchOpen(false)
                }
              }} />
            </label>
            {searchQuery.trim() && <div className="global-search-results" role="listbox" aria-label="Device search results">
              {searchResults.length ? searchResults.map((device) => {
                const assigned = users.find((user) => user.id === device.assigned_user_id)
                return <Link key={device.device_id} role="option" to={`/devices/${device.device_id}?workspaceId=${device.workspace_id}`} onClick={() => {
                  setSearchQuery('')
                  setMobileSearchOpen(false)
                }}>
                  <strong>{device.name}</strong><small>{device.device_id} · {device.provider_device_id}</small><small>Assigned user: {assigned?.name ?? 'Unassigned'}</small>
                </Link>
              }) : <p>No devices match this tenant search.</p>}
            </div>}
          </div>

          <span className="environment-indicator" data-environment={environmentName.toLowerCase()} aria-label={`Environment: ${environmentName}`}>
            <span className="environment-dot" aria-hidden="true" />
            <span className="environment-label-full">{environmentName}</span>
            <span className="environment-label-short">{environmentShortName}</span>
          </span>

          <div className="scope-menu-anchor" onKeyDown={(event) => {
            if (event.key === 'Escape') setScopeMenuOpen(false)
          }}>
            <button
              className="scope-control-button"
              type="button"
              aria-label={`Tenant and workspace: ${activeTenant.name} / ${activeWorkspace?.name ?? 'No workspace'}. Change scope`}
              aria-expanded={scopeMenuOpen}
              aria-controls="scope-menu-panel"
              onClick={() => setScopeMenuOpen((open) => !open)}
            >
              <Building2 className="scope-icon" size={16} aria-hidden="true" />
              <span className="scope-label-full">{activeTenant.name} / {activeWorkspace?.name}</span>
              <span className="scope-label-compact">{activeTenant.name.split(/\s+/)[0]} / {activeWorkspace?.name}</span>
              <span className="scope-label-mini">{activeTenant.name.split(/\s+/)[0]} / {activeWorkspace?.name?.split(/\s+/)[0]}</span>
              <ChevronDown className="scope-chevron" size={16} aria-hidden="true" />
            </button>
            {scopeMenuOpen && <section className="scope-menu-panel" id="scope-menu-panel" aria-label="Change tenant or workspace">
              {canSwitchTenants ? <label>Tenant
                <select value={activeTenant.id} onChange={(event) => {
                  const nextTenantId = event.target.value
                  setTenantId(nextTenantId)
                  const firstWorkspace = workspaces.find((workspace) => workspace.tenantId === nextTenantId)
                  if (firstWorkspace) setWorkspaceId(firstWorkspace.id)
                }}>
                  {availableTenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                </select>
              </label> : <div className="scope-menu-fixed"><span>Company</span><strong>{activeTenant.name}</strong></div>}
              <label>Workspace
                <select value={activeWorkspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
                  {availableWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
                </select>
              </label>
            </section>}
          </div>

          <div className="notification-anchor">
            <button className="icon-button alert-button" type="button" aria-label={`Notifications, ${unreadCount} unread`} aria-expanded={notificationOpen} onClick={() => setNotificationOpen((open) => !open)}>
              <Bell size={20} />
              {unreadCount > 0 && <span className="alert-count">{unreadCount}</span>}
            </button>
            {notificationOpen && <section className="notification-panel" aria-label="Notification centre">
              <div className="notification-panel-heading"><h2>Notifications</h2><span>{unreadCount} unread</span></div>
              {visibleAlerts.filter((alert) => alert.status === 'open').slice(0, 6).map((alert) => <article className="notification-item" key={alert.id}>
                <div><strong>{alert.title}</strong><small>{alertGroup(alert.type)} · {alert.severity} · {formatAdminTime(alert.created_at)}</small><p>{alert.message}</p></div>
                {alert.device_id && <Link to={`/devices/${alert.device_id}?workspaceId=${alert.workspace_id}`} onClick={() => setNotificationOpen(false)}>Open</Link>}
                <button type="button" className="table-action" onClick={() => { setAcknowledgingAlertId(alert.id); setAlertReason(''); setAlertError('') }}>Acknowledge</button>
              </article>)}
              {visibleAlerts.filter((alert) => alert.status === 'open').length === 0 && <p className="muted-copy">No open alerts in this scope.</p>}
              <Link className="notification-all-link" to="/audit?tab=alerts" onClick={() => setNotificationOpen(false)}>Open full Alerts view</Link>
              {acknowledgingAlertId && <div className="notification-ack-form">
                <label>Reason<textarea value={alertReason} onChange={(event) => { setAlertReason(event.target.value); setAlertError('') }} /></label>
                {alertError && <p className="validation-message" role="alert">{alertError}</p>}
                <button type="button" className="primary-button" onClick={acknowledgeAlert}>Confirm acknowledgement</button>
              </div>}
              <span className="sr-only" aria-live="polite">{alertRevision ? `${alertRevision} alerts acknowledged.` : ''}</span>
            </section>}
          </div>

          <span className="topbar-divider" aria-hidden="true" />

          <div className="admin-menu-anchor">
            <button className="user-menu" type="button" aria-label="User menu" aria-expanded={adminMenuOpen} onClick={() => setAdminMenuOpen((open) => !open)}>
              <span className="avatar" aria-hidden="true">{user.name.charAt(0)}</span>
              <span className="user-copy user-role-copy">
                <span className="user-email-text">{user.email}</span>
                <span className="user-role-badge">{user.role.name}</span>
              </span>
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            {adminMenuOpen && <section className="admin-menu-panel" aria-label="Administrator options">
              <div className="user-identity"><strong>{user.name}</strong><span>{user.role.name}</span></div>
              {user.role.permissions.includes('settings.manage') && <>
                <strong>Privileged support access</strong>
                <p>Time-limited to 30 minutes and recorded in the audit log.</p>
                <label>Reason<textarea value={supportReason} onChange={(event) => { setSupportReason(event.target.value); setSupportError('') }} /></label>
                {supportError && <p className="validation-message" role="alert">{supportError}</p>}
                <button type="button" className={supportMode ? 'secondary-button' : 'primary-button'} onClick={updateSupportMode}>
                  {supportMode ? 'End support mode' : 'Enable support mode'}
                </button>
              </>}
              <button type="button" className="secondary-button" onClick={() => { setAdminMenuOpen(false); signOut() }}>Sign out</button>
            </section>}
          </div>
        </header>

        {securitySummary && !securityDismissed && <section className="security-banner" role="alert" aria-label="Security warning">
          <span className="security-banner-icon" aria-hidden="true">{location.pathname === '/devices' || (location.pathname === '/policies' && ['pwa', 'tracking'].includes(activeTabForPath(location.pathname, requestedMenuTab))) || (location.pathname === '/audit' && ['audit', 'alerts', 'reports'].includes(activeTabForPath(location.pathname, requestedMenuTab))) || (location.pathname === '/settings' && activeTabForPath(location.pathname, requestedMenuTab) === 'mdm') ? <AlertTriangle size={17} /> : <ShieldAlert size={17} />}</span>
          <strong>{location.pathname === '/devices' || (location.pathname === '/policies' && ['compliance', 'pwa', 'tracking'].includes(activeTabForPath(location.pathname, requestedMenuTab))) || (location.pathname === '/audit' && ['audit', 'alerts', 'reports'].includes(activeTabForPath(location.pathname, requestedMenuTab))) || (location.pathname === '/settings' && activeTabForPath(location.pathname, requestedMenuTab) === 'mdm') ? 'Security alert:' : 'Security alert'}</strong>
          <span className="security-banner-message" title={securitySummary}>{securitySummary}</span>
          <Link to="/audit?tab=alerts" className="security-review-link">Review</Link>
          <button className="security-dismiss-button" type="button" aria-label="Dismiss security notice" onClick={() => setSecurityDismissed(true)}><X size={16} aria-hidden="true" /></button>
        </section>}

        <main className={location.pathname === '/' ? 'content dashboard-content' : 'content'} key={`${location.pathname}:${activeTenant.id}:${activeWorkspaceId}`} data-registry-version={registryVersion}>
          <Outlet context={{
            tenantId: activeTenant.id,
            workspaceId: activeWorkspaceId,
            tenantName: activeTenant.name,
            workspaceName: activeWorkspace?.name ?? '',
          }} />
        </main>
      </div>
    </div>
  )
}
