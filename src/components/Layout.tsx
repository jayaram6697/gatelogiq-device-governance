import { useState } from 'react'
import {
  Bell,
  ChevronDown,
  ClipboardCheck,
  FileBarChart,
  LayoutDashboard,
  Menu,
  MonitorSmartphone,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { adminUser, tenants, unreadAlertCount, workspaces } from '../data/mockData'

const menuItems = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard },
  { label: 'Devices', to: '/devices', icon: MonitorSmartphone },
  { label: 'Approvals', to: '/approvals', icon: ClipboardCheck },
  { label: 'Policies', to: '/policies', icon: ShieldCheck },
  { label: 'Audit & reports', to: '/audit', icon: FileBarChart },
  { label: 'Settings', to: '/settings', icon: Settings },
]

export function Layout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [tenantId, setTenantId] = useState(tenants[0].id)
  const [workspaceId, setWorkspaceId] = useState(workspaces[0].id)
  const location = useLocation()

  const availableWorkspaces = workspaces.filter((workspace) => workspace.tenantId === tenantId)
  const activeTenant = tenants.find((tenant) => tenant.id === tenantId) ?? tenants[0]
  const activeWorkspace =
    availableWorkspaces.find((workspace) => workspace.id === workspaceId) ?? availableWorkspaces[0]

  const closeMenu = () => setMenuOpen(false)

  return (
    <div className="app-shell">
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand-row">
          <NavLink className="brand" to="/" onClick={closeMenu}>
            GateLogiq
          </NavLink>
          <button className="icon-button close-menu" type="button" aria-label="Close menu" onClick={closeMenu}>
            <X size={20} />
          </button>
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {menuItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
                onClick={closeMenu}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </aside>

      {menuOpen && <button className="sidebar-backdrop" type="button" aria-label="Close menu" onClick={closeMenu} />}

      <div className="main-area">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu size={22} />
          </button>

          <label className="search-box">
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">Global search</span>
            <input type="search" placeholder="Search" />
          </label>

          <div className="scope-controls" aria-label="Active tenant and workspace">
            <label>
              <span>Tenant</span>
              <select
                value={tenantId}
                onChange={(event) => {
                  const nextTenantId = event.target.value
                  setTenantId(nextTenantId)
                  const firstWorkspace = workspaces.find((workspace) => workspace.tenantId === nextTenantId)
                  if (firstWorkspace) setWorkspaceId(firstWorkspace.id)
                }}
              >
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Workspace</span>
              <select value={activeWorkspace?.id ?? ''} onChange={(event) => setWorkspaceId(event.target.value)}>
                {availableWorkspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
                ))}
              </select>
            </label>
          </div>

          <button className="icon-button alert-button" type="button" aria-label={`${unreadAlertCount} unread alerts`}>
            <Bell size={20} />
            <span className="alert-count">{unreadAlertCount}</span>
          </button>

          <button className="user-menu" type="button" aria-label="Admin user menu">
            <span className="avatar" aria-hidden="true">{adminUser.name.charAt(0)}</span>
            <span className="user-copy">
              <strong>{adminUser.name}</strong>
              <small>{adminUser.role.name}</small>
            </span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </header>

        <main className="content" key={location.pathname}>
          <div className="scope-context" aria-label="Active tenant and workspace">
            <span>{activeTenant.name}</span>
            <span aria-hidden="true">/</span>
            <span>{activeWorkspace?.name}</span>
          </div>
          <Outlet context={{
            tenantId: activeTenant.id,
            workspaceId: activeWorkspace?.id ?? '',
            tenantName: activeTenant.name,
            workspaceName: activeWorkspace?.name ?? '',
          }} />
        </main>
      </div>
    </div>
  )
}
