import { useMemo, useState } from 'react'
import { EmptyState } from '../components/EmptyState'
import { Tabs } from '../components/Tabs'
import { StatusBadge } from '../components/StatusBadge'
import { useAuth } from '../auth/authContext'
import { canManageDestructiveDeviceActions } from '../auth/permissions'
import { acknowledgeMockAlert, deviceRecords, requestRemoteCommand, writeAuditEvent } from '../data/deviceStore'
import { activityEvents, alerts, appUsage, applications, remoteCommands, users, workspaces } from '../data/mockData'
import type { ActivityClass, RemoteCommand } from '../types'
import { formatAdminTime, scopedDevices, supportedCommandsForDevice, useScope } from './mdmUtils'

const trackingTabs = [
  { id: 'identifiers', label: 'Identifier history' },
  { id: 'analytics', label: 'Application usage analytics' },
  { id: 'assignments', label: 'User-to-device history' },
  { id: 'inactivity', label: 'Inactive and never-used queues' },
  { id: 'location', label: 'Location history' },
]

const activityClasses: ActivityClass[] = ['Inactive', 'Dormant', 'Never Used', 'Unknown']

function maskIdentifier(value: string) {
  return value.length > 8 ? `${value.slice(0, 3)}••••${value.slice(-3)}` : '••••'
}

type UsageAggregate = {
  key: string
  applications: Set<string>
  devices: Set<string>
  users: Set<string>
  workspaces: Set<string>
  sessions: number
  durationSeconds: number
  firstAccess: string | null
  lastAccess: string | null
  sources: Set<string>
  freshness: Set<string>
}

function matchesDate(value: string | null, from: string, to: string) {
  if (!value) return !from && !to
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return false
  if (from && date < new Date(`${from}T00:00:00`)) return false
  if (to && date > new Date(`${to}T23:59:59.999`)) return false
  return true
}

export function ActivityTrackingTab({ loading }: { loading: boolean }) {
  const { tenantId, workspaceId } = useScope()
  const [activePanel, setActivePanel] = useState('identifiers')
  const [groupBy, setGroupBy] = useState<'application' | 'device' | 'user' | 'workspace'>('application')
  const [applicationId, setApplicationId] = useState('all')
  const [deviceId, setDeviceId] = useState('all')
  const [userId, setUserId] = useState('all')
  const [workspaceFilter, setWorkspaceFilter] = useState(workspaceId)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [acknowledgingAlert, setAcknowledgingAlert] = useState<string | null>(null)
  const [ackReason, setAckReason] = useState('')
  const [ackError, setAckError] = useState('')
  const [locationEnabled, setLocationEnabled] = useState(false)
  const [locationViewOpen, setLocationViewOpen] = useState(false)
  const [locationReason, setLocationReason] = useState('')
  const [locationError, setLocationError] = useState('')
  const [locationViewed, setLocationViewed] = useState(false)
  const scoped = scopedDevices(deviceRecords, tenantId, workspaceId)
  const tenantWorkspaces = workspaces.filter((workspace) => workspace.tenantId === tenantId)
  const eligibleDevices = workspaceFilter === 'all'
    ? deviceRecords.filter((device) => device.tenant_id === tenantId)
    : deviceRecords.filter((device) => device.tenant_id === tenantId && device.workspace_id === workspaceFilter)
  const validDateRange = !dateFrom || !dateTo || new Date(`${dateFrom}T00:00:00`) <= new Date(`${dateTo}T23:59:59`)
  const usageRows = useMemo(() => {
    if (!validDateRange) return []
    const usages = appUsage.filter((usage) => {
      const device = eligibleDevices.find((item) => item.device_id === usage.device_id)
      if (!device) return false
      const assignedUserId = device.assigned_user_id ?? ''
      return (applicationId === 'all' || usage.application_id === applicationId) &&
        (deviceId === 'all' || device.device_id === deviceId) &&
        (userId === 'all' || assignedUserId === userId) &&
        matchesDate(usage.last_used_at ?? usage.first_used_at, dateFrom, dateTo)
    })
    const grouped = new Map<string, UsageAggregate>()
    usages.forEach((usage) => {
      const device = eligibleDevices.find((item) => item.device_id === usage.device_id)
      if (!device) return
      const user = users.find((item) => item.id === device.assigned_user_id)
      const workspace = workspaces.find((item) => item.id === device.workspace_id)
      const key = groupBy === 'application'
        ? usage.application_name
        : groupBy === 'device'
          ? device.name
          : groupBy === 'user'
            ? user?.name ?? 'Unassigned'
            : workspace?.name ?? 'Unknown workspace'
      const aggregate = grouped.get(key) ?? {
        key,
        applications: new Set<string>(),
        devices: new Set<string>(),
        users: new Set<string>(),
        workspaces: new Set<string>(),
        sessions: 0,
        durationSeconds: 0,
        firstAccess: null,
        lastAccess: null,
        sources: new Set<string>(),
        freshness: new Set<string>(),
      }
      aggregate.applications.add(usage.application_name)
      aggregate.devices.add(device.name)
      aggregate.users.add(user?.name ?? 'Unassigned')
      aggregate.workspaces.add(workspace?.name ?? 'Unknown workspace')
      aggregate.sessions += usage.launch_count
      aggregate.durationSeconds += usage.foreground_seconds
      aggregate.sources.add(usage.source)
      aggregate.freshness.add(usage.freshness)
      if (usage.first_used_at && (!aggregate.firstAccess || usage.first_used_at < aggregate.firstAccess)) aggregate.firstAccess = usage.first_used_at
      if (usage.last_used_at && (!aggregate.lastAccess || usage.last_used_at > aggregate.lastAccess)) aggregate.lastAccess = usage.last_used_at
      grouped.set(key, aggregate)
    })
    return [...grouped.values()]
  }, [eligibleDevices, applicationId, deviceId, userId, dateFrom, dateTo, groupBy, validDateRange])
  const identifiers = scoped.flatMap((device) => device.identifiers.map((identifier) => ({ device, identifier })))
  const inactivityDevices = scoped.filter((device) => activityClasses.includes(device.activity_class))
  const locationEvents = activityEvents.filter((event) =>
    event.tenant_id === tenantId && event.workspace_id === workspaceId && event.type === 'location_update',
  )

  const acknowledge = () => {
    if (!acknowledgingAlert) return
    if (!ackReason.trim()) {
      setAckError('Enter a reason to acknowledge this alert.')
      return
    }
    if (!acknowledgeMockAlert(acknowledgingAlert, ackReason)) {
      setAckError('This alert is no longer open. Refresh the queue and try again.')
      return
    }
    setAcknowledgingAlert(null)
    setAckReason('')
    setAckError('')
  }
  const recordLocationView = () => {
    if (!locationReason.trim()) {
      setLocationError('Enter a reason before viewing location history.')
      return
    }
    writeAuditEvent({
      tenant_id: tenantId,
      workspace_id: workspaceId,
      action: 'location.view',
      target_type: 'workspace',
      target_id: workspaceId,
      reason: locationReason,
      after: { location_history_viewed: true },
      metadata: { event_count: locationEvents.length, source: 'Provider location events' },
    })
    setLocationViewed(true)
    setLocationViewOpen(false)
    setLocationReason('')
    setLocationError('')
  }

  return (
    <section className="device-tab-panel">
      <Tabs tabs={trackingTabs} activeTab={activePanel} onChange={setActivePanel} />
      {loading ? <div className="loading-state" role="status">Loading activity tracking data…</div> : <>
        {activePanel === 'identifiers' && <section className="content-card operation-card">
          <div className="operation-heading"><h2>Identifier history</h2><p>Identifiers are masked by default. IP and MAC values are attributes, not universal device identities.</p></div>
          {identifiers.length ? <div className="table-card"><table>
            <thead><tr><th>Device</th><th>Identifier type</th><th>Value</th><th>Source</th><th>First seen</th><th>Last seen</th><th>History</th><th>Confidence</th></tr></thead>
            <tbody>{identifiers.map(({ device, identifier }) => <tr key={identifier.id}>
              <td>{device.name}</td><td>{identifier.type.toUpperCase()}</td><td>{maskIdentifier(identifier.value)}</td>
              <td>{identifier.source}</td><td>{formatAdminTime(identifier.first_seen)}</td><td>{formatAdminTime(identifier.last_seen)}</td>
              <td>{identifier.current ? 'Current' : 'Historical'}</td><td>{identifier.confidence}</td>
            </tr>)}</tbody>
          </table></div> : <EmptyState title="No identifier history" description="Identifier observations for devices in this workspace will appear here." />}
        </section>}

        {activePanel === 'analytics' && <section className="content-card operation-card">
          <div className="operation-heading"><h2>Application usage analytics</h2><p>Usage duration uses recorded foreground activity; elapsed login-to-logout time is not treated as active use.</p></div>
          <div className="analytics-filters">
            <label>Group by<select value={groupBy} onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}>
              <option value="application">PWA / application</option><option value="device">Device</option><option value="user">User</option><option value="workspace">Workspace</option>
            </select></label>
            <label>PWA / application<select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
              <option value="all">All applications</option>{applications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
            </select></label>
            <label>Device<select value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
              <option value="all">All devices</option>{eligibleDevices.map((device) => <option key={device.device_id} value={device.device_id}>{device.name}</option>)}
            </select></label>
            <label>User<select value={userId} onChange={(event) => setUserId(event.target.value)}>
              <option value="all">All users</option>{users.filter((user) => user.tenant_id === tenantId).map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select></label>
            <label>Workspace<select value={workspaceFilter} onChange={(event) => setWorkspaceFilter(event.target.value)}>
              <option value="all">All workspaces</option>{tenantWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select></label>
            <label>Date from<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
            <label>Date to<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
          </div>
          {!validDateRange && <p className="validation-message" role="alert">Date from must be on or before date to.</p>}
          {usageRows.length ? <div className="table-card"><table>
            <thead><tr><th>{groupBy === 'application' ? 'PWA / application' : groupBy}</th><th>Applications</th><th>Devices</th><th>Users</th><th>Workspaces</th><th>Sessions / launches</th><th>Active duration</th><th>First access</th><th>Last access</th><th>Source / freshness</th></tr></thead>
            <tbody>{usageRows.map((row) => <tr key={row.key}>
              <td>{row.key}</td><td>{[...row.applications].join(', ')}</td><td>{[...row.devices].join(', ')}</td><td>{[...row.users].join(', ')}</td><td>{[...row.workspaces].join(', ')}</td>
              <td>{row.sessions}</td><td>{Math.floor(row.durationSeconds / 60)} min</td><td>{formatAdminTime(row.firstAccess)}</td><td>{formatAdminTime(row.lastAccess)}</td>
              <td>{[...row.sources].join(', ')}<small className="table-subtext">{[...row.freshness].join(', ')}</small></td>
            </tr>)}</tbody>
          </table></div> : <EmptyState title="No application usage found" description="No usage records match this tenant, workspace, application, user, device and date range." />}
          <p className="data-limitation">Session ID, source IP, request result and explicit user history are not present in the supplied usage records.</p>
        </section>}

        {activePanel === 'assignments' && <section className="content-card operation-card">
          <div className="operation-heading"><h2>User-to-device history</h2><p>Current assignment is shown from inventory. Historical reassignment events are not available in the provided mock data.</p></div>
          {scoped.length ? <div className="table-card"><table>
            <thead><tr><th>User</th><th>Device</th><th>Workspace</th><th>Ownership</th><th>Assignment</th><th>Device record created</th><th>Last device update</th></tr></thead>
            <tbody>{scoped.map((device) => <tr key={device.device_id}>
              <td>{users.find((user) => user.id === device.assigned_user_id)?.name ?? 'Unassigned'}</td><td>{device.name}</td>
              <td>{workspaces.find((workspace) => workspace.id === device.workspace_id)?.name ?? 'Unknown'}</td><td>{device.ownership}</td>
              <td>{device.assigned_user_id ? 'Current' : 'Unassigned'}</td><td>{formatAdminTime(device.created_at)}</td><td>{formatAdminTime(device.updated_at)}</td>
            </tr>)}</tbody>
          </table></div> : <EmptyState title="No user-to-device records" description="Assignments for this workspace will appear here." />}
        </section>}

        {activePanel === 'inactivity' && <section className="content-card operation-card">
          <div className="operation-heading"><h2>Inactive and never-used queues</h2><p>Classification is based on meaningful PWA activity, not only MDM check-in.</p></div>
          {inactivityDevices.length ? <div className="table-card"><table>
            <thead><tr><th>Device</th><th>Assigned user</th><th>Activity class</th><th>Last PWA activity</th><th>Compliance</th><th>Alert</th><th>Action</th></tr></thead>
            <tbody>{inactivityDevices.map((device) => {
              const alert = alerts.find((item) => item.device_id === device.device_id && item.status === 'open' && ['device_not_seen', 'approval_needed'].includes(item.type))
              return <tr key={device.device_id}>
                <td>{device.name}</td><td>{users.find((user) => user.id === device.assigned_user_id)?.name ?? 'Unassigned'}</td><td>{device.activity_class}</td>
                <td>{formatAdminTime(device.last_used_app_usage.last_used_at)}<small className="table-subtext">{device.last_used_app_usage.source} · {device.last_used_app_usage.freshness}</small></td>
                <td>{device.compliance_state}</td><td>{alert?.title ?? 'No open inactivity alert'}</td>
                <td>{alert ? <button className="table-action" type="button" onClick={() => { setAcknowledgingAlert(alert.id); setAckReason(''); setAckError('') }}>Acknowledge</button> : '—'}</td>
              </tr>
            })}</tbody>
          </table></div> : <EmptyState title="No inactive devices" description="Inactive, dormant, never-used and unknown devices will be queued here." />}
        </section>}

        {activePanel === 'location' && <section className="content-card operation-card">
          <div className="operation-heading"><h2>Location history</h2><p className="access-warning">Location history is off by default. Enable only when supported, legally reviewed, transparently disclosed and explicitly configured. Network/IP observations are not proof of physical location.</p></div>
          <label className="check-field"><input type="checkbox" checked={locationEnabled} onChange={(event) => { setLocationEnabled(event.target.checked); setLocationViewed(false) }} />Enable location history for this view</label>
          {!locationEnabled && <p className="muted-copy">Location data is not displayed while this setting is off.</p>}
          {locationEnabled && <div>
            <button type="button" className="secondary-button" onClick={() => { setLocationViewOpen(true); setLocationError('') }}>View location history</button>
            <p className="data-limitation">Viewing location history records an audit event and requires a reason.</p>
            {locationViewed && (locationEvents.length ? <div className="data-list">{locationEvents.map((event) => <article key={event.id}>
              <div><strong>{event.source}</strong><small>{formatAdminTime(event.occurred_at)} · {event.application_name ?? 'No application context'}</small></div>
              <span>Provider location details are not present in the supplied mock event.</span>
            </article>)}</div> : <EmptyState title="No location history available" description="No provider location events exist for this workspace in the supplied mock data." />)}
          </div>}
        </section>}
      </>}

      {acknowledgingAlert && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setAcknowledgingAlert(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ack-alert-title">
          <h2 id="ack-alert-title">Acknowledge alert</h2>
          <label><span>Reason</span><textarea value={ackReason} onChange={(event) => { setAckReason(event.target.value); setAckError('') }} required /></label>
          {ackError && <p className="validation-message" role="alert">{ackError}</p>}
          <div className="modal-actions"><button type="button" onClick={() => setAcknowledgingAlert(null)}>Cancel</button><button className="primary-button" type="button" onClick={acknowledge}>Acknowledge</button></div>
        </div>
      </div>}

      {locationViewOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setLocationViewOpen(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="location-view-title">
          <h2 id="location-view-title">View location history</h2>
          <p className="access-warning">This is sensitive location data. Viewing it will be audited.</p>
          <label><span>Reason</span><textarea value={locationReason} onChange={(event) => { setLocationReason(event.target.value); setLocationError('') }} required /></label>
          {locationError && <p className="validation-message" role="alert">{locationError}</p>}
          <div className="modal-actions"><button type="button" onClick={() => setLocationViewOpen(false)}>Cancel</button><button className="primary-button" type="button" onClick={recordLocationView}>Record access and view</button></div>
        </div>
      </div>}
    </section>
  )
}

function commandTone(status: RemoteCommand['status']) {
  if (status === 'Completed') return 'good'
  if (status === 'Pending' || status === 'Acknowledged') return 'pending'
  return 'blocked'
}

export function RemoteCommandsTab({ requestOpen, onCloseRequest }: { requestOpen: boolean; onCloseRequest: () => void }) {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const canIssueCommands = user?.role.permissions.includes('devices.manage') ?? false
  const canManageDestructiveActions = canManageDestructiveDeviceActions(user)
  const [deviceId, setDeviceId] = useState('')
  const [commandName, setCommandName] = useState<RemoteCommand['command'] | ''>('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [dualApproval, setDualApproval] = useState(false)
  const [validationMessage, setValidationMessage] = useState('')
  const scoped = scopedDevices(deviceRecords, tenantId, workspaceId)
  const selectedDevice = scoped.find((device) => device.device_id === deviceId)
  const supported = supportedCommandsForDevice(selectedDevice).filter((command) =>
    canManageDestructiveActions || (command !== 'wipe' && command !== 'retire'),
  )
  const submit = () => {
    if (!canIssueCommands) {
      setValidationMessage('Your role cannot do this')
      return
    }
    if (!selectedDevice) {
      setValidationMessage('Select an enrolled device.')
      return
    }
    if (!supported.includes(commandName as RemoteCommand['command'])) {
      setValidationMessage('This command is not supported by the selected provider and enrollment.')
      return
    }
    if (!reason.trim()) {
      setValidationMessage('Enter a reason for this command.')
      return
    }
    if ((commandName === 'wipe' || commandName === 'retire') && !canManageDestructiveActions) {
      setValidationMessage('Your role cannot do this')
      return
    }
    if ((commandName === 'wipe' || commandName === 'retire') && !confirmed) {
      setValidationMessage('Confirm the destructive command before submitting.')
      return
    }
    requestRemoteCommand(
      selectedDevice,
      commandName as RemoteCommand['command'],
      reason,
      dualApproval,
      confirmed,
    )
    setReason('')
    setConfirmed(false)
    setDualApproval(false)
    setCommandName('')
    setValidationMessage('')
    onCloseRequest()
  }

  const deviceIds = new Set(scoped.map((device) => device.device_id))
  const commandRows = remoteCommands.filter((command) => deviceIds.has(command.device_id))

  return (
    <section className="device-tab-panel">
      {requestOpen && canIssueCommands && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCloseRequest()}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="remote-command-title">
          <h2 id="remote-command-title">Request remote command</h2>
          <label><span>Device</span><select value={deviceId} onChange={(event) => { setDeviceId(event.target.value); setCommandName(''); setValidationMessage('') }}>
            <option value="">Select a device</option>{scoped.map((device) => <option key={device.device_id} value={device.device_id}>{device.name} · {device.provider}</option>)}
          </select></label>
          {selectedDevice && <p className="data-limitation">Provider: {selectedDevice.provider} · Enrollment mode: {selectedDevice.enrollment_mode.replaceAll('_', ' ')} · Enrollment ID: {selectedDevice.provider_device_id || 'Not enrolled'} · Only provider- and enrollment-supported actions are offered.</p>}
          {supported.length ? <label><span>Command</span><select value={commandName} onChange={(event) => { setCommandName(event.target.value as RemoteCommand['command']); setValidationMessage('') }}>
            <option value="">Select a supported command</option>{supported.map((command) => <option key={command} value={command}>{command}</option>)}
          </select></label> : selectedDevice && <p className="error-state" role="alert">No remote commands are supported for this provider or enrollment.</p>}
          {commandName && <label><span>Reason</span><textarea value={reason} onChange={(event) => { setReason(event.target.value); setValidationMessage('') }} required /></label>}
          {(commandName === 'wipe' || commandName === 'retire') && <>
            <p className="access-warning">This destructive action requires explicit confirmation. It remains Pending until the provider reports completion.</p>
            <label className="check-field"><input type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.target.checked); setValidationMessage('') }} />I confirm this {commandName} request.</label>
            <label className="check-field"><input type="checkbox" checked={dualApproval} onChange={(event) => setDualApproval(event.target.checked)} />Require optional dual approval</label>
          </>}
          {validationMessage && <p className="validation-message" role="alert">{validationMessage}</p>}
          <div className="modal-actions"><button type="button" onClick={onCloseRequest}>Cancel</button><button className="primary-button" type="button" onClick={submit}>Submit request</button></div>
        </div>
      </div>}
      <section className="content-card operation-card">
        <div className="operation-heading"><h2>Remote commands</h2><p>Command status is provider-reported. Only Completed is treated as successful.</p></div>
        {commandRows.length ? <div className="table-card"><table>
          <thead><tr><th>Device</th><th>Provider</th><th>Command</th><th>Status</th><th>Dual approval</th><th>Requested by</th><th>Reason</th><th>Requested</th><th>Completion</th></tr></thead>
          <tbody>{commandRows.map((command) => {
            const device = scoped.find((item) => item.device_id === command.device_id)
            return <tr key={command.id}>
              <td>{device?.name ?? command.device_id}</td><td>{device?.provider ?? 'Unknown provider'}</td><td>{command.command}</td>
              <td><StatusBadge status={commandTone(command.status)}>{command.status}</StatusBadge>{command.status === 'Completed' && <small className="table-subtext">Completed by provider</small>}</td>
              <td>{command.requires_dual_approval ? command.dual_approval_state ?? 'pending' : 'Not required'}</td>
              <td>{command.requested_by}</td><td>{command.reason}</td><td>{formatAdminTime(command.requested_at)}</td><td>{command.completed_at ? formatAdminTime(command.completed_at) : 'Not completed'}</td>
            </tr>
          })}</tbody>
        </table></div> : <EmptyState title="No remote commands" description="Requests for supported providers and devices in this workspace will appear here." />}
        {scoped.length === 0 && <p className="error-state" role="alert">No devices are available in the active workspace scope.</p>}
      </section>
    </section>
  )
}
