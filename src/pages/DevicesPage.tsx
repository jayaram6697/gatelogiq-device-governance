import { Fragment, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ClipboardCheck, MonitorSmartphone, Search, ShieldAlert, SlidersHorizontal, X } from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { activityEvents, appUsage, mdmProviders, users, workspaces } from '../data/mockData'
import { deviceRecords, updateDeviceRecord, writeDeviceAudit } from '../data/deviceStore'
import { useAuth } from '../auth/authContext'
import { PlatformIcon, StateBadge } from './mdmShared'
import { formatAdminTime, PAGE_REFERENCE_TIME, scopedDevices, useScope } from './mdmUtils'
import { ActivityTrackingTab, RemoteCommandsTab } from './DeviceOperationsTabs'

type DeviceAction = 'Approve' | 'Reject' | 'Suspend' | 'Revoke' | 'Export selected'

export function DevicesPage() {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const navigate = useNavigate()
  const canManageDevices = user?.role.permissions.includes('devices.manage') ?? false
  const [params] = useSearchParams()
  const queryWorkspace = params.get('workspaceId')
  const availableWorkspaceIds = workspaces.filter((workspace) => workspace.tenantId === tenantId).map((workspace) => workspace.id)
  const effectiveWorkspace = queryWorkspace && availableWorkspaceIds.includes(queryWorkspace) ? queryWorkspace : workspaceId
  const activityParam = params.get('activity') ?? ''
  const [selected, setSelected] = useState<string[]>([])
  const [expandedDeviceId, setExpandedDeviceId] = useState<string | null>(null)
  const [action, setAction] = useState<DeviceAction | ''>('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [, setRevision] = useState(0)
  const [search, setSearch] = useState('')
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('inventory')
  const [activityLoading, setActivityLoading] = useState(false)
  const [commandRequestOpen, setCommandRequestOpen] = useState(false)
  const [filters, setFilters] = useState({
    lifecycle: params.get('lifecycle') || 'all',
    approval: params.get('approval') || 'all',
    compliance: params.get('compliance') || 'all',
    platform: params.get('platform') || 'all',
    provider: 'all',
    ownership: 'all',
    assigned: 'all',
    activity: activityParam || 'all',
    applicationId: params.get('applicationId') || 'all',
    lastFrom: '',
    lastTo: '',
  })

  const scoped = queryWorkspace === 'all'
    ? deviceRecords.filter((device) => device.tenant_id === tenantId)
    : scopedDevices(deviceRecords, tenantId, effectiveWorkspace)
  const pendingApprovalCount = scoped.filter((device) => device.approval_state === 'pending').length
  const nonCompliantCount = scoped.filter((device) => device.compliance_state === 'noncompliant').length
  const trendStartAgeDays = params.get('trendStartAgeDays')
  const trendBucketSizeDays = params.get('trendBucketSizeDays')
  const trendBucket = trendStartAgeDays !== null && trendBucketSizeDays !== null
    ? { start: Number(trendStartAgeDays), size: Number(trendBucketSizeDays) }
    : null
  const filtered = scoped.filter((device) => {
      const lastActivity = device.last_used_app_usage.last_used_at
      const activityDate = lastActivity ? new Date(lastActivity) : null
      const searchText = `${device.name} ${device.device_id} ${device.provider_device_id} ${device.serial}`.toLowerCase()
      const matchesTrendBucket = !trendBucket || activityEvents.some((event) => {
        const ageDays = Math.floor((PAGE_REFERENCE_TIME - new Date(event.occurred_at).getTime()) / 86_400_000)
        return event.device_id === device.device_id &&
          event.tenant_id === tenantId &&
          (queryWorkspace === 'all' || event.workspace_id === effectiveWorkspace) &&
          (filters.applicationId === 'all' || event.application_id === filters.applicationId) &&
          ageDays >= trendBucket.start &&
          ageDays < trendBucket.start + trendBucket.size
      })
      return (filters.lifecycle === 'all' || device.lifecycle_state === filters.lifecycle) &&
        (filters.approval === 'all' || device.approval_state === filters.approval) &&
        (filters.compliance === 'all' || device.compliance_state === filters.compliance) &&
        (filters.platform === 'all' || device.OS.platform === filters.platform) &&
        (filters.provider === 'all' || device.provider === filters.provider) &&
        (filters.ownership === 'all' || device.ownership === filters.ownership) &&
        (filters.assigned === 'all' || device.assigned_user_id === filters.assigned) &&
        (filters.activity === 'all' || device.activity_class.toLowerCase() === filters.activity.toLowerCase()) &&
        (filters.applicationId === 'all' || trendBucket !== null || appUsage.some((usage) => usage.device_id === device.device_id && usage.application_id === filters.applicationId)) &&
        (!filters.lastFrom || Boolean(activityDate && activityDate >= new Date(`${filters.lastFrom}T00:00:00`))) &&
        (!filters.lastTo || Boolean(activityDate && activityDate <= new Date(`${filters.lastTo}T23:59:59`))) &&
        (!search || searchText.includes(search.toLowerCase())) &&
        matchesTrendBucket
    })
  const setFilter = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }))
  const toggleDevice = (deviceId: string) => setSelected((current) =>
    current.includes(deviceId) ? current.filter((id) => id !== deviceId) : [...current, deviceId],
  )
  const toggleAll = () => setSelected(selected.length === filtered.length ? [] : filtered.map((device) => device.device_id))

  const confirmAction = () => {
    if (!action || !reason.trim() || !confirmed || !canManageDevices) return
    const selectedDevices = deviceRecords.filter((device) =>
      selected.includes(device.device_id) &&
      device.tenant_id === tenantId &&
      (queryWorkspace === 'all' ? availableWorkspaceIds.includes(device.workspace_id) : device.workspace_id === effectiveWorkspace),
    )
    if (action === 'Export selected') {
      const rows = selectedDevices.map((device) => ({
        device_id: device.device_id,
        name: device.name,
        platform: device.OS.platform,
        workspace_id: device.workspace_id,
        ownership: device.ownership,
        approval: device.approval_state,
        compliance: device.compliance_state,
      }))
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'device-inventory.json'
      link.click()
      URL.revokeObjectURL(url)
      selectedDevices.forEach((device) => writeDeviceAudit({ device, action: 'report.export', reason, metadata: { format: 'JSON', device_id: device.device_id } }))
    } else {
      selectedDevices.forEach((device) => {
        const before = { lifecycle_state: device.lifecycle_state, approval_state: device.approval_state }
        if (action === 'Approve' && device.approval_state === 'pending') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, {
            approval_state: 'approved',
            ...(device.lifecycle_state === 'pending' ? { lifecycle_state: 'active' as const } : {}),
          })
          if (updated) writeDeviceAudit({ device: updated, action: 'device.approve', reason, before, after: { ...before, lifecycle_state: updated.lifecycle_state, approval_state: updated.approval_state } })
        } else if (action === 'Reject' && device.approval_state === 'pending') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { approval_state: 'rejected' })
          if (updated) writeDeviceAudit({ device: updated, action: 'device.reject', reason, before, after: { ...before, approval_state: updated.approval_state } })
        } else if (action === 'Suspend') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { lifecycle_state: 'suspended' })
          if (updated) writeDeviceAudit({ device: updated, action: selectedDevices.length > 1 ? 'device.bulk_suspend' : 'device.suspend', reason, before, after: { ...before, lifecycle_state: updated.lifecycle_state } })
        } else if (action === 'Revoke') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { approval_state: 'revoked' })
          if (updated) writeDeviceAudit({ device: updated, action: selectedDevices.length > 1 ? 'device.bulk_revoke' : 'device.revoke', reason, before, after: { ...before, approval_state: updated.approval_state } })
        }
      })
    }
    setSelected([])
    setAction('')
    setReason('')
    setConfirmed(false)
    setRevision((value) => value + 1)
  }

  const exportAllowed = canManageDevices
  const integrationUnavailable = mdmProviders.some((provider) =>
    provider.status !== 'connected' && scoped.some((device) => device.provider === provider.name),
  )
  const staleInventory = scoped.some((device) => device.last_used_mdm.freshness === 'stale')
  const assignedName = (id: string | null) => users.find((user) => user.id === id)?.name ?? 'Unassigned'
  const lifecycleOptions = ['active', 'pending', 'suspended', 'retired', 'quarantined', 'lost', 'stolen']
  const primaryFilterKeys: (keyof typeof filters)[] = ['lifecycle', 'approval', 'compliance']
  const filterDefinitions: { key: keyof typeof filters; label: string; options: string[] }[] = [
    { key: 'lifecycle', label: 'Lifecycle', options: lifecycleOptions },
    { key: 'approval', label: 'Approval', options: ['approved', 'pending', 'rejected', 'revoked'] },
    { key: 'compliance', label: 'Compliance', options: ['compliant', 'warning', 'noncompliant', 'unknown'] },
    { key: 'platform', label: 'Platform', options: ['iOS', 'Android', 'Windows'] },
    { key: 'provider', label: 'Provider', options: [...new Set(deviceRecords.map((device) => device.provider))] },
    { key: 'ownership', label: 'Ownership', options: ['company', 'personal', 'shared', 'unknown'] },
    { key: 'assigned', label: 'Assigned user', options: users.map((person) => person.id) },
    { key: 'activity', label: 'Activity class', options: ['Active Today', 'Recently Active', 'Inactive', 'Dormant', 'Never Used', 'Unknown'] },
    { key: 'applicationId', label: 'Application', options: [...new Set(appUsage.map((usage) => usage.application_id))] },
  ]
  const renderFilter = ({ key, label, options }: (typeof filterDefinitions)[number]) => (
    <label key={key}>
      <span>{label}</span>
      <select value={filters[key]} onChange={(event) => setFilter(key, event.target.value)}>
        <option value="all">All</option>
        {options.map((option) => {
          const text = key === 'assigned'
            ? users.find((person) => person.id === option)?.name ?? option
            : key === 'applicationId'
              ? appUsage.find((usage) => usage.application_id === option)?.application_name ?? option
              : option
          return <option key={option} value={option}>{text}</option>
        })}
      </select>
    </label>
  )
  const detailPath = (deviceId: string, tab?: string) => {
    const device = deviceRecords.find((item) => item.device_id === deviceId)
    const params = new URLSearchParams()
    if (device) params.set('workspaceId', device.workspace_id)
    if (tab) params.set('tab', tab)
    return `/devices/${deviceId}?${params.toString()}`
  }

  return (
    <>
      <PageHeader
        title="Devices"
        actionLabel={activeTab === 'inventory' ? 'Export selected' : activeTab === 'activity' ? 'Refresh activity' : 'New command'}
        actionDisabled={activeTab === 'inventory' ? (!selected.length || !exportAllowed) : activeTab === 'commands' && !canManageDevices}
        actionTitle={activeTab === 'inventory' && !selected.length ? 'Select at least one device to enable export' : activeTab !== 'activity' && !canManageDevices ? 'Your role cannot do this' : undefined}
        onAction={() => {
          if (activeTab === 'inventory') setAction('Export selected')
          else if (activeTab === 'activity') {
            setActivityLoading(true)
            window.setTimeout(() => setActivityLoading(false), 350)
          }
          else if (canManageDevices) setCommandRequestOpen(true)
        }}
      />
      {activeTab === 'inventory' && <section className="device-overview" aria-label="Device inventory summary">
        <article className="device-overview-card">
          <span className="device-overview-icon device-overview-total" aria-hidden="true"><MonitorSmartphone size={20} /></span>
          <span className="device-overview-copy"><small>Devices in scope</small><strong>{scoped.length}</strong></span>
          <span className="device-overview-hint">{queryWorkspace === 'all' ? 'All workspaces' : 'Current workspace'}</span>
        </article>
        <article className="device-overview-card">
          <span className="device-overview-icon device-overview-pending" aria-hidden="true"><ClipboardCheck size={20} /></span>
          <span className="device-overview-copy"><small>Pending approval</small><strong>{pendingApprovalCount}</strong></span>
          <span className="device-overview-hint">Needs review</span>
        </article>
        <article className="device-overview-card">
          <span className="device-overview-icon device-overview-risk" aria-hidden="true"><ShieldAlert size={20} /></span>
          <span className="device-overview-copy"><small>Non-compliant</small><strong>{nonCompliantCount}</strong></span>
          <span className="device-overview-hint">Requires attention</span>
        </article>
      </section>}
      <Tabs
        tabs={[
          { id: 'inventory', label: 'Inventory' },
          { id: 'activity', label: 'Activity tracking' },
          { id: 'commands', label: 'Remote commands' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />
      {activeTab === 'inventory' && <>
      {queryWorkspace === 'all' && <p className="scope-note">Showing all workspaces in the active tenant. The selected tenant remains unchanged.</p>}
      {integrationUnavailable && <div className="error-state" role="alert">Provider integration unavailable. Inventory may be incomplete; check provider settings before taking action.</div>}
      {staleInventory && <p className="scope-note">Partial inventory warning: some provider device data is stale.</p>}
      <div className="filter-toolbar">
        <label className="device-search">
          <span className="sr-only">Search devices</span>
          <span className="device-search-field"><Search size={17} aria-hidden="true" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search devices" /></span>
        </label>
        <div className="device-main-filters" aria-label="Main device filters">
          {filterDefinitions.filter(({ key }) => primaryFilterKeys.includes(key)).map(renderFilter)}
          <button type="button" className="more-filters-button" aria-expanded={moreFiltersOpen} aria-controls="device-more-filters" onClick={() => setMoreFiltersOpen(true)}>
            <SlidersHorizontal size={17} aria-hidden="true" />More filters
          </button>
        </div>
      </div>
      {moreFiltersOpen && <div className="filters-drawer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setMoreFiltersOpen(false)}>
        <aside className="filters-drawer" id="device-more-filters" role="dialog" aria-modal="true" aria-labelledby="more-filters-title">
          <div className="filters-drawer-heading">
            <div><h2 id="more-filters-title">More filters</h2><p>Refine the inventory by provider, assignment, activity, and date.</p></div>
            <button type="button" className="icon-button" aria-label="Close filters" onClick={() => setMoreFiltersOpen(false)}><X size={19} /></button>
          </div>
          <div className="filters-drawer-fields">
            {filterDefinitions.filter(({ key }) => !primaryFilterKeys.includes(key)).map(renderFilter)}
            <label><span>Last activity from</span><input type="date" value={filters.lastFrom} onChange={(event) => setFilter('lastFrom', event.target.value)} /></label>
            <label><span>Last activity to</span><input type="date" value={filters.lastTo} onChange={(event) => setFilter('lastTo', event.target.value)} /></label>
          </div>
          <div className="filters-drawer-actions">
            <button type="button" className="secondary-button" onClick={() => setFilters({
              lifecycle: 'all', approval: 'all', compliance: 'all', platform: 'all', provider: 'all',
              ownership: 'all', assigned: 'all', activity: 'all', applicationId: 'all', lastFrom: '', lastTo: '',
            })}>Clear filters</button>
            <button type="button" className="primary-button" onClick={() => setMoreFiltersOpen(false)}>Show {filtered.length} devices</button>
          </div>
        </aside>
      </div>}

      {selected.length > 0 && <div className="bulk-bar">
        <strong>{selected.length} selected</strong>
        <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => setAction('Suspend')}>Suspend</button>
        <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => setAction('Revoke')}>Revoke</button>
        <button type="button" disabled={!exportAllowed} title={!exportAllowed ? 'Your role cannot do this' : undefined} onClick={() => setAction('Export selected')}>Export selected</button>
      </div>}

      {filtered.length === 0 ? <div className="content-card"><EmptyState title="No devices found" description="No devices match these filters. Change or clear the filters and try again." /></div> : (
        <div className="table-card device-table-scroll" role="region" aria-label="Device inventory table. Scroll horizontally to view all columns." tabIndex={0}>
          <table className="device-inventory-table">
            <thead><tr>
              <th><input type="checkbox" checked={selected.length === filtered.length && filtered.length > 0} onChange={toggleAll} aria-label="Select all filtered devices" /></th>
              <th>Device name</th><th className="device-lifecycle-column">Lifecycle</th><th className="device-optional optional-platform">Platform / model</th><th className="device-optional optional-assigned">Assigned user</th><th className="device-optional optional-workspace">Workspace</th><th className="device-optional optional-ownership">Ownership</th><th>Approval</th><th>Compliance</th><th className="device-optional optional-mdm">MDM sync age</th><th className="device-optional optional-activity">Last PWA activity</th><th className="device-optional optional-ip">Last observed IP</th><th className="device-actions-column">Actions</th>
            </tr></thead>
            <tbody>{filtered.map((device) => {
              const workspace = workspaces.find((item) => item.id === device.workspace_id)
              const syncAt = device.last_used_mdm.observed_at
              const syncAge = syncAt ? `${Math.max(0, Math.floor((PAGE_REFERENCE_TIME - new Date(syncAt).getTime()) / 86_400_000))} days` : 'Not available'
              return (
                <Fragment key={device.device_id}>
                <tr key={device.device_id}>
                  <td><input type="checkbox" checked={selected.includes(device.device_id)} onChange={() => toggleDevice(device.device_id)} aria-label={`Select ${device.name}`} /></td>
                  <td className="device-name-cell">
                    <span className="device-name-line">
                      <PlatformIcon platform={device.OS.platform} />
                      <span className="device-name-copy">
                        <span className="device-name-heading"><Link className="device-link" to={detailPath(device.device_id)}>{device.name}</Link><StateBadge value={device.lifecycle_state} /></span>
                        <small className="table-subtext">{device.device_id}</small>
                      </span>
                    </span>
                    <button type="button" className="device-more-toggle" aria-expanded={expandedDeviceId === device.device_id} aria-controls={`more-${device.device_id}`} onClick={() => setExpandedDeviceId((current) => current === device.device_id ? null : device.device_id)}>{expandedDeviceId === device.device_id ? 'Hide details' : 'More details'}</button>
                  </td>
                  <td className="device-lifecycle-column"><StateBadge value={device.lifecycle_state} /></td>
                  <td className="device-optional optional-platform">{device.OS.name} {device.OS.version}<small className="table-subtext">{device.OS.platform} · build {device.OS.build}</small></td>
                  <td className="device-optional optional-assigned">{assignedName(device.assigned_user_id)}</td>
                  <td className="device-optional optional-workspace">{workspace?.name ?? 'Unknown workspace'}</td>
                  <td className="device-optional optional-ownership">{device.ownership}</td>
                  <td><StateBadge value={device.approval_state} /></td>
                  <td><StateBadge value={device.compliance_state} /></td>
                  <td className="device-optional optional-mdm">{syncAge}<small className="table-subtext">Source: {device.last_used_mdm.source} · {device.last_used_mdm.freshness}</small></td>
                  <td className="device-optional optional-activity">{formatAdminTime(device.last_used_app_usage.last_used_at)}<small className="table-subtext">Source: {device.last_used_app_usage.source} · {device.last_used_app_usage.freshness}</small></td>
                  <td className="device-optional optional-ip" title="IP data is permission-controlled and not included in this mock inventory">Not available</td>
                  <td className="row-actions">
                    <div className="row-actions-inner">
                    <Link to={detailPath(device.device_id)}>Details</Link>
                    {device.approval_state === 'pending' && <>
                      <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => { setSelected([device.device_id]); setAction('Approve') }}>Approve</button>
                      <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => { setSelected([device.device_id]); setAction('Reject') }}>Reject</button>
                    </>}
                    {mdmProviders.find((provider) => provider.name === device.provider)?.capabilities.remote_commands && <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => canManageDevices && navigate(detailPath(device.device_id, 'commands'))}>Command</button>}
                    <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => { setSelected([device.device_id]); setAction('Suspend') }}>Suspend</button>
                    <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => { setSelected([device.device_id]); setAction('Revoke') }}>Revoke</button>
                    </div>
                  </td>
                </tr>
                {expandedDeviceId === device.device_id && <tr className="device-more-row" id={`more-${device.device_id}`} key={`more-${device.device_id}`}>
                  <td colSpan={13}><div className="device-more-grid">
                    <div><strong>Platform / model</strong><span>{device.OS.name} {device.OS.version} · {device.OS.platform} · build {device.OS.build}</span></div>
                    <div><strong>Assigned user</strong><span>{assignedName(device.assigned_user_id)}</span></div>
                    <div><strong>Workspace / ownership</strong><span>{workspace?.name ?? 'Unknown workspace'} · {device.ownership}</span></div>
                    <div><strong>MDM sync age</strong><span>{syncAge} · {device.last_used_mdm.source} · {device.last_used_mdm.freshness}</span></div>
                    <div><strong>Last PWA activity</strong><span>{formatAdminTime(device.last_used_app_usage.last_used_at)} · {device.last_used_app_usage.source} · {device.last_used_app_usage.freshness}</span></div>
                    <div><strong>Last observed IP</strong><span>Not available</span></div>
                    <Link to={detailPath(device.device_id)}>Open device details</Link>
                  </div></td>
                </tr>}
                </Fragment>
              )
            })}</tbody>
          </table>
        </div>
      )}

      {action && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setAction('')}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="device-action-title">
          <h2 id="device-action-title">{action}</h2>
          <p>{action === 'Export selected' ? `Export ${selected.length} selected devices.` : `This action applies to ${selected.length} selected device${selected.length === 1 ? '' : 's'}.`}</p>
          <label><span>Reason</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} required /></label>
          <label className="confirm-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm this action.</label>
          <div className="modal-actions">
            <button type="button" onClick={() => { setAction(''); setReason(''); setConfirmed(false) }}>Cancel</button>
            <button className="primary-button" type="button" disabled={!canManageDevices || !reason.trim() || !confirmed || !selected.length || (action === 'Export selected' && !exportAllowed)} onClick={confirmAction}>Confirm</button>
          </div>
        </div>
      </div>}
      </>}
      {activeTab === 'activity' && <ActivityTrackingTab loading={activityLoading} />}
      {activeTab === 'commands' && <RemoteCommandsTab requestOpen={commandRequestOpen} onCloseRequest={() => setCommandRequestOpen(false)} />}
    </>
  )
}
