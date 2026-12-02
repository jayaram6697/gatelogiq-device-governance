import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Clock3, MapPin, Plus, Server } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { useAuth } from '../auth/authContext'
import {
  applications,
  enrollmentPortalSettings,
  enrollmentRequests,
  mdmProviders,
  roles,
  tenants,
  users,
  workspaces,
} from '../data/mockData'
import { accessPolicyRecords } from '../data/policyStore'
import { deviceRecords, writeAuditEvent } from '../data/deviceStore'
import type { ApplicationPlatform, EnrollmentRequest, MdmProvider, Role, Tenant, User, Workspace } from '../types'
import { formatAdminTime, useScope } from './mdmUtils'

const settingsTabs = [
  { id: 'tenants', label: 'Tenants' },
  { id: 'workspaces', label: 'Workspaces' },
  { id: 'people', label: 'Users and roles' },
  { id: 'applications', label: 'Application registry' },
  { id: 'integrations', label: 'MDM integrations' },
  { id: 'enrollment', label: 'Enrollment portal' },
]

function settingsTabFromQuery(requestedTab: string | null, canManageTenants: boolean) {
  const tab = requestedTab?.toLowerCase() === 'mdm'
    ? 'integrations'
    : requestedTab?.toLowerCase()
  const validTab = settingsTabs.find((item) => item.id === tab)?.id
  if (validTab === 'tenants' && !canManageTenants) return 'workspaces'
  return validTab ?? (canManageTenants ? 'tenants' : 'workspaces')
}

function settingsQueryForTab(tab: string) {
  return tab === 'integrations' ? 'mdm' : tab
}

const platformOptions: ApplicationPlatform[] = ['iOS', 'Android', 'Windows']
const capabilityOptions: Array<[keyof MdmProvider['capabilities'], string]> = [
  ['inventory', 'Inventory'],
  ['compliance', 'Compliance'],
  ['remote_commands', 'Remote commands'],
  ['app_usage', 'Application usage'],
  ['network_observation', 'Network observations'],
  ['identifier_resolution', 'Identifier resolution'],
]

function makeId(prefix: string, value: string) {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `${prefix}-${slug || 'new'}-${Date.now()}`
}

function parseList(value: string) {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

function DataState({ loading, error, empty, children, emptyContent }: { loading: boolean; error: string; empty: boolean; children: ReactNode; emptyContent?: ReactNode }) {
  if (loading) return <div className="loading-state" role="status">Loading settings records…</div>
  if (error) return <div className="error-state" role="alert">{error}</div>
  if (empty) return <div className="content-card">{emptyContent ?? <EmptyState title="No records yet" description="Add a record to configure this area." />}</div>
  return <>{children}</>
}

export function SettingsPage() {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const canManage = user?.role.permissions.includes('settings.manage') ?? false
  const canManageTenants = user?.role.permissions.includes('tenants.manage') ?? false
  const activeTab = settingsTabFromQuery(searchParams.get('tab'), canManageTenants)
  const [loaded, setLoaded] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [formKind, setFormKind] = useState('default')
  const [form, setForm] = useState<Record<string, string>>({})
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [selectedWorkspaceIds, setSelectedWorkspaceIds] = useState<string[]>([])
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [selectedUsers, setSelectedUsers] = useState<string[]>([])
  const [tenantAction, setTenantAction] = useState<{ tenantId: string; kind: 'status' | 'support'; status?: 'active' | 'suspended' } | null>(null)
  const [tenantActionReason, setTenantActionReason] = useState('')
  const [tenantActionError, setTenantActionError] = useState('')
  const [revision, setRevision] = useState(0)
  const [portalSettings, setPortalSettings] = useState({
    ...enrollmentPortalSettings,
    allowed_platforms: [...enrollmentPortalSettings.allowed_platforms],
  })
  const [portalReason, setPortalReason] = useState('')
  const [portalError, setPortalError] = useState('')
  const visibleSettingsTabs = settingsTabs.filter((tab) =>
    tab.id !== 'integrations' && (tab.id !== 'tenants' || canManageTenants),
  )
  const tenantUsers = users.filter((user) => user.tenant_id === tenantId)
  const tenantWorkspaces = workspaces.filter((workspace) => workspace.tenant_id === tenantId)
  const connectedProviderCount = mdmProviders.filter((provider) => provider.status === 'connected').length
  const consentGrantedProviderCount = mdmProviders.filter((provider) => provider.consent_status === 'granted').length
  const healthyProviderCount = mdmProviders.filter((provider) => provider.health_status === 'healthy').length
  const tenantWorkspaceIds = new Set(tenantWorkspaces.map((workspace) => workspace.id))
  const visibleRoles = roles.filter((role) =>
    (canManageTenants || !role.tenant_id || role.tenant_id === tenantId) &&
    (canManageTenants || !role.permissions.includes('tenants.manage')),
  )
  const assignableRoles = visibleRoles
  const visibleApplications = applications.filter((application) =>
    canManageTenants || (application.workspace_ids ?? []).some((id) => tenantWorkspaceIds.has(id)),
  )
  const tenantApps = visibleApplications.filter((application) => application.workspace_ids?.includes(workspaceId) ?? canManageTenants)
  const input = (key: string) => form[key] ?? ''
  const setField = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
    setFormErrors((current) => ({ ...current, [key]: '' }))
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setLoaded(true), 120)
    return () => window.clearTimeout(timer)
  }, [])

  const notifyChanges = () => {
    setRevision((value) => value + 1)
    window.dispatchEvent(new Event('mdm-admin-data-updated'))
  }

  const openAddForm = (kind = 'default') => {
    setFormKind(kind)
    setForm(activeTab === 'tenants' ? { workspace_name: 'Main workspace' } : {})
    setSelectedValues([])
    setSelectedWorkspaceIds(kind === 'user' && tenantWorkspaces.some((workspace) => workspace.id === workspaceId) ? [workspaceId] : [])
    setSelectedUsers([])
    setFormErrors({})
    setModalOpen(true)
  }

  const addLabel = activeTab === 'tenants' ? 'Add tenant'
    : activeTab === 'workspaces' ? 'Add workspace'
      : activeTab === 'people' ? 'Add user or role'
        : activeTab === 'applications' ? 'Register application'
          : activeTab === 'integrations' ? 'Add integration'
            : 'Add enrollment request'

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors: Record<string, string> = {}
    if (!canManage) errors.permission = 'Settings management permission is required.'
    if (activeTab === 'tenants' && !canManageTenants) errors.permission = 'Platform tenant management permission is required.'
    if (!input('reason').trim()) errors.reason = 'Enter a reason for this change.'

    if (activeTab === 'tenants') {
      if (!input('name').trim()) errors.name = 'Enter a tenant name.'
      if (!input('device_limit') || !Number.isInteger(Number(input('device_limit'))) || Number(input('device_limit')) < 1) errors.device_limit = 'Enter a whole number greater than zero.'
      if (!input('admin_name').trim()) errors.admin_name = 'Enter the main admin name.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input('admin_email'))) errors.admin_email = 'Enter a valid main admin email address.'
      if (users.some((user) => user.email.toLowerCase() === input('admin_email').trim().toLowerCase())) errors.admin_email = 'A user with this email already exists.'
      if (!input('workspace_name').trim()) errors.workspace_name = 'Enter the initial workspace name.'
      if (!roles.some((role) => role.id === 'role-customer-admin')) errors.admin_role = 'The Customer IT Administrator role is unavailable.'
    } else if (activeTab === 'workspaces') {
      if (!input('name').trim()) errors.name = 'Enter a workspace name.'
      if (!tenantId) errors.tenant = 'Select an active tenant.'
    } else if (activeTab === 'people' && formKind === 'role') {
      if (!input('name').trim()) errors.name = 'Enter a role name.'
      if (!parseList(input('permissions')).length) errors.permissions = 'Enter at least one permission.'
      if (!canManageTenants && parseList(input('permissions')).includes('tenants.manage')) errors.permissions = 'Only platform super administrators can grant tenant management permission.'
    } else if (activeTab === 'people') {
      if (!input('name').trim()) errors.name = 'Enter a user name.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input('email'))) errors.email = 'Enter a valid email address.'
      if (!assignableRoles.some((role) => role.id === input('role_id'))) errors.role_id = 'Select a role.'
      if (!tenantWorkspaces.some((workspace) => selectedWorkspaceIds.includes(workspace.id))) errors.workspaces = 'Select at least one workspace in the active tenant.'
      if (users.some((user) => user.email.toLowerCase() === input('email').trim().toLowerCase())) errors.email = 'A user with this email already exists.'
    } else if (activeTab === 'applications') {
      if (!input('name').trim()) errors.name = 'Enter an application name.'
      if (!input('publisher').trim()) errors.publisher = 'Enter a publisher.'
      if (!input('bundle_id').trim()) errors.bundle_id = 'Enter a bundle ID.'
      if (!input('client_id').trim()) errors.client_id = 'Enter a client ID.'
      if (!/^https?:\/\/\S+$/i.test(input('origin'))) errors.origin = 'Enter a valid HTTPS application origin.'
      if (!selectedValues.length) errors.platforms = 'Select at least one supported platform.'
      if (!parseList(input('api_scopes')).length) errors.api_scopes = 'Enter at least one API scope.'
    } else if (activeTab === 'integrations') {
      if (!input('name').trim()) errors.name = 'Enter an integration name.'
      if (!Number.isInteger(Number(input('schedule'))) || Number(input('schedule')) < 1) errors.schedule = 'Sync schedule must be a whole number greater than zero.'
      if (!input('provider_type')) errors.provider_type = 'Select a provider type.'
    } else if (activeTab === 'enrollment') {
      if (!input('user_name').trim()) errors.user_name = 'Enter the enrollee name.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input('email'))) errors.email = 'Enter a valid email address.'
      if (!input('platform')) errors.platform = 'Select a platform.'
      if (!portalSettings.enabled) errors.platform = 'The enrollment portal is disabled.'
      if (!portalSettings.allowed_platforms.includes(input('platform') as ApplicationPlatform)) errors.platform = 'This platform is disabled in portal settings.'
    }

    setFormErrors(errors)
    if (Object.keys(errors).length) return
    setSubmitting(true)
    const reason = input('reason').trim()
    window.setTimeout(() => {
      if (activeTab === 'tenants') {
        const tenantId = makeId('tenant', input('name'))
        const workspaceId = makeId('workspace', input('workspace_name'))
        const adminRole = roles.find((role) => role.id === 'role-customer-admin')
        if (!adminRole) {
          setSubmitting(false)
          setFormErrors({ admin_role: 'The Customer IT Administrator role is unavailable.' })
          return
        }
        const mainAdmin: User = {
          id: makeId('user', input('admin_email')),
          name: input('admin_name').trim(),
          email: input('admin_email').trim(),
          role_id: adminRole.id,
          role: adminRole,
          tenant_id: tenantId,
          workspace_id: workspaceId,
          status: 'active',
        }
        const tenant: Tenant = {
          id: tenantId,
          name: input('name').trim(),
          status: 'active' as const,
          created_at: new Date().toISOString(),
          plan: input('plan') || 'Business',
          device_limit: Number(input('device_limit')),
          primary_admin_user_id: mainAdmin.id,
        }
        const initialWorkspace: Workspace = {
          id: workspaceId,
          tenantId,
          tenant_id: tenantId,
          name: input('workspace_name').trim(),
          status: 'active',
          admin_user_ids: [mainAdmin.id],
          user_ids: [mainAdmin.id],
          application_ids: [],
        }
        tenants.push(tenant)
        workspaces.push(initialWorkspace)
        users.push(mainAdmin)
        writeAuditEvent({ tenant_id: tenant.id, workspace_id: '', action: 'tenant.create', target_type: 'tenant', target_id: tenant.id, reason, after: { name: tenant.name, plan: tenant.plan, device_limit: tenant.device_limit, primary_admin_user_id: mainAdmin.id }, metadata: { primary_admin_email: mainAdmin.email } })
        writeAuditEvent({ tenant_id: tenant.id, workspace_id: initialWorkspace.id, action: 'workspace.create', target_type: 'workspace', target_id: initialWorkspace.id, reason, after: { name: initialWorkspace.name, admin_user_ids: mainAdmin.id }, metadata: {} })
        writeAuditEvent({ tenant_id: tenant.id, workspace_id: initialWorkspace.id, action: 'user.update', target_type: 'user', target_id: mainAdmin.id, reason, after: { email: mainAdmin.email, role_id: mainAdmin.role_id, status: mainAdmin.status, workspace_ids: initialWorkspace.id }, metadata: { workspace_ids: initialWorkspace.id, main_admin: true } })
      } else if (activeTab === 'workspaces') {
        const workspace = {
          id: makeId('workspace', input('name')),
          tenantId,
          tenant_id: tenantId,
          name: input('name').trim(),
          status: 'active' as const,
          admin_user_ids: input('admin_user_id') ? [input('admin_user_id')] : [],
          user_ids: [...new Set([...selectedUsers, ...(input('admin_user_id') ? [input('admin_user_id')] : [])])],
          application_ids: [...selectedValues],
          policy_id: input('policy_id') || undefined,
        }
        workspaces.push(workspace)
        writeAuditEvent({ tenant_id: tenantId, workspace_id: workspace.id, action: 'workspace.create', target_type: 'workspace', target_id: workspace.id, reason, after: { name: workspace.name, admin_user_ids: workspace.admin_user_ids?.join(','), application_ids: workspace.application_ids?.join(',') }, metadata: {} })
      } else if (activeTab === 'people' && formKind === 'role') {
        const role: Role = {
          id: makeId('role', input('name')),
          name: input('name').trim(),
          responsibilities: input('responsibilities').trim(),
          scope_description: input('scope').trim(),
          permissions: parseList(input('permissions')),
          tenant_id: tenantId,
        }
        roles.push(role)
        writeAuditEvent({ tenant_id: tenantId, workspace_id: workspaceId, action: 'role.update', target_type: 'role', target_id: role.id, reason, after: { name: role.name, permissions: role.permissions.join(',') }, metadata: { tenant_id: tenantId } })
      } else if (activeTab === 'people') {
        const role = roles.find((item) => item.id === input('role_id'))
        const assignedWorkspaces = tenantWorkspaces.filter((workspace) => selectedWorkspaceIds.includes(workspace.id))
        const primaryWorkspace = assignedWorkspaces.find((workspace) => workspace.id === workspaceId) ?? assignedWorkspaces[0]
        if (role && primaryWorkspace) {
          const user = {
            id: makeId('user', input('email')),
            name: input('name').trim(),
            email: input('email').trim(),
            role_id: role.id,
            role,
            tenant_id: tenantId,
            workspace_id: primaryWorkspace.id,
            status: 'active' as const,
          }
          users.push(user)
          assignedWorkspaces.forEach((workspace) => {
            workspace.user_ids = [...new Set([...(workspace.user_ids ?? []), user.id])]
          })
          const assignedWorkspaceIds = assignedWorkspaces.map((workspace) => workspace.id).join(',')
          writeAuditEvent({ tenant_id: tenantId, workspace_id: user.workspace_id, action: 'user.update', target_type: 'user', target_id: user.id, reason, after: { email: user.email, role_id: role.id, status: user.status, workspace_ids: assignedWorkspaceIds }, metadata: { workspace_ids: assignedWorkspaceIds } })
        }
      } else if (activeTab === 'applications') {
        const application = {
          id: makeId('app', input('name')),
          name: input('name').trim(),
          publisher: input('publisher').trim(),
          bundle_id: input('bundle_id').trim(),
          version: input('version').trim() || '1.0.0',
          platforms: selectedValues as ApplicationPlatform[],
          origins: [input('origin').trim()],
          client_id: input('client_id').trim(),
          api_scopes: parseList(input('api_scopes')),
          workspace_ids: [workspaceId],
          status: 'active' as const,
        }
        applications.push(application)
        writeAuditEvent({ tenant_id: tenantId, workspace_id: workspaceId, action: 'application.create', target_type: 'application', target_id: application.id, reason, after: { name: application.name, client_id: application.client_id, api_scopes: application.api_scopes.join(',') }, metadata: {} })
      } else if (activeTab === 'integrations') {
        const capabilities: MdmProvider['capabilities'] = {
          inventory: selectedValues.includes('inventory'),
          compliance: selectedValues.includes('compliance'),
          remote_commands: selectedValues.includes('remote_commands'),
          app_usage: selectedValues.includes('app_usage'),
          network_observation: selectedValues.includes('network_observation'),
          identifier_resolution: selectedValues.includes('identifier_resolution'),
        }
        const provider: MdmProvider = {
          id: makeId('provider', input('name')),
          name: input('name').trim(),
          type: input('provider_type') as MdmProvider['type'],
          status: 'disconnected',
          capabilities,
          last_sync_at: null,
          consent_status: input('consent_status') as MdmProvider['consent_status'],
          sync_schedule_minutes: Number(input('schedule')),
          health_status: 'stale',
        }
        mdmProviders.push(provider)
        writeAuditEvent({ tenant_id: tenantId, workspace_id: workspaceId, action: 'integration.update', target_type: 'integration', target_id: provider.id, reason, after: { provider: provider.name, consent_status: provider.consent_status, sync_schedule_minutes: provider.sync_schedule_minutes }, metadata: {} })
      } else {
        const selectedPlatform = input('platform') as ApplicationPlatform
        const request: EnrollmentRequest = {
          id: makeId('enrollment', input('email')),
          tenant_id: tenantId,
          workspace_id: workspaceId,
          user_id: users.find((user) => user.email.toLowerCase() === input('email').toLowerCase())?.id ?? null,
          user_name: input('user_name').trim(),
          email: input('email').trim(),
          platform: selectedPlatform,
          provider: input('provider') || null,
          status: 'pending',
          requested_at: new Date().toISOString(),
        }
        enrollmentRequests.unshift(request)
        writeAuditEvent({ tenant_id: tenantId, workspace_id: workspaceId, action: 'enrollment.create', target_type: 'enrollment', target_id: request.id, reason, after: { email: request.email, platform: request.platform, status: request.status }, metadata: {} })
      }
      setSubmitting(false)
      setModalOpen(false)
      setForm({})
      setSelectedValues([])
      notifyChanges()
    }, 180)
  }

  const updateTenantSetting = () => {
    if (!canManageTenants) {
      setTenantActionError('Platform tenant management permission is required.')
      return
    }
    if (!tenantAction || !tenantActionReason.trim()) {
      setTenantActionError('Enter a reason for this tenant change.')
      return
    }
    const tenant = tenants.find((item) => item.id === tenantAction.tenantId)
    if (!tenant) {
      setTenantActionError('Tenant no longer exists.')
      return
    }
    const before = { status: tenant.status, support_access: tenant.support_access ?? false }
    if (tenantAction.kind === 'status' && tenantAction.status) tenant.status = tenantAction.status
    if (tenantAction.kind === 'support') tenant.support_access = !tenant.support_access
    writeAuditEvent({
      tenant_id: tenant.id,
      workspace_id: '',
      action: 'tenant.update',
      target_type: 'tenant',
      target_id: tenant.id,
      reason: tenantActionReason,
      before,
      after: { status: tenant.status, support_access: tenant.support_access ?? false },
      metadata: { changed_setting: tenantAction.kind },
    })
    setTenantAction(null)
    setTenantActionReason('')
    setTenantActionError('')
    notifyChanges()
  }

  const savePortalSettings = () => {
    const errors = []
    if (!portalSettings.instructions.trim()) errors.push('Enter enrollment instructions.')
    if (!portalSettings.allowed_platforms.length) errors.push('Select at least one allowed platform.')
    if (!portalReason.trim()) errors.push('Enter a reason for changing enrollment portal settings.')
    setPortalError(errors.join(' '))
    if (errors.length) return
    const before = { enabled: enrollmentPortalSettings.enabled, allowed_platforms: enrollmentPortalSettings.allowed_platforms.join(',') }
    enrollmentPortalSettings.enabled = portalSettings.enabled
    enrollmentPortalSettings.instructions = portalSettings.instructions
    enrollmentPortalSettings.allowed_platforms = [...portalSettings.allowed_platforms]
    writeAuditEvent({ tenant_id: tenantId, workspace_id: workspaceId, action: 'policy.update', target_type: 'policy', target_id: 'enrollment-portal', reason: portalReason, before, after: { enabled: portalSettings.enabled, allowed_platforms: portalSettings.allowed_platforms.join(',') }, metadata: { policy_area: 'enrollment portal' } })
    setPortalReason('')
    setPortalError('')
    notifyChanges()
  }

  const pages = {
    tenants: <DataState loading={!loaded} error={!Array.isArray(tenants) ? 'Tenant records could not be loaded.' : ''} empty={tenants.length === 0}>
      <div className="table-card"><table><thead><tr><th>Tenant</th><th>Main admin</th><th>Status</th><th>Plan</th><th>Device limit</th><th>Devices</th><th>Health</th><th>Support access</th><th>Created</th><th>Actions</th></tr></thead>
        <tbody>{tenants.map((tenant) => {
          const count = deviceRecords.filter((device) => device.tenant_id === tenant.id).length
          const health = tenant.status === 'suspended' ? 'Suspended' : mdmProviders.some((provider) => provider.status !== 'connected') ? 'Integration warning' : 'Healthy'
          const mainAdmin = users.find((user) => user.id === tenant.primary_admin_user_id)
          return <tr key={tenant.id}><td>{tenant.name}</td><td>{mainAdmin ? `${mainAdmin.name} (${mainAdmin.email})` : 'Not assigned'}</td><td>{tenant.status}</td><td>{tenant.plan ?? 'Standard'}</td><td>{tenant.device_limit ?? 'Not set'}</td><td>{count}</td><td>{health}</td><td>{tenant.support_access ? 'Enabled' : 'Disabled'}</td><td>{formatAdminTime(tenant.created_at)}</td>
            <td><button className="table-action" type="button" onClick={() => { setTenantAction({ tenantId: tenant.id, kind: 'status', status: tenant.status === 'active' ? 'suspended' : 'active' }); setTenantActionReason(''); setTenantActionError('') }}>{tenant.status === 'active' ? 'Suspend' : 'Activate'}</button>
              <button className="table-action" type="button" onClick={() => { setTenantAction({ tenantId: tenant.id, kind: 'support' }); setTenantActionReason(''); setTenantActionError('') }}>{tenant.support_access ? 'Revoke support' : 'Grant support'}</button></td></tr>
        })}</tbody>
      </table></div>
    </DataState>,
    workspaces: <DataState loading={!loaded} error={!Array.isArray(workspaces) ? 'Workspace records could not be loaded.' : ''} empty={!workspaces.some((workspace) => workspace.tenant_id === tenantId)}>
      <div className="table-card"><table><thead><tr><th>Workspace</th><th>Tenant</th><th>Status</th><th>Admins</th><th>Users</th><th>Applications</th><th>Policy</th><th>Devices</th></tr></thead>
        <tbody>{workspaces.filter((workspace) => workspace.tenant_id === tenantId).map((workspace) => <tr key={workspace.id}>
          <td>{workspace.name}</td><td>{tenants.find((tenant) => tenant.id === workspace.tenant_id)?.name ?? workspace.tenant_id}</td><td>{workspace.status}</td>
          <td>{(workspace.admin_user_ids ?? []).map((id) => users.find((user) => user.id === id)?.name ?? id).join(', ') || 'Not assigned'}</td>
          <td>{(workspace.user_ids ?? []).map((id) => users.find((user) => user.id === id)?.name ?? id).join(', ') || 'None'}</td>
          <td>{(workspace.application_ids ?? []).map((id) => applications.find((application) => application.id === id)?.name ?? id).join(', ') || 'None'}</td>
          <td>{workspace.policy_id ?? 'Not assigned'}</td><td>{deviceRecords.filter((device) => device.workspace_id === workspace.id).length}</td>
        </tr>)}</tbody>
      </table></div>
    </DataState>,
    people: <DataState loading={!loaded} error={!Array.isArray(users) || !Array.isArray(roles) ? 'User and role records could not be loaded.' : ''} empty={!tenantUsers.length && !visibleRoles.length}>
      <p className="settings-role-explainer">Platform Super Administrators create a company, its initial workspace and its main admin in one step. This is sample data only; no invitation is sent. Customer IT Administrators manage their own company's workspaces, staff roles and device approvals; tenant boundaries keep them out of other companies' data.</p>
      <section className="settings-subsection"><div className="settings-section-heading"><h2>Users</h2><button className="secondary-button" type="button" onClick={() => openAddForm('user')}>Add user</button></div>
        {tenantUsers.length ? <div className="table-card"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Workspace</th><th>Status</th></tr></thead><tbody>
          {tenantUsers.map((user) => {
            const assignedWorkspaceNames = tenantWorkspaces.filter((workspace) => workspace.user_ids?.includes(user.id)).map((workspace) => workspace.name).join(', ')
            const workspaceSummary = assignedWorkspaceNames || workspaces.find((workspace) => workspace.id === user.workspace_id)?.name || user.workspace_id
            return <tr key={user.id}><td>{user.name}</td><td>{user.email}</td><td>{user.role.name}</td><td>{workspaceSummary}</td><td>{user.status}</td></tr>
          })}
        </tbody></table></div> : <EmptyState title="No users" description="Add a user record to this tenant." />}
      </section>
      <section className="settings-subsection"><div className="settings-section-heading"><h2>Roles</h2><button className="secondary-button" type="button" onClick={() => openAddForm('role')}>Add role</button></div>
        {visibleRoles.length ? <div className="table-card"><table><thead><tr><th>Role</th><th>Responsibilities</th><th>Scope</th><th>Permissions</th></tr></thead><tbody>
          {visibleRoles.map((role) => <tr key={role.id}><td>{role.name}</td><td>{role.responsibilities ?? 'Custom role'}</td><td>{role.scope_description ?? 'Assigned scope'}</td><td>{role.permissions.join(', ')}</td></tr>)}
        </tbody></table></div> : <EmptyState title="No roles" description="Add a role to define scoped permissions." />}
      </section>
    </DataState>,
    applications: <DataState loading={!loaded} error={!Array.isArray(applications) ? 'Application records could not be loaded.' : ''} empty={visibleApplications.length === 0}>
      <div className="table-card"><table><thead><tr><th>Application</th><th>Publisher</th><th>Bundle ID</th><th>Version</th><th>Origins</th><th>Client ID</th><th>API scopes</th><th>Platforms</th><th>Workspaces</th><th>Status</th></tr></thead><tbody>
        {visibleApplications.map((application) => <tr key={application.id}><td>{application.name}</td><td>{application.publisher}</td><td>{application.bundle_id}</td><td>{application.version}</td><td>{application.origins?.join(', ') ?? 'Not registered'}</td><td>{application.client_id ?? 'Not set'}</td><td>{application.api_scopes?.join(', ') ?? 'None'}</td><td>{application.platforms.join(', ')}</td><td>{(application.workspace_ids ?? []).filter((id) => canManageTenants || tenantWorkspaceIds.has(id)).map((id) => workspaces.find((workspace) => workspace.id === id)?.name ?? id).join(', ')}</td><td>{application.status ?? 'active'}</td></tr>)}
      </tbody></table></div>
    </DataState>,
    integrations: <DataState
      loading={!loaded}
      error={!Array.isArray(mdmProviders) ? 'MDM integration records could not be loaded.' : ''}
      empty={mdmProviders.length === 0}
      emptyContent={<div className="mdm-empty-state"><span className="mdm-empty-icon"><Server size={22} aria-hidden="true" /></span><EmptyState title="No records yet" description="Add a record to configure this area." /></div>}
    >
      <div className="mdm-provider-cards">
        {mdmProviders.map((provider) => {
          const capabilityLabels = capabilityOptions.filter(([key]) => provider.capabilities[key] === true).map(([, label]) => label)
          return <article className="mdm-provider-card" key={provider.id}>
            <div className="mdm-provider-card-heading">
              <span className="mdm-provider-tile" data-provider-type={provider.type}><Server size={18} aria-hidden="true" /></span>
              <div className="mdm-provider-card-title">
                <h2>{provider.name}</h2>
                <p>{provider.type}</p>
              </div>
              <span className="mdm-state-pill" data-state={provider.health_status ?? provider.status}>{provider.health_status ?? provider.status}</span>
            </div>
            <div className="mdm-provider-card-status">
              <span className="mdm-state-pill" data-state={provider.consent_status ?? 'not-recorded'}>consent: {provider.consent_status ?? 'Not recorded'}</span>
              <span className="mdm-state-pill" data-state={provider.status}>{provider.status}</span>
            </div>
            <div className="mdm-provider-card-capabilities">
              {capabilityLabels.length ? <>
                {capabilityLabels.slice(0, 4).map((label) => <span className="mdm-capability-chip" key={label}>{label}</span>)}
                {capabilityLabels.length > 4 && <span className="mdm-capability-chip mdm-capability-overflow" title={capabilityLabels.slice(4).join(', ')}>+{capabilityLabels.length - 4}</span>}
              </> : <span className="mdm-capability-chip">None</span>}
            </div>
            <div className="mdm-provider-card-footer">
              <div>
                <span className="mdm-provider-card-schedule">Sync: {provider.sync_schedule_minutes ?? 'Not configured'} minutes</span>
                <time className="mdm-provider-card-last-sync">{formatAdminTime(provider.last_sync_at)}</time>
              </div>
            </div>
          </article>
        })}
      </div>
      <div className="table-card mdm-integrations-table"><table><thead><tr><th>Provider</th><th>Type</th><th>Consent</th><th>Status</th><th>Sync schedule</th><th>Capabilities</th><th>Health</th><th>Last sync</th></tr></thead><tbody>
        {mdmProviders.map((provider) => {
          const capabilityLabels = capabilityOptions.filter(([key]) => provider.capabilities[key] === true).map(([, label]) => label)
          return <tr key={provider.id}>
            <td><span className="mdm-provider-name"><span className="mdm-provider-tile" data-provider-type={provider.type}><Server size={18} aria-hidden="true" /></span><strong>{provider.name}</strong></span></td>
            <td>{provider.type}</td>
            <td><span className="mdm-state-pill" data-state={provider.consent_status ?? 'not-recorded'}>{provider.consent_status ?? 'Not recorded'}</span></td>
            <td><span className="mdm-state-pill" data-state={provider.status}>{provider.status}</span></td>
            <td><span className="mdm-sync-schedule"><Clock3 size={15} aria-hidden="true" />{provider.sync_schedule_minutes ?? 'Not configured'} minutes</span></td>
            <td><div className="mdm-capabilities">
              {capabilityLabels.length ? <>
                {capabilityLabels.slice(0, 4).map((label) => <span className="mdm-capability-chip" key={label}>{label}</span>)}
                {capabilityLabels.length > 4 && <span className="mdm-capability-chip mdm-capability-overflow" title={capabilityLabels.slice(4).join(', ')}>+{capabilityLabels.length - 4}</span>}
              </> : 'None'}
            </div></td>
            <td><span className="mdm-state-pill" data-state={provider.health_status ?? provider.status}>{provider.health_status ?? provider.status}</span></td>
            <td>{formatAdminTime(provider.last_sync_at)}</td>
          </tr>
        })}
      </tbody></table></div>
    </DataState>,
    enrollment: <DataState loading={!loaded} error={!Array.isArray(enrollmentRequests) ? 'Enrollment records could not be loaded.' : ''} empty={false}>
      <section className="enrollment-settings-card">
        <div className="settings-section-heading"><div><h2>Enrollment instructions</h2><p>{portalSettings.enabled ? 'Portal enabled' : 'Portal disabled'}</p></div></div>
        <label>End-user instructions<textarea value={portalSettings.instructions} onChange={(event) => setPortalSettings((current) => ({ ...current, instructions: event.target.value }))} /></label>
        <div className="check-list">{platformOptions.map((platform) => <label className="check-field" key={platform}><input type="checkbox" checked={portalSettings.allowed_platforms.includes(platform)} onChange={(event) => setPortalSettings((current) => ({
          ...current,
          allowed_platforms: event.target.checked ? [...current.allowed_platforms, platform] : current.allowed_platforms.filter((item) => item !== platform),
        }))} />Allow {platform}</label>)}</div>
        <label className="check-field"><input type="checkbox" checked={portalSettings.enabled} onChange={(event) => setPortalSettings((current) => ({ ...current, enabled: event.target.checked }))} />Enrollment portal enabled</label>
        <label>Reason for settings change<textarea value={portalReason} onChange={(event) => { setPortalReason(event.target.value); setPortalError('') }} /></label>
        {portalError && <p className="validation-message" role="alert">{portalError}</p>}
        <button type="button" className="secondary-button" onClick={savePortalSettings}>Save portal settings</button>
      </section>
      <section className="settings-subsection"><div className="settings-section-heading"><h2>Enrollment status</h2></div>
        {enrollmentRequests.filter((request) => request.tenant_id === tenantId).length ? <div className="table-card"><table><thead><tr><th>Request</th><th>User</th><th>Email</th><th>Workspace</th><th>Platform</th><th>Provider</th><th>Status</th><th>Requested</th></tr></thead><tbody>
          {enrollmentRequests.filter((request) => request.tenant_id === tenantId).map((request) => <tr key={request.id}><td>{request.id}</td><td>{request.user_name}</td><td>{request.email || 'Not recorded'}</td><td>{workspaces.find((workspace) => workspace.id === request.workspace_id)?.name ?? request.workspace_id}</td><td>{request.platform}</td><td>{request.provider ?? 'Not assigned'}</td><td>{request.status}</td><td>{formatAdminTime(request.requested_at)}</td></tr>)}
        </tbody></table></div> : <EmptyState title="No enrollment requests" description="New device enrollment requests will appear here." />}
      </section>
    </DataState>,
  }

  const tabsContent = activeTab === 'tenants' ? pages.tenants
    : activeTab === 'workspaces' ? pages.workspaces
      : activeTab === 'people' ? pages.people
        : activeTab === 'applications' ? pages.applications
          : activeTab === 'integrations' ? pages.integrations
            : pages.enrollment

  const renderModalFields = () => {
    if (activeTab === 'tenants') return <>
      <label>Tenant name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Plan<select value={input('plan') || 'Business'} onChange={(event) => setField('plan', event.target.value)}><option>Business</option><option>Enterprise</option><option>Standard</option></select></label>
      <label>Device limit<input type="number" min="1" value={input('device_limit')} onChange={(event) => setField('device_limit', event.target.value)} required /></label>
      <label>Main admin name<input value={input('admin_name')} onChange={(event) => setField('admin_name', event.target.value)} required /></label>
      <label>Main admin email<input type="email" value={input('admin_email')} onChange={(event) => setField('admin_email', event.target.value)} required /></label>
      <label>Initial workspace name<input value={input('workspace_name')} onChange={(event) => setField('workspace_name', event.target.value)} required /></label>
      <p className="data-limitation">The main admin is assigned the Customer IT Administrator role. This creates a mock user record only; no invitation is sent.</p>
    </>
    if (activeTab === 'workspaces') return <>
      <label>Workspace name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Workspace administrator<select value={input('admin_user_id')} onChange={(event) => setField('admin_user_id', event.target.value)}><option value="">Unassigned</option>{tenantUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
      <label>Policy<select value={input('policy_id')} onChange={(event) => setField('policy_id', event.target.value)}><option value="">No policy assigned</option>{accessPolicyRecords.filter((policy) => policy.tenant_id === tenantId).map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}</select></label>
      <fieldset><legend>Applications</legend>{tenantApps.map((application) => <label className="check-field" key={application.id}><input type="checkbox" checked={selectedValues.includes(application.id)} onChange={(event) => setSelectedValues((current) => event.target.checked ? [...current, application.id] : current.filter((value) => value !== application.id))} />{application.name}</label>)}</fieldset>
      <fieldset><legend>Users</legend>{tenantUsers.map((user) => <label className="check-field" key={user.id}><input type="checkbox" checked={selectedUsers.includes(user.id)} onChange={(event) => setSelectedUsers((current) => event.target.checked ? [...current, user.id] : current.filter((value) => value !== user.id))} />{user.name}</label>)}</fieldset>
    </>
    if (activeTab === 'people' && formKind === 'role') return <>
      <label>Role name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Responsibilities<input value={input('responsibilities')} onChange={(event) => setField('responsibilities', event.target.value)} /></label>
      <label>Scope<input value={input('scope')} onChange={(event) => setField('scope', event.target.value)} required /></label>
      <label>Permissions (comma-separated)<textarea value={input('permissions')} onChange={(event) => setField('permissions', event.target.value)} required /></label>
    </>
    if (activeTab === 'people') return <>
      <label>Full name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Email<input type="email" value={input('email')} onChange={(event) => setField('email', event.target.value)} required /></label>
      <label>Role<select value={input('role_id')} onChange={(event) => setField('role_id', event.target.value)}><option value="">Select a role</option>{assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
      <fieldset className="settings-workspace-fieldset">
        <legend>Workspaces</legend>
        <div className="settings-workspace-options">
          {tenantWorkspaces.map((workspace) => {
            const selected = selectedWorkspaceIds.includes(workspace.id)
            return <label className={selected ? 'settings-workspace-option selected' : 'settings-workspace-option'} key={workspace.id}>
              <input
                type="checkbox"
                checked={selected}
                onChange={(event) => setSelectedWorkspaceIds((current) =>
                  event.target.checked
                    ? [...current, workspace.id]
                    : current.filter((workspaceId) => workspaceId !== workspace.id),
                )}
              />
              <span>{workspace.name}</span>
            </label>
          })}
        </div>
      </fieldset>
    </>
    if (activeTab === 'applications') return <>
      <label>Application name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Publisher<input value={input('publisher')} onChange={(event) => setField('publisher', event.target.value)} required /></label>
      <label>Bundle ID<input value={input('bundle_id')} onChange={(event) => setField('bundle_id', event.target.value)} required /></label>
      <label>Version<input value={input('version')} onChange={(event) => setField('version', event.target.value)} placeholder="1.0.0" /></label>
      <label>Origin<input type="url" value={input('origin')} onChange={(event) => setField('origin', event.target.value)} placeholder="https://app.example.com" required /></label>
      <label>Client ID<input value={input('client_id')} onChange={(event) => setField('client_id', event.target.value)} required /></label>
      <label>API scopes (comma-separated)<input value={input('api_scopes')} onChange={(event) => setField('api_scopes', event.target.value)} required /></label>
      <fieldset><legend>Supported platforms</legend>{platformOptions.map((platform) => <label className="check-field" key={platform}><input type="checkbox" checked={selectedValues.includes(platform)} onChange={(event) => setSelectedValues((current) => event.target.checked ? [...current, platform] : current.filter((value) => value !== platform))} />{platform}</label>)}</fieldset>
    </>
    if (activeTab === 'integrations') return <>
      <label>Provider name<input value={input('name')} onChange={(event) => setField('name', event.target.value)} required /></label>
      <label>Provider type<select value={input('provider_type')} onChange={(event) => setField('provider_type', event.target.value)}><option value="">Select provider type</option>{['Intune', 'Jamf', 'Workspace ONE', 'Microsoft Entra', 'Other'].map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
      <label>Consent status<select value={input('consent_status') || 'pending'} onChange={(event) => setField('consent_status', event.target.value)}><option value="pending">Pending</option><option value="granted">Granted</option><option value="revoked">Revoked</option></select></label>
      <label>Sync schedule (minutes)<input type="number" min="1" value={input('schedule')} onChange={(event) => setField('schedule', event.target.value)} required /></label>
      <fieldset><legend>Capabilities</legend>{capabilityOptions.map(([key, label]) => <label className="check-field" key={key}><input type="checkbox" checked={selectedValues.includes(key)} onChange={(event) => setSelectedValues((current) => event.target.checked ? [...current, key] : current.filter((value) => value !== key))} />{label}</label>)}</fieldset>
      <p className="data-limitation">New integrations start disconnected until provider consent and credentials are configured.</p>
    </>
    return <>
      <label>Enrollee name<input value={input('user_name')} onChange={(event) => setField('user_name', event.target.value)} required /></label>
      <label>Email<input type="email" value={input('email')} onChange={(event) => setField('email', event.target.value)} required /></label>
      <label>Platform<select value={input('platform')} onChange={(event) => setField('platform', event.target.value)}><option value="">Select platform</option>{platformOptions.map((platform) => <option key={platform} value={platform} disabled={!portalSettings.allowed_platforms.includes(platform)}>{platform}</option>)}</select></label>
      <label>Provider<select value={input('provider')} onChange={(event) => setField('provider', event.target.value)}><option value="">Assign later</option>{mdmProviders.map((provider) => <option key={provider.id} value={provider.name}>{provider.name}</option>)}</select></label>
      <p className="data-limitation">{portalSettings.instructions}</p>
    </>
  }

  return (
    <>
      <div className={activeTab === 'integrations' ? 'mdm-page-header' : undefined}>
        {activeTab === 'integrations'
          ? <>
            <div className="mdm-hero-heading">
              <div className="mdm-hero-copy">
                <div className="mdm-hero-title-row">
                  <h1>MDM Settings</h1>
                  <span className="mdm-integration-count">{mdmProviders.length} INTEGRATIONS</span>
                </div>
                <p>Manage connected device-management providers and their sync status.</p>
              </div>
              <button
                className="primary-button mdm-add-integration"
                type="button"
                onClick={() => openAddForm('default')}
                disabled={!canManage}
                title={!canManage ? 'Your role cannot do this' : undefined}
              >
                <Plus size={17} aria-hidden="true" />{addLabel}
              </button>
            </div>
            <div className="mdm-hero-footer">
              <p className="scope-note mdm-active-scope"><MapPin size={15} aria-hidden="true" />Active scope: {tenantId} / {workspaceId}</p>
              <div className="mdm-hero-summary" aria-label="Integration status summary">
                <span><i aria-hidden="true" />{connectedProviderCount} connected</span>
                <span><i aria-hidden="true" />{consentGrantedProviderCount} consent granted</span>
                <span><i aria-hidden="true" />{healthyProviderCount} healthy</span>
              </div>
            </div>
          </>
          : <PageHeader title="Settings" actionLabel={addLabel} actionDisabled={!canManage || (activeTab === 'tenants' && !canManageTenants)} actionTitle={!canManage || (activeTab === 'tenants' && !canManageTenants) ? 'Your role cannot do this' : undefined} onAction={() => openAddForm(activeTab === 'people' ? 'user' : 'default')} />}
      </div>
      {activeTab !== 'integrations' && <Tabs tabs={visibleSettingsTabs} activeTab={activeTab} onChange={(tab) => {
        if (tab === 'admin-access') {
          navigate('/settings/admin-access')
          return
        }
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('tab', settingsQueryForTab(tab))
        setSearchParams(nextParams)
        setFormErrors({})
      }} />}
      {!canManage && <p className="error-state" role="alert">Settings management permission is required for changes.</p>}
      <section className="settings-panel" data-revision={revision}>
        {activeTab !== 'integrations' && <p className="scope-note">Active scope: {tenantId} / {workspaceId}</p>}
        {tabsContent}
      </section>

      {modalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setModalOpen(false)}>
        <form className="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-form-title" onSubmit={handleSubmit}>
          <h2 id="settings-form-title">{formKind === 'role' ? 'Add role' : addLabel}</h2>
          {activeTab === 'people' && <label>Record type<select value={formKind} onChange={(event) => {
            const nextKind = event.target.value
            setFormKind(nextKind)
            setForm({})
            setSelectedValues([])
            setSelectedWorkspaceIds(nextKind === 'user' && tenantWorkspaces.some((workspace) => workspace.id === workspaceId) ? [workspaceId] : [])
            setFormErrors({})
          }}><option value="user">User</option><option value="role">Role</option></select></label>}
          {renderModalFields()}
          <label>Reason for change<textarea value={input('reason')} onChange={(event) => setField('reason', event.target.value)} required /></label>
          {Object.entries(formErrors).map(([field, message]) => message && <p className="validation-message" role="alert" key={field}>{message}</p>)}
          {submitting && <p className="loading-state" role="status">Saving settings…</p>}
          <div className="modal-actions"><button type="button" onClick={() => setModalOpen(false)}>Cancel</button><button type="submit" className={`primary-button${submitting ? ' button-loading' : ''}`} disabled={submitting || !canManage} aria-busy={submitting}>{submitting && <span className="button-spinner" aria-hidden="true" />}<span>Save</span></button></div>
        </form>
      </div>}

      {tenantAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setTenantAction(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="tenant-action-title">
          <h2 id="tenant-action-title">{tenantAction.kind === 'support' ? 'Change tenant support access' : `${tenantAction.status} tenant`}</h2>
          <p>{tenantAction.kind === 'support'
            ? `This will ${tenants.find((tenant) => tenant.id === tenantAction.tenantId)?.support_access ? 'revoke' : 'grant'} support access.`
            : `This will set the tenant status to ${tenantAction.status}.`}</p>
          <label><span>Reason</span><textarea value={tenantActionReason} onChange={(event) => { setTenantActionReason(event.target.value); setTenantActionError('') }} required /></label>
          {tenantActionError && <p className="validation-message" role="alert">{tenantActionError}</p>}
          <div className="modal-actions"><button type="button" onClick={() => setTenantAction(null)}>Cancel</button><button type="button" className="primary-button" onClick={updateTenantSetting}>Confirm</button></div>
        </div>
      </div>}
    </>
  )
}
