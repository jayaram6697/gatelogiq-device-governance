import type {
  ActivityClass,
  ActivityEvent,
  Alert,
  AppUsage,
  Application,
  AuditEvent,
  ComplianceRule,
  Device,
  Identifier,
  LastUsedSignal,
  MdmProvider,
  Notification,
  RemoteCommand,
  Report,
  Role,
  Tenant,
  TrackingPolicy,
  User,
  Workspace,
} from '../types'

export const tenants: Tenant[] = [
  { id: 'tenant-acme', name: 'Acme Group', status: 'active', created_at: '2024-01-10T09:00:00Z' },
  { id: 'tenant-northstar', name: 'Northstar Ltd', status: 'active', created_at: '2024-03-18T09:00:00Z' },
]

export const workspaces: Workspace[] = [
  { id: 'ws-hq', tenantId: 'tenant-acme', tenant_id: 'tenant-acme', name: 'Head office', status: 'active' },
  { id: 'ws-ops', tenantId: 'tenant-acme', tenant_id: 'tenant-acme', name: 'Operations', status: 'active' },
  { id: 'ws-uk', tenantId: 'tenant-northstar', tenant_id: 'tenant-northstar', name: 'UK office', status: 'active' },
]

export const applications: Application[] = [
  { id: 'app-gatelogiq', name: 'GateLogiq', publisher: 'GateLogiq Ltd', bundle_id: 'com.gatelogiq.admin', version: '4.8.0', platforms: ['iOS', 'Android', 'Windows'] },
  { id: 'app-teams', name: 'Microsoft Teams', publisher: 'Microsoft', bundle_id: 'com.microsoft.teams', version: '7.14.1', platforms: ['iOS', 'Android', 'Windows'] },
  { id: 'app-outlook', name: 'Microsoft Outlook', publisher: 'Microsoft', bundle_id: 'com.microsoft.outlook', version: '4.2502.0', platforms: ['iOS', 'Android', 'Windows'] },
]

export const roles: Role[] = [
  { id: 'role-admin', name: 'Administrator', permissions: ['devices.read', 'devices.manage', 'policies.manage', 'audit.read', 'identifiers.reveal'] },
  { id: 'role-operator', name: 'Device operator', permissions: ['devices.read', 'devices.manage', 'audit.read'] },
  { id: 'role-auditor', name: 'Auditor', permissions: ['devices.read', 'audit.read', 'reports.create'] },
]

export const users: User[] = [
  { id: 'user-alex', name: 'Alex Morgan', email: 'alex.morgan@example.com', role_id: 'role-admin', role: roles[0], tenant_id: 'tenant-acme', workspace_id: 'ws-hq', status: 'active' },
  { id: 'user-sam', name: 'Sam Lee', email: 'sam.lee@example.com', role_id: 'role-operator', role: roles[1], tenant_id: 'tenant-acme', workspace_id: 'ws-ops', status: 'active' },
  { id: 'user-priya', name: 'Priya Shah', email: 'priya.shah@example.com', role_id: 'role-auditor', role: roles[2], tenant_id: 'tenant-northstar', workspace_id: 'ws-uk', status: 'active' },
]

export type AdminUser = (typeof users)[number]
export const adminUser: AdminUser = users[0]

export const mdmProviders: MdmProvider[] = [
  { id: 'provider-intune', name: 'Microsoft Intune', type: 'Intune', status: 'connected', capabilities: { inventory: true, compliance: true, remote_commands: true, app_usage: true, network_observation: true, identifier_resolution: true }, last_sync_at: '2026-11-28T09:30:00+05:30' },
  { id: 'provider-jamf', name: 'Jamf Pro', type: 'Jamf', status: 'connected', capabilities: { inventory: true, compliance: true, remote_commands: true, app_usage: true, network_observation: false, identifier_resolution: true }, last_sync_at: '2026-11-28T09:10:00+05:30' },
  { id: 'provider-entra', name: 'Microsoft Entra', type: 'Microsoft Entra', status: 'connected', capabilities: { inventory: false, compliance: false, remote_commands: false, app_usage: false, network_observation: true, identifier_resolution: true }, last_sync_at: '2026-11-28T09:25:00+05:30' },
]

export type ActivityThresholds = {
  activeTodayDays: number
  recentlyActiveDays: number
  inactiveDays: number
  dormantDays: number
  staleSourceDays: number
}

export const defaultActivityThresholds: ActivityThresholds = {
  activeTodayDays: 1,
  recentlyActiveDays: 7,
  inactiveDays: 30,
  dormantDays: 30,
  staleSourceDays: 14,
}

export function classifyActivity(signals: LastUsedSignal[] | null | undefined, thresholds: ActivityThresholds = defaultActivityThresholds): ActivityClass {
  if (!signals?.length) return 'Unknown'
  const knownDates = signals
    .map((signal) => signal.last_used_at ? new Date(signal.last_used_at) : null)
    .filter((date): date is Date => Boolean(date) && !Number.isNaN(date?.getTime()))
  if (!knownDates.length) return signals.some((signal) => signal.freshness === 'fresh') ? 'Never Used' : 'Unknown'

  const latest = new Date(Math.max(...knownDates.map((date) => date.getTime())))
  const ageDays = Math.max(0, (Date.now() - latest.getTime()) / 86_400_000)
  if (ageDays > thresholds.dormantDays) return 'Dormant'
  if (ageDays > thresholds.recentlyActiveDays && ageDays <= thresholds.inactiveDays) return 'Inactive'
  if (ageDays > thresholds.activeTodayDays && ageDays <= thresholds.recentlyActiveDays) return 'Recently Active'
  if (ageDays <= thresholds.activeTodayDays) return 'Active Today'
  return 'Unknown'
}

const isoAtOffset = (daysAgo: number, hour = 9) => {
  const date = new Date('2026-11-28T10:00:00+05:30')
  date.setUTCDate(date.getUTCDate() - daysAgo)
  date.setUTCHours(hour - 5, 30, 0, 0)
  return date.toISOString()
}

function signal(source: string, daysAgo: number | null): LastUsedSignal {
  if (daysAgo === null) return { source, observed_at: null, freshness: 'unknown', last_used_at: null }
  const stale = daysAgo > 14
  return {
    source,
    observed_at: isoAtOffset(stale ? 15 : 1),
    freshness: stale ? 'stale' : 'fresh',
    last_used_at: isoAtOffset(daysAgo),
  }
}

const lifecycleStates: Device['lifecycle_state'][] = ['active', 'pending', 'retired', 'quarantined', 'lost', 'stolen']
const ownershipTypes: Device['ownership'][] = ['company', 'personal', 'shared', 'unknown']
const platforms: Device['OS']['platform'][] = ['iOS', 'Android', 'Windows']

export const devices: Device[] = Array.from({ length: 40 }, (_, index) => {
  const platform = platforms[index % platforms.length]
  const tenantId = index < 30 ? 'tenant-acme' : 'tenant-northstar'
  const workspaceId = index < 20 ? 'ws-hq' : index < 30 ? 'ws-ops' : 'ws-uk'
  const lifecycleState = lifecycleStates[index % lifecycleStates.length]
  const ownership = ownershipTypes[index % ownershipTypes.length]
  const approvalState: Device['approval_state'] = index % 9 === 0 ? 'pending' : index % 17 === 0 ? 'rejected' : 'approved'
  const complianceState: Device['compliance_state'] = index % 11 === 0 ? 'noncompliant' : index % 7 === 0 ? 'warning' : 'compliant'
  const age = index % 13 === 0 ? null : index % 10 === 0 ? 95 : index % 7 === 0 ? 35 : index % 4 === 0 ? 9 : index % 3 === 0 ? 3 : 0
  const serial = `SER-${String(index + 1).padStart(4, '0')}`
  const imei = platform === 'Windows' ? '' : `35${String(index + 1).padStart(13, '0')}`
  const macs = index % 8 === 0 ? [] : [`02:00:00:00:${String(index).padStart(2, '0')}:01`, ...(index % 12 === 0 ? [`02:00:00:00:${String(index).padStart(2, '0')}:02`] : [])]
  const os = {
    iOS: { platform: 'iOS' as const, name: 'iOS', version: `${17 + (index % 2)}.0`, build: `23A${100 + index}` },
    Android: { platform: 'Android' as const, name: 'Android', version: `${13 + (index % 3)}.0`, build: `AP${1000 + index}` },
    Windows: { platform: 'Windows' as const, name: 'Windows', version: '11', build: `23H2.${22000 + index}` },
  }[platform]
  const identifiers: Identifier[] = [
    { id: `ident-${index}-serial`, type: 'serial', value: serial, source: 'Inventory provider', first_seen: isoAtOffset(180), last_seen: isoAtOffset(1), current: true, confidence: 'high' },
    ...(imei ? [{ id: `ident-${index}-imei`, type: 'imei' as const, value: imei, source: 'Carrier sync', first_seen: isoAtOffset(150), last_seen: isoAtOffset(index % 5), current: true, confidence: 'high' as const }] : []),
    ...macs.map((mac, macIndex) => ({ id: `ident-${index}-mac-${macIndex}`, type: 'mac' as const, value: mac, source: macIndex === 0 ? 'Network discovery' : 'MDM inventory', first_seen: isoAtOffset(120 - macIndex * 20), last_seen: isoAtOffset(index % 10), current: macIndex === 0, confidence: 'medium' as const })),
  ]
  const signals = {
    mdm: signal(index % 12 === 0 ? 'MDM provider' : 'Intune', age),
    entra: signal('Microsoft Entra', index % 9 === 0 ? 42 : age),
    app: index % 11 === 0
      ? { source: 'App usage', observed_at: isoAtOffset(1), freshness: 'fresh' as const, last_used_at: null }
      : signal('App usage', age),
    network: signal('Network observation', index % 8 === 0 ? 30 : age),
    vpn: signal('VPN gateway', index % 6 === 0 ? 20 : age),
    wifi: signal('Wireless controller', index % 15 === 0 ? null : age),
    email: signal('Email provider', index % 14 === 0 ? 45 : age),
    manual: signal('Admin note', index % 13 === 0 ? null : age),
  }
  const lastUsedSignals: Record<string, LastUsedSignal> = {
    mdm_last_seen: signals.mdm,
    entra_last_signin: signals.entra,
    app_usage_last_seen: signals.app,
    network_last_seen: signals.network,
    vpn_last_seen: signals.vpn,
    wifi_last_seen: signals.wifi,
    email_last_seen: signals.email,
    manual_last_used: signals.manual,
  }

  return {
    device_id: `device-${String(index + 1).padStart(3, '0')}`,
    id: `device-${String(index + 1).padStart(3, '0')}`,
    name: `${platform} device ${String(index + 1).padStart(2, '0')}`,
    provider: platform === 'iOS' ? 'Jamf Pro' : 'Microsoft Intune',
    provider_device_id: `provider-device-${index + 1}`,
    tenant_id: tenantId,
    workspace_id: workspaceId,
    serial,
    imei,
    MACs: macs,
    mac_addresses: identifiers.filter((identifier) => identifier.type === 'mac'),
    OS: os,
    os,
    ownership,
    assigned_user: index % 5 === 0 ? null : users[index % users.length].id,
    assigned_user_id: index % 5 === 0 ? null : users[index % users.length].id,
    lifecycle_state: lifecycleState,
    approval_state: approvalState,
    compliance_state: complianceState,
    activity_class: classifyActivity([signals.app]),
    identifiers,
    last_used_mdm: signals.mdm,
    last_used_azure_ad: signals.entra,
    last_used_app_usage: signals.app,
    last_used_network: signals.network,
    last_used_vpn: signals.vpn,
    last_used_wifi: signals.wifi,
    last_used_email: signals.email,
    last_used_manual: signals.manual,
    last_used_signals: lastUsedSignals,
    tags: index % 4 === 0 ? ['Remote'] : ['Managed'],
    updated_at: isoAtOffset(1),
    created_at: isoAtOffset(180 + index),
  }
})

export const complianceRules: ComplianceRule[] = [
  { id: 'rule-os', name: 'Supported operating system', description: 'Devices must use a supported operating system version.', platform: 'All', severity: 'high', enabled: true, required: true },
  { id: 'rule-encryption', name: 'Disk encryption', description: 'Storage encryption must be enabled.', platform: 'All', severity: 'critical', enabled: true, required: true },
  { id: 'rule-screen-lock', name: 'Screen lock', description: 'A screen lock must protect the device.', platform: 'All', severity: 'medium', enabled: true, required: true },
  { id: 'rule-patch', name: 'Recent security update', description: 'Devices must install recent security updates.', platform: 'All', severity: 'high', enabled: true, required: true },
]

export const accessPolicies = [
  { id: 'policy-access', name: 'Managed device access', description: 'Require managed and compliant devices.', tenant_id: 'tenant-acme', workspace_id: 'ws-hq', enabled: true, target_device_states: ['active' as const], target_ownership: ['company' as const, 'personal' as const], allowed: true, requires_approval: true },
]

export const trackingPolicies: TrackingPolicy[] = [
  { id: 'policy-tracking', name: 'Device activity tracking', description: 'Controls activity and source freshness thresholds.', tenant_id: 'tenant-acme', workspace_id: 'ws-hq', enabled: true, activity_threshold_days: 7, dormant_threshold_days: 90, stale_source_days: 14, retain_activity_days: 365 },
]

export const activityEvents: ActivityEvent[] = Array.from({ length: 160 }, (_, index) => {
  const device = devices[index % devices.length]
  const types: ActivityEvent['type'][] = ['mdm_checkin', 'app_usage', 'login', 'network_connection', 'wifi_connection', 'vpn_connection', 'policy_sync']
  const type = types[index % types.length]
  const occurredAt = isoAtOffset(index % 100)
  return {
    id: `activity-${String(index + 1).padStart(4, '0')}`,
    device_id: device.device_id,
    tenant_id: device.tenant_id,
    workspace_id: device.workspace_id,
    type,
    source: type === 'login' ? 'Microsoft Entra' : type.includes('network') ? 'Network observation' : 'MDM provider',
    occurred_at: occurredAt,
    first_seen: occurredAt,
    last_seen: occurredAt,
    application_id: type === 'app_usage' ? applications[index % applications.length].id : null,
    application_name: type === 'app_usage' ? applications[index % applications.length].name : null,
    network_id: type.includes('network') || type.includes('wifi') ? `network-${index % 5}` : null,
    details: { index, platform: device.OS.platform },
  }
})

export const appUsage: AppUsage[] = devices.slice(0, 30).flatMap((device, deviceIndex) =>
  applications.map((application, applicationIndex) => ({
    id: `usage-${deviceIndex}-${applicationIndex}`,
    device_id: device.device_id,
    application_id: application.id,
    application_name: application.name,
    source: 'MDM app inventory',
    first_used_at: isoAtOffset(120),
    last_used_at: deviceIndex % 13 === 0 ? null : isoAtOffset((deviceIndex + applicationIndex) % 20),
    foreground_seconds: 300 + deviceIndex * 42 + applicationIndex * 180,
    launch_count: 2 + deviceIndex % 18,
    observed_at: isoAtOffset(1),
    freshness: deviceIndex % 13 === 0 ? 'unknown' as const : 'fresh' as const,
  })),
)

export const alerts: Alert[] = Array.from({ length: 12 }, (_, index) => ({
  id: `alert-${String(index + 1).padStart(3, '0')}`,
  tenant_id: index < 9 ? 'tenant-acme' : 'tenant-northstar',
  workspace_id: index < 6 ? 'ws-hq' : index < 9 ? 'ws-ops' : 'ws-uk',
  device_id: index % 3 === 0 ? devices[index].device_id : null,
  type: (['compliance_failed', 'approval_needed', 'device_not_seen', 'duplicate_identifier', 'stale_provider', 'lost_device', 'command_failed', 'policy_violation'] as const)[index % 8],
  severity: (['high', 'medium', 'low'] as const)[index % 3],
  status: index === 0 ? 'acknowledged' : index === 10 ? 'resolved' : 'open',
  title: ['Compliance check failed', 'Approval needed', 'Device not seen', 'Duplicate identifier'][index % 4],
  message: 'Review this alert and confirm the expected device condition.',
  unread: index < 3,
  created_at: isoAtOffset(index % 12),
  resolved_at: index === 10 ? isoAtOffset(1) : null,
}))

export const unreadAlertCount = alerts.filter((alert) => alert.unread).length

export const notifications: Notification[] = alerts.slice(0, 8).map((alert, index) => ({
  id: `notification-${index + 1}`,
  user_id: adminUser.id,
  tenant_id: alert.tenant_id,
  workspace_id: alert.workspace_id,
  title: alert.title,
  message: alert.message,
  type: alert.type,
  read: !alert.unread,
  created_at: alert.created_at,
  link: alert.device_id ? `/devices/${alert.device_id}` : null,
}))

export const remoteCommands: RemoteCommand[] = Array.from({ length: 8 }, (_, index) => ({
  id: `command-${String(index + 1).padStart(3, '0')}`,
  device_id: devices[index * 3].device_id,
  tenant_id: devices[index * 3].tenant_id,
  workspace_id: devices[index * 3].workspace_id,
  command: (['sync', 'lock', 'restart', 'locate', 'retire'] as const)[index % 5],
  status: (['Pending', 'Acknowledged', 'Completed', 'Failed'] as const)[index % 4],
  requested_by: users[index % users.length].name,
  reason: 'Administrative maintenance',
  requested_at: isoAtOffset(index % 5),
  acknowledged_at: index % 4 === 0 ? null : isoAtOffset((index % 5) + 1),
  completed_at: index % 4 === 2 ? isoAtOffset(index % 5) : null,
  failed_at: index % 4 === 3 ? isoAtOffset(index % 5) : null,
  failure_reason: index % 4 === 3 ? 'Device did not respond before the timeout.' : null,
}))

export const commands = remoteCommands
export const auditActions = [
  'tenant.create', 'tenant.update', 'workspace.switch', 'workspace.create', 'device.view',
  'device.reveal_identifier', 'device.approve', 'device.reject', 'device.retire',
  'device.quarantine', 'device.command', 'policy.create', 'policy.update', 'policy.delete',
  'report.create', 'report.export', 'user.update', 'role.update',
] as const

export const auditEvents: AuditEvent[] = Array.from({ length: 150 }, (_, index) => {
  const actor = users[index % users.length]
  const action = auditActions[index % auditActions.length]
  const targetType = action.startsWith('device.') ? 'device' : action.startsWith('policy.') ? 'policy' : action.startsWith('report.') ? 'report' : action.startsWith('tenant.') ? 'tenant' : action.startsWith('workspace.') ? 'workspace' : action.startsWith('role.') ? 'role' : 'user'
  return {
    audit_event_id: `audit-${String(index + 1).padStart(4, '0')}`,
    id: `audit-${String(index + 1).padStart(4, '0')}`,
    tenant_id: actor.tenant_id,
    workspace_id: actor.workspace_id,
    actor_id: actor.id,
    actor_name: actor.name,
    action,
    target_type: targetType,
    target_id: targetType === 'device' ? devices[index % devices.length].device_id : `${targetType}-${index + 1}`,
    reason: index % 9 === 0 ? 'Required for incident response.' : 'Routine administration.',
    timestamp: isoAtOffset(index % 90, 9 + (index % 8)),
    created_at: isoAtOffset(index % 90, 9 + (index % 8)),
    result: index % 19 === 0 ? 'failure' : 'success',
    ip_address: `10.20.${index % 250}.${(index * 7) % 250}`,
    user_agent: 'GateLogiq Admin Console',
    before: null,
    after: { status: 'updated' },
    metadata: { sequence: index + 1, source: 'Mock data' },
  }
})

export const reports: Report[] = [
  { id: 'report-device-status', name: 'Device status', description: 'Device lifecycle and compliance status.', tenant_id: 'tenant-acme', workspace_id: 'ws-hq', created_by: 'Alex Morgan', created_at: isoAtOffset(2), format: 'xlsx', status: 'ready' },
  { id: 'report-activity', name: 'Device activity', description: 'Activity by device and source.', tenant_id: 'tenant-acme', workspace_id: 'ws-hq', created_by: 'Alex Morgan', created_at: isoAtOffset(5), format: 'csv', status: 'ready' },
  { id: 'report-audit', name: 'Admin audit', description: 'Admin actions and audit reasons.', tenant_id: 'tenant-northstar', workspace_id: 'ws-uk', created_by: 'Priya Shah', created_at: isoAtOffset(8), format: 'pdf', status: 'generating' },
]
