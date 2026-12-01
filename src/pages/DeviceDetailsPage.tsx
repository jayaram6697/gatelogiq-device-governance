import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Check, Eye, EyeOff, LockKeyhole, Minus, X } from 'lucide-react'
import { Tabs } from '../components/Tabs'
import { EmptyState } from '../components/EmptyState'
import { useAuth } from '../auth/authContext'
import { canManageDestructiveDeviceActions } from '../auth/permissions'
import { activityEvents, appUsage, applications, complianceRules, remoteCommands, tenants, users, workspaces } from '../data/mockData'
import { deviceAuditEvents, deviceRecords, requestRemoteCommand, writeDeviceAudit } from '../data/deviceStore'
import { accessPolicyRecords, trackingPolicyRecords } from '../data/policyStore'
import type { AccessPolicy, Device, Identifier, RemoteCommand, Tenant, TrackingPolicy, User, Workspace } from '../types'
import { DeviceBadges, Freshness, InfoValue, PlatformIcon, SectionCard, StateBadge } from './mdmShared'
import { formatAdminTime, PAGE_REFERENCE_TIME, supportedCommandsForDevice, useScope } from './mdmUtils'

const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'identifiers', label: 'Identifiers' },
  { id: 'activity', label: 'Activity timeline' },
  { id: 'last-used', label: 'Last Used' },
  { id: 'applications', label: 'Applications' },
  { id: 'network', label: 'Network' },
  { id: 'compliance', label: 'Compliance' },
  { id: 'commands', label: 'Commands' },
  { id: 'audit', label: 'Audit' },
]

const signalNames: Record<string, string> = {
  mdm_last_seen: 'Last MDM sync',
  entra_last_signin: 'Last PWA / identity sign-in',
  app_usage_last_seen: 'Last PWA / app activity',
  network_last_seen: 'Last network observation',
  vpn_last_seen: 'Last VPN observation',
  wifi_last_seen: 'Last Wi-Fi observation',
  email_last_seen: 'Last email activity',
  manual_last_used: 'Last admin observation',
}

type DisplayIdentifier = Pick<Identifier, 'id' | 'value' | 'source' | 'first_seen' | 'last_seen' | 'current'> & {
  type: string
  confidence?: string
}

type AccessCheckStatus = 'pass' | 'fail' | 'not-evaluated'

type AccessDecisionCheck = {
  label: string
  status: AccessCheckStatus
  reason: string
  note?: string
}

function getDeviceAccessChecks(
  device: Device,
  assignedUser: User | undefined,
  inventory: Device[],
  tenants: Tenant[],
  workspaces: Workspace[],
  accessPolicies: AccessPolicy[],
  trackingPolicies: TrackingPolicy[],
  referenceTime: number,
): AccessDecisionCheck[] {
  const accessPolicy = accessPolicies.find((policy) =>
    policy.tenant_id === device.tenant_id && policy.workspace_id === device.workspace_id,
  ) ?? accessPolicies[0]
  const trackingPolicy = trackingPolicies.find((policy) =>
    policy.tenant_id === device.tenant_id && policy.workspace_id === device.workspace_id,
  ) ?? trackingPolicies[0]
  const activeTenant = tenants.some((tenant) => tenant.id === device.tenant_id && tenant.status === 'active')
  const hasWorkspaceMembership = assignedUser && workspaces.some((workspace) =>
    workspace.id === device.workspace_id &&
    workspace.tenant_id === device.tenant_id &&
    workspace.status === 'active' &&
    (assignedUser.workspace_id === workspace.id || workspace.user_ids?.includes(assignedUser.id)),
  )
  const providerSyncAge = device.last_used_mdm.observed_at
    ? (referenceTime - new Date(device.last_used_mdm.observed_at).getTime()) / 86_400_000
    : Number.POSITIVE_INFINITY
  const isRegistered = inventory.some((item) =>
    item.device_id === device.device_id && item.tenant_id === device.tenant_id,
  ) && Boolean(device.provider_device_id) && device.lifecycle_state === 'active'

  const companyWorkspaceStatus: AccessCheckStatus = !assignedUser
    ? 'not-evaluated'
    : activeTenant && assignedUser.tenant_id === device.tenant_id && hasWorkspaceMembership ? 'pass' : 'fail'
  const approvalStatus: AccessCheckStatus = device.approval_state !== 'approved'
    ? 'fail'
    : !accessPolicy ? 'not-evaluated'
      : accessPolicy.target_device_states.includes(device.lifecycle_state) &&
        accessPolicy.target_ownership.includes(device.ownership) ? 'pass' : 'fail'
  const complianceStatus: AccessCheckStatus = device.compliance_state !== 'compliant'
    ? 'fail'
    : !trackingPolicy ? 'not-evaluated'
      : device.last_used_mdm.freshness === 'fresh' &&
        providerSyncAge <= trackingPolicy.stale_source_days ? 'pass' : 'fail'

  const approvalReason = device.approval_state !== 'approved'
    ? `Device is ${device.approval_state} approval.`
    : !accessPolicy
      ? 'No access policy is available for this device scope.'
      : !accessPolicy.target_device_states.includes(device.lifecycle_state)
        ? `Device lifecycle is ${device.lifecycle_state}, which is not allowed by the policy.`
        : !accessPolicy.target_ownership.includes(device.ownership)
          ? `Device ownership is ${device.ownership}, which is not allowed by the policy.`
          : 'Approval is Approved and device state and ownership are allowed.'
  const complianceReason = device.compliance_state !== 'compliant'
    ? 'Compliance check failed.'
    : !trackingPolicy
      ? 'No tracking policy is available to check compliance freshness.'
      : complianceStatus === 'pass'
        ? 'Compliance is current and compliant.'
        : 'Compliance data is stale or unavailable.'

  return [
    {
      label: 'Valid user login',
      status: 'not-evaluated',
      reason: 'Identity authentication is not stored in this demo.',
    },
    {
      label: 'Correct company/workspace',
      status: companyWorkspaceStatus,
      reason: !assignedUser
        ? 'No assigned user is available to compare company and workspace.'
        : companyWorkspaceStatus === 'pass'
          ? 'Assigned user belongs to this company and workspace.'
          : 'Assigned user does not match the device company or workspace.',
    },
    {
      label: 'Device registered',
      status: isRegistered ? 'pass' : 'fail',
      reason: isRegistered
        ? 'Device is registered and active in inventory.'
        : 'Device is not registered and active in inventory.',
    },
    {
      label: 'Approved by IT admin',
      status: approvalStatus,
      reason: approvalReason,
    },
    {
      label: 'Meets security rules',
      status: complianceStatus,
      reason: complianceReason,
    },
    {
      label: 'Valid active session',
      status: 'not-evaluated',
      reason: 'Session and credential validity are not stored in this demo.',
    },
    {
      label: 'Allowed for this PWA',
      status: 'not-evaluated',
      reason: 'No selected PWA or active grant is available in this demo.',
    },
  ]
}

export function DeviceDetailsPage() {
  const { id } = useParams()
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') ?? 'overview')
  const [revealed, setRevealed] = useState(false)
  const [showReason, setShowReason] = useState(false)
  const [reason, setReason] = useState('')
  const [showAuditExport, setShowAuditExport] = useState(false)
  const [auditExportReason, setAuditExportReason] = useState('')
  const [, setRevision] = useState(0)
  const [showCommandForm, setShowCommandForm] = useState(false)
  const [commandAccessDialogOpen, setCommandAccessDialogOpen] = useState(false)
  const [commandType, setCommandType] = useState<RemoteCommand['command']>('sync')
  const [commandReason, setCommandReason] = useState('')
  const [commandConfirmed, setCommandConfirmed] = useState(false)
  const [commandDualApproval, setCommandDualApproval] = useState(false)
  const [commandError, setCommandError] = useState('')

  const requestedWorkspace = searchParams.get('workspaceId')
  const device = deviceRecords.find((item) => item.device_id === id && item.tenant_id === tenantId &&
    (requestedWorkspace === 'all' ||
      (requestedWorkspace && workspaces.some((workspace) => workspace.id === requestedWorkspace && workspace.tenantId === tenantId)
        ? item.workspace_id === requestedWorkspace
        : item.workspace_id === workspaceId)))
  const deviceEvents = activityEvents
    .filter((event) => event.device_id === device?.device_id)
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
  const timelineEvents = [
    ...deviceEvents.map((event) => ({
      id: event.id,
      occurredAt: event.occurred_at,
      label: event.type.replaceAll('_', ' '),
      source: event.source,
      details: [event.application_name, event.network_id ? `Network ${event.network_id}` : ''].filter(Boolean).join(' · '),
    })),
    ...deviceAuditEvents.filter((event) => event.target_id === device?.device_id).map((event) => ({
      id: event.id,
      occurredAt: event.timestamp,
      label: event.action.replaceAll('.', ' '),
      source: `Admin · ${event.actor_name}`,
      details: event.reason,
    })),
  ].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
  const deviceUsage = appUsage.filter((usage) => usage.device_id === device?.device_id)
  const deviceCommands = remoteCommands.filter((command) => command.device_id === device?.device_id)
  const deviceAudit = deviceAuditEvents.filter((event) => event.target_id === device?.device_id)
  const canRevealIdentifiers = user?.role.permissions.includes('identifiers.reveal') ?? false
  const canReadAudit = user?.role.permissions.includes('audit.read') ?? false
  const canIssueCommands = user?.role.permissions.includes('devices.manage') ?? false
  const canManageDestructiveActions = canManageDestructiveDeviceActions(user)
  const supportedCommands = supportedCommandsForDevice(device).filter((command) =>
    canManageDestructiveActions || (command !== 'wipe' && command !== 'retire'),
  )
  const openCommandForm = () => {
    if (!canIssueCommands) {
      setCommandAccessDialogOpen(true)
      return
    }
    setShowCommandForm(true)
  }

  const mask = (value: string) => value
    ? value.length < 7 ? '••••' : `${value.slice(0, 3)}••••${value.slice(-3)}`
    : 'Not reported'
  const reveal = () => {
    if (!device || !canRevealIdentifiers || !reason.trim() || !deviceRecords.find((item) => item.device_id === device.device_id && item.tenant_id === tenantId)) return
    setRevealed(true)
    setShowReason(false)
    writeDeviceAudit({
      device,
      action: 'device.reveal_identifier',
      reason,
      before: { identifiers_revealed: false },
      after: { identifiers_revealed: true },
      metadata: {
        identifier_types: [
          ...(device.provider_device_id ? ['provider_id'] : []),
          ...device.identifiers.map((identifier) => identifier.type),
        ].join(','),
      },
    })
    setReason('')
    setRevision((value) => value + 1)
  }
  const submitCommand = () => {
    if (!canIssueCommands) {
      setCommandError('Your role cannot do this')
      return
    }
    if ((commandType === 'wipe' || commandType === 'retire') && !canManageDestructiveActions) {
      setCommandError('Your role cannot do this')
      return
    }
    if (!device || !supportedCommands.includes(commandType)) {
      setCommandError('This command is not supported by the selected provider and enrollment.')
      return
    }
    if (!commandReason.trim()) {
      setCommandError('Enter a reason for this command.')
      return
    }
    if ((commandType === 'wipe' || commandType === 'retire') && !commandConfirmed) {
      setCommandError('Confirm this destructive command before submitting.')
      return
    }
    requestRemoteCommand(
      device,
      commandType,
      commandReason,
      (commandType === 'wipe' || commandType === 'retire') && commandDualApproval,
      commandConfirmed,
    )
    setShowCommandForm(false)
    setCommandReason('')
    setCommandConfirmed(false)
    setCommandDualApproval(false)
    setCommandError('')
    setRevision((value) => value + 1)
  }
  const exportAudit = () => {
    if (!device || !canReadAudit || !auditExportReason.trim()) return
    const records = deviceAuditEvents.filter((event) => event.target_id === device.device_id)
    const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${device.device_id}-audit.json`
    link.click()
    URL.revokeObjectURL(url)
    writeDeviceAudit({
      device,
      action: 'report.export',
      reason: auditExportReason,
      metadata: { format: 'JSON', scope: 'device audit' },
    })
    setShowAuditExport(false)
    setAuditExportReason('')
    setRevision((value) => value + 1)
  }

  if (!device) return <div className="content-card"><EmptyState title="Device not found" description="This device is unavailable in the active tenant scope." /></div>

  const workspace = workspaces.find((item) => item.id === device.workspace_id)
  const assignedUser = users.find((item) => item.id === device.assigned_user_id)
  const identifiers: DisplayIdentifier[] = [
    ...(device.provider_device_id ? [{
      id: `${device.device_id}-provider-id`,
      type: 'Provider ID',
      value: device.provider_device_id,
      source: device.provider,
      first_seen: device.created_at,
      last_seen: device.updated_at,
      current: true,
    }] : []),
    ...device.identifiers,
  ]
  const deviceComplianceRules = complianceRules.filter((rule) => rule.platform === 'All' || rule.platform === device.OS.platform)
  const accessChecks = getDeviceAccessChecks(
    device,
    assignedUser,
    deviceRecords,
    tenants,
    workspaces,
    accessPolicyRecords,
    trackingPolicyRecords,
    PAGE_REFERENCE_TIME,
  )
  const firstFailedAccessCheck = accessChecks.find((check) => check.status === 'fail')
  const accessAllowed = accessChecks.every((check) => check.status === 'pass')

  return (
    <>
      <header className="device-header-card">
        <div className="device-header-identity">
          <PlatformIcon platform={device.OS.platform} />
          <div className="device-header-copy">
            <span className="device-header-eyebrow">{device.OS.platform} device · {device.provider}</span>
            <h1>{device.name}</h1>
            <p>{device.device_id} · {workspace?.name ?? 'Unknown workspace'}</p>
            <div className="device-header-badges"><DeviceBadges device={device} /><StateBadge value={device.lifecycle_state} /></div>
          </div>
        </div>
        <div className="device-header-actions">
          <Link className="secondary-button" to={`/devices?workspaceId=${encodeURIComponent(device.workspace_id)}`}>All devices</Link>
          {supportedCommands.length > 0 && <button className={`primary-button${canIssueCommands ? '' : ' device-action-locked'}`} type="button" title={canIssueCommands ? 'Run a remote command' : 'Your role cannot do this'} onClick={openCommandForm}>
            Run command{!canIssueCommands && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
          </button>}
        </div>
      </header>
      <div className="device-detail-tabs"><Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} /></div>

      <SectionCard title={tabs.find((tab) => tab.id === activeTab)?.label ?? 'Overview'} className="tab-content">
        {activeTab === 'overview' && <>
          <div className="info-grid">
            <InfoValue label="Device UUID">{device.device_id}</InfoValue>
            <InfoValue label="Device name">{device.name}</InfoValue>
            <InfoValue label="Manufacturer / model">Not reported</InfoValue>
            <InfoValue label="Operating system">{device.OS.name} {device.OS.version} (build {device.OS.build})</InfoValue>
            <InfoValue label="Tenant">{device.tenant_id}</InfoValue>
            <InfoValue label="Workspace">{workspace?.name}</InfoValue>
            <InfoValue label="Ownership">{device.ownership}</InfoValue>
            <InfoValue label="Assigned user">{users.find((user) => user.id === device.assigned_user_id)?.name ?? 'Unassigned'}</InfoValue>
            <InfoValue label="Lifecycle">{device.lifecycle_state}</InfoValue>
            <InfoValue label="Approval">{device.approval_state}</InfoValue>
            <InfoValue label="Compliance">{device.compliance_state}</InfoValue>
            <InfoValue label="Created">{formatAdminTime(device.created_at)}</InfoValue>
            <InfoValue label="Updated">{formatAdminTime(device.updated_at)}</InfoValue>
          </div>
          <div className="device-identity-note">
            <strong>Permanent device ID</strong>
            <p>This ID stays with the device if its IP address changes, it is assigned to another employee, or it uses different apps. Its history stays with the same device record.</p>
          </div>
          <section className="access-decision-card" aria-labelledby="access-decision-title">
            <div className="access-decision-heading">
              <h3 id="access-decision-title">Access decision</h3>
              <p>Access is denied by default. It is allowed only when all 7 checks pass.</p>
            </div>
            <ol className="access-decision-checks">
              {accessChecks.map((check) => (
                <li className={`access-decision-check access-decision-check-${check.status}`} key={check.label}>
                  <span className="access-decision-icon" aria-hidden="true">
                    {check.status === 'pass' ? <Check size={14} /> : check.status === 'fail' ? <X size={14} /> : <Minus size={14} />}
                  </span>
                  <div className="access-decision-copy">
                    <strong>{check.label}</strong>
                    <p>{check.reason}</p>
                    {check.note && <small>{check.note}</small>}
                  </div>
                </li>
              ))}
            </ol>
            <p className="access-decision-footnote">Demo data. Live enforcement needs the API and identity provider.</p>
            <div className={`access-decision-result ${accessAllowed ? 'access-decision-result-allowed' : 'access-decision-result-denied'}`} role="status">
              <strong>{accessAllowed ? 'ACCESS ALLOWED' : 'ACCESS DENIED'}</strong>
              {!accessAllowed && <span>{firstFailedAccessCheck ? `Blocked by: ${firstFailedAccessCheck.label}` : 'Denied by default: session and PWA grant are not evaluated in this demo.'}</span>}
            </div>
          </section>
        </>}

        {activeTab === 'identifiers' && <div>
          <div className="section-action">
            <button type="button" className="secondary-button" disabled={!canRevealIdentifiers} onClick={() => revealed ? setRevealed(false) : setShowReason(true)}>
              {revealed ? <EyeOff size={16} /> : <Eye size={16} />}{revealed ? 'Hide' : 'Show'}
            </button>
            <span className="muted-copy">Identifier reveal permission: {canRevealIdentifiers ? 'authorized' : 'not authorized'}</span>
          </div>
          {identifiers.length ? <div className="identifier-list">
            {identifiers.map((identifier) => (
              <article key={identifier.id}>
                <div><strong>{identifier.type.toUpperCase()}</strong><span>{revealed ? identifier.value : mask(identifier.value)}</span></div>
                <small>{identifier.source} · {identifier.current ? 'Current' : 'Historical'}{identifier.confidence ? ` · ${identifier.confidence} confidence` : ''} · First seen {formatAdminTime(identifier.first_seen)} · Last seen {formatAdminTime(identifier.last_seen)}</small>
              </article>
            ))}
          </div> : <EmptyState title="No identifiers reported" description="The provider has not supplied identifiers for this device." />}
        </div>}

        {activeTab === 'activity' && (timelineEvents.length ? <div className="timeline">
          {timelineEvents.map((event) => (
            <article key={event.id}>
              <time>{formatAdminTime(event.occurredAt)}</time>
              <div><strong>{event.label}</strong><p>{event.source}{event.details ? ` · ${event.details}` : ''}</p>
              </div>
            </article>
          ))}
        </div> : <EmptyState title="No activity events" description="Device enrollment, access, compliance and network events will appear here when available." />)}

        {activeTab === 'last-used' && (Object.entries(device.last_used_signals).length ? <div className="signal-grid">
          {Object.entries(device.last_used_signals).map(([key, signal]) => (
            <article key={key}>
              <strong>{signalNames[key] ?? key.replaceAll('_', ' ')}</strong>
              <span>{formatAdminTime(signal.last_used_at)}</span>
              <small>Source: {signal.source}</small>
              <small>Observed: {formatAdminTime(signal.observed_at)}</small>
              <Freshness value={signal.freshness} />
            </article>
          ))}
        </div> : <EmptyState title="No last-used signals" description="No timestamp, source, or freshness information has been reported for this device." />)}

        {activeTab === 'applications' && (deviceUsage.length ? <div className="data-list">
          {deviceUsage.map((usage) => (
            <article key={usage.id}>
              <div><strong>{usage.application_name}</strong><small>{applications.find((application) => application.id === usage.application_id)?.publisher ?? usage.source} · {usage.source}</small></div>
              <div><span>First access {formatAdminTime(usage.first_used_at)} · Last access {formatAdminTime(usage.last_used_at)}</span><small>{usage.launch_count} sessions / launches · {Math.round(usage.foreground_seconds / 60)} active minutes</small><Freshness value={usage.freshness} /></div>
            </article>
          ))}
        </div> : <EmptyState title="No application usage" description="PWA access and session information is not available for this device." />)}

        {activeTab === 'network' && <div>
          <p className="notice-copy">IP address is an observed network attribute; it does not prove a device's physical location.</p>
          {deviceEvents.filter((event) => ['network_connection', 'wifi_connection', 'vpn_connection'].includes(event.type)).length ? (
            <div className="data-list">
              {deviceEvents.filter((event) => ['network_connection', 'wifi_connection', 'vpn_connection'].includes(event.type)).map((event) => (
                <article key={event.id}>
                  <div><strong>{event.type.replaceAll('_', ' ')}</strong><small>Source: {event.source} · Application context: {event.application_name ?? (typeof event.details.application_context === 'string' ? event.details.application_context : 'Not reported')}</small></div>
                  <div><span>Observed IP: {typeof event.details.source_ip === 'string' ? event.details.source_ip : 'Not provided'}</span><small>Timestamp: {formatAdminTime(event.occurred_at)} · Provider-reported network type: {typeof event.details.network_type === 'string' ? event.details.network_type : 'Not reported'} · Network ID: {event.network_id ?? 'Not reported'}</small></div>
                </article>
              ))}
            </div>
          ) : <EmptyState title="No network observations" description="Trusted request IP and provider-reported network observations are not present in the mock data." />}
        </div>}

        {activeTab === 'compliance' && <div>
          <div className="compliance-summary"><strong>Current result</strong><StateBadge value={device.compliance_state} /><span>Last evaluation: Not reported · Policy version: Not reported · Compliance freshness: Not reported</span></div>
          {deviceComplianceRules.length ? <div className="data-list">
            {deviceComplianceRules.map((rule) => (
              <article key={rule.id}>
                <div><strong>{rule.name}</strong><small>{rule.description}</small><small>Severity: {rule.severity} · {rule.required ? 'Required' : 'Recommended'} · Freshness: {rule.freshness_days} day(s)</small><small>Remediation: {rule.remediation_guidance}</small></div>
                <span>Outcome not reported by mock provider</span>
              </article>
            ))}
          </div> : <EmptyState title="No applicable compliance rules" description="No compliance rules are configured for this device platform." />}
          {device.compliance_state !== 'compliant' && <p className="notice-copy">Review failed or stale provider checks and request remediation before granting access.</p>}
          {device.compliance_state === 'compliant' && <p className="muted-copy">No remediation guidance is indicated by the available provider data.</p>}
        </div>}

        {activeTab === 'commands' && <div className="commands-tab-content">
          {supportedCommands.length === 0 && <p className="notice-copy">Remote commands are unavailable for this provider or enrollment mode.</p>}
          {deviceCommands.length ? <div className="data-list">
            {deviceCommands.map((command) => (
              <article key={command.id}>
                <div><strong>{command.command}</strong><small>Requested by {command.requested_by} · {formatAdminTime(command.requested_at)} · Reason: {command.reason}</small>
                  <small>Confirmation: {command.confirmation ?? ((command.command === 'wipe' || command.command === 'retire') ? 'Not recorded' : 'Not required')} · Dual approval: {command.requires_dual_approval ? command.dual_approval_state ?? 'pending' : 'Not required'}</small>
                  {command.failure_reason && <small>Failure: {command.failure_reason}</small>}
                </div>
                <div><StateBadge value={command.status} /><small>Provider operation ID: {command.id}</small></div>
              </article>
            ))}
          </div> : <EmptyState title="No commands" description="Supported command requests and provider execution status will appear here." />}
          {supportedCommands.length > 0 && <p className="commands-supported-copy">Supported now: {supportedCommands.join(', ')}.</p>}
        </div>}

        {activeTab === 'audit' && (canReadAudit ? <>
          <div className="section-action"><button type="button" className="secondary-button" onClick={() => setShowAuditExport(true)}>Export device audit</button></div>
          {deviceAudit.length ? <div className="data-list">
            {deviceAudit.map((event) => (
              <article key={event.id}><div><strong>{event.action}</strong><small>{event.actor_name} · {event.reason}</small></div><span>{formatAdminTime(event.timestamp)} · {event.result}</span></article>
            ))}
          </div> : <EmptyState title="No audit events" description="Audited device activity will appear here." />}
        </> : <p className="notice-copy">Audit permission is required to view device audit events.</p>)}
      </SectionCard>

      {showReason && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowReason(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reveal-title">
          <h2 id="reveal-title">Show identifiers</h2>
          <p>Identifier access is limited to authorized administrators and will be recorded in the audit log.</p>
          <label><span>Reason</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} required /></label>
          <div className="modal-actions"><button type="button" onClick={() => setShowReason(false)}>Cancel</button><button className="primary-button" type="button" disabled={!reason.trim()} onClick={reveal}>Show</button></div>
        </div>
      </div>}

      {showAuditExport && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowAuditExport(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="audit-export-title">
          <h2 id="audit-export-title">Export device audit</h2>
          <p>Exporting audit evidence will be recorded in the audit log.</p>
          <label><span>Reason</span><textarea value={auditExportReason} onChange={(event) => setAuditExportReason(event.target.value)} required /></label>
          <div className="modal-actions"><button type="button" onClick={() => setShowAuditExport(false)}>Cancel</button><button className="primary-button" type="button" disabled={!auditExportReason.trim()} onClick={exportAudit}>Export</button></div>
        </div>
      </div>}

      {commandAccessDialogOpen && <div
        className="modal-backdrop device-feedback-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => event.target === event.currentTarget && setCommandAccessDialogOpen(false)}
      >
        <div
          className="modal device-feedback-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="command-access-title"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setCommandAccessDialogOpen(false)
            } else if (event.key === 'Tab') {
              const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
              const first = buttons[0]
              const last = buttons[buttons.length - 1]
              if (!first || !last) return
              if (first === last) {
                event.preventDefault()
              } else if (event.shiftKey && document.activeElement === first) {
                event.preventDefault()
                last.focus()
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault()
                first.focus()
              }
            }
          }}
        >
          <h2 id="command-access-title">Action not allowed</h2>
          <p>Your role ({user?.role.name ?? 'Unknown role'}) cannot send commands to devices. Please contact your administrator.</p>
          <div className="modal-actions"><button type="button" autoFocus onClick={() => setCommandAccessDialogOpen(false)}>OK</button></div>
        </div>
      </div>}

      {showCommandForm && canIssueCommands && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowCommandForm(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="command-title">
          <h2 id="command-title">Run command</h2>
          {supportedCommands.length ? <>
            <label><span>Command</span><select value={commandType} onChange={(event) => { setCommandType(event.target.value as RemoteCommand['command']); setCommandError('') }}>{supportedCommands.map((command) => <option key={command} value={command}>{command}</option>)}</select></label>
            <label><span>Reason</span><textarea value={commandReason} onChange={(event) => { setCommandReason(event.target.value); setCommandError('') }} required /></label>
            {(commandType === 'wipe' || commandType === 'retire') && <>
              <p className="notice-copy">{commandType} remains Pending until the provider reports completion. Explicit confirmation and a reason are required.</p>
              <label className="confirm-check"><input type="checkbox" checked={commandConfirmed} onChange={(event) => { setCommandConfirmed(event.target.checked); setCommandError('') }} />I confirm this destructive command.</label>
              <label className="confirm-check"><input type="checkbox" checked={commandDualApproval} onChange={(event) => setCommandDualApproval(event.target.checked)} />Require optional dual approval</label>
            </>}
            {commandError && <p className="validation-message" role="alert">{commandError}</p>}
            <div className="modal-actions"><button type="button" onClick={() => setShowCommandForm(false)}>Cancel</button><button className="primary-button" type="button" onClick={submitCommand}>Submit command</button></div>
          </> : <>
            <p>Commands are unavailable for this provider or enrollment mode.</p><div className="modal-actions"><button type="button" onClick={() => setShowCommandForm(false)}>Close</button></div>
          </>}
        </div>
      </div>}
    </>
  )
}
