import { Fragment, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { adminUser, appUsage, mdmProviders, users, workspaces } from '../data/mockData'
import { deviceRecords, updateDeviceRecord, writeDeviceAudit } from '../data/deviceStore'
import { StateBadge } from './mdmShared'
import { formatAdminTime, PAGE_REFERENCE_TIME, scopedDevices, useScope } from './mdmUtils'
import { ActivityTrackingTab, RemoteCommandsTab } from './DeviceOperationsTabs'

type DeviceAction = 'Approve' | 'Reject' | 'Suspend' | 'Revoke' | 'Export selected'

export function DevicesPage() {
  const { tenantId, workspaceId } = useScope()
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
  const trendDays = params.get('trendDays')
  const filtered = scoped.filter((device) => {
      const lastActivity = device.last_used_app_usage.last_used_at
      const activityDate = lastActivity ? new Date(lastActivity) : null
      const searchText = `${device.name} ${device.device_id} ${device.provider_device_id} ${device.serial}`.toLowerCase()
      return (filters.lifecycle === 'all' || device.lifecycle_state === filters.lifecycle) &&
        (filters.approval === 'all' || device.approval_state === filters.approval) &&
        (filters.compliance === 'all' || device.compliance_state === filters.compliance) &&
        (filters.platform === 'all' || device.OS.platform === filters.platform) &&
        (filters.provider === 'all' || device.provider === filters.provider) &&
        (filters.ownership === 'all' || device.ownership === filters.ownership) &&
        (filters.assigned === 'all' || device.assigned_user_id === filters.assigned) &&
        (filters.activity === 'all' || device.activity_class.toLowerCase() === filters.activity.toLowerCase()) &&
        (filters.applicationId === 'all' || appUsage.some((usage) => usage.device_id === device.device_id && usage.application_id === filters.applicationId)) &&
        (!filters.lastFrom || Boolean(activityDate && activityDate >= new Date(`${filters.lastFrom}T00:00:00`))) &&
        (!filters.lastTo || Boolean(activityDate && activityDate <= new Date(`${filters.lastTo}T23:59:59`))) &&
        (!search || searchText.includes(search.toLowerCase())) &&
        (!trendDays || (activityDate && (PAGE_REFERENCE_TIME - activityDate.getTime()) / 86_400_000 <= Number(trendDays)))
    })
  const setFilter = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }))
  const toggleDevice = (deviceId: string) => setSelected((current) =>
    current.includes(deviceId) ? current.filter((id) => id !== deviceId) : [...current, deviceId],
  )
  const toggleAll = () => setSelected(selected.length === filtered.length ? [] : filtered.map((device) => device.device_id))

  const confirmAction = () => {
    if (!action || !reason.trim() || !confirmed) return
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

  const exportAllowed = adminUser.role.permissions.includes('devices.manage')
  const integrationUnavailable = mdmProviders.some((provider) =>
    provider.status !== 'connected' && scoped.some((device) => device.provider === provider.name),
  )
  const staleInventory = scoped.some((device) => device.last_used_mdm.freshness === 'stale')
  const assignedName = (id: string | null) => users.find((user) => user.id === id)?.name ?? 'Unassigned'
  const lifecycleOptions = ['active', 'pending', 'suspended', 'retired', 'quarantined', 'lost', 'stolen']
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
        actionDisabled={activeTab === 'inventory' && (!selected.length || !exportAllowed)}
        onAction={() => {
          if (activeTab === 'inventory') setAction('Export selected')
          else if (activeTab === 'activity') {
            setActivityLoading(true)
            window.setTimeout(() => setActivityLoading(false), 350)
          }
          else setCommandRequestOpen(true)
        }}
      />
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
        <label className="device-search">Search devices<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, ID or serial" /></label>
        <div className="filter-bar" aria-label="Device filters">
          {([
            ['lifecycle', 'Lifecycle', lifecycleOptions],
            ['approval', 'Approval', ['approved', 'pending', 'rejected', 'revoked']],
            ['compliance', 'Compliance', ['compliant', 'warning', 'noncompliant', 'unknown']],
            ['platform', 'Platform', ['iOS', 'Android', 'Windows']],
            ['provider', 'Provider', [...new Set(deviceRecords.map((device) => device.provider))]],
            ['ownership', 'Ownership', ['company', 'personal', 'shared', 'unknown']],
            ['assigned', 'Assigned user', users.map((user) => user.id)],
            ['activity', 'Activity class', ['Active Today', 'Recently Active', 'Inactive', 'Dormant', 'Never Used', 'Unknown']],
            ['applicationId', 'Application', [...new Set(appUsage.map((usage) => usage.application_id))]],
          ] as const).map(([key, label, options]) => (
            <label key={key}><span>{label}</span><select value={filters[key as keyof typeof filters]} onChange={(event) => setFilter(key as keyof typeof filters, event.target.value)}>
              <option value="all">All</option>
              {options.map((option) => {
                const text = key === 'assigned'
                  ? users.find((user) => user.id === option)?.name ?? option
                  : key === 'applicationId'
                    ? appUsage.find((usage) => usage.application_id === option)?.application_name ?? option
                    : option
                return <option key={option} value={option}>{text}</option>
              })}
            </select></label>
          ))}
          <label><span>Last activity from</span><input type="date" value={filters.lastFrom} onChange={(event) => setFilter('lastFrom', event.target.value)} /></label>
          <label><span>Last activity to</span><input type="date" value={filters.lastTo} onChange={(event) => setFilter('lastTo', event.target.value)} /></label>
        </div>
      </div>

      {selected.length > 0 && <div className="bulk-bar">
        <strong>{selected.length} selected</strong>
        <button type="button" onClick={() => setAction('Suspend')}>Suspend</button>
        <button type="button" onClick={() => setAction('Revoke')}>Revoke</button>
        <button type="button" disabled={!exportAllowed} onClick={() => setAction('Export selected')}>Export selected</button>
      </div>}

      {filtered.length === 0 ? <div className="content-card"><EmptyState title="No devices found" description="No devices match these filters. Change or clear the filters and try again." /></div> : (
        <div className="table-card">
          <table className="device-inventory-table">
            <thead><tr>
              <th><input type="checkbox" checked={selected.length === filtered.length && filtered.length > 0} onChange={toggleAll} aria-label="Select all filtered devices" /></th>
              <th>Device name</th><th>Lifecycle</th><th className="device-optional optional-platform">Platform / model</th><th className="device-optional optional-assigned">Assigned user</th><th className="device-optional optional-workspace">Workspace</th><th className="device-optional optional-ownership">Ownership</th><th>Approval</th><th>Compliance</th><th className="device-optional optional-mdm">MDM sync age</th><th className="device-optional optional-activity">Last PWA activity</th><th className="device-optional optional-ip">Last observed IP</th><th>Actions</th>
            </tr></thead>
            <tbody>{filtered.map((device) => {
              const workspace = workspaces.find((item) => item.id === device.workspace_id)
              const syncAt = device.last_used_mdm.observed_at
              const syncAge = syncAt ? `${Math.max(0, Math.floor((PAGE_REFERENCE_TIME - new Date(syncAt).getTime()) / 86_400_000))} days` : 'Not available'
              return (
                <Fragment key={device.device_id}>
                <tr key={device.device_id}>
                  <td><input type="checkbox" checked={selected.includes(device.device_id)} onChange={() => toggleDevice(device.device_id)} aria-label={`Select ${device.name}`} /></td>
                  <td className="device-name-cell"><Link className="device-link" to={detailPath(device.device_id)}>{device.name}</Link><small className="table-subtext">{device.device_id}</small><button type="button" className="device-more-toggle" aria-expanded={expandedDeviceId === device.device_id} aria-controls={`more-${device.device_id}`} onClick={() => setExpandedDeviceId((current) => current === device.device_id ? null : device.device_id)}>{expandedDeviceId === device.device_id ? 'Hide details' : 'More details'}</button></td>
                  <td><StateBadge value={device.lifecycle_state} /></td>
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
                    <Link to={detailPath(device.device_id)}>Details</Link>
                    {device.approval_state === 'pending' && <>
                      <button type="button" onClick={() => { setSelected([device.device_id]); setAction('Approve') }}>Approve</button>
                      <button type="button" onClick={() => { setSelected([device.device_id]); setAction('Reject') }}>Reject</button>
                    </>}
                    {mdmProviders.find((provider) => provider.name === device.provider)?.capabilities.remote_commands && <Link to={detailPath(device.device_id, 'commands')}>Command</Link>}
                    <button type="button" onClick={() => { setSelected([device.device_id]); setAction('Suspend') }}>Suspend</button>
                    <button type="button" onClick={() => { setSelected([device.device_id]); setAction('Revoke') }}>Revoke</button>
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
            <button className="primary-button" type="button" disabled={!reason.trim() || !confirmed || !selected.length || (action === 'Export selected' && !exportAllowed)} onClick={confirmAction}>Confirm</button>
          </div>
        </div>
      </div>}
      </>}
      {activeTab === 'activity' && <ActivityTrackingTab loading={activityLoading} />}
      {activeTab === 'commands' && <RemoteCommandsTab requestOpen={commandRequestOpen} onCloseRequest={() => setCommandRequestOpen(false)} />}
    </>
  )
}
