import { adminUser, alerts, auditEvents, devices, remoteCommands, users, workspaces } from './mockData'
import type { AuditAction, AuditEvent, Device, LastUsedSignal, RemoteCommand, User } from '../types'
import { canManageDestructiveDeviceActions } from '../auth/permissions'

const AUTH_AUDIT_STORAGE_KEY = 'gatelogiq.demo.audit-events'

function restoreAuthAuditEvents() {
  const saved = sessionStorage.getItem(AUTH_AUDIT_STORAGE_KEY)
  if (!saved) return []
  try {
    const stored = JSON.parse(saved) as unknown
    if (!Array.isArray(stored)) {
      sessionStorage.removeItem(AUTH_AUDIT_STORAGE_KEY)
      return []
    }
    return stored.filter((entry): entry is AuditEvent => {
      if (typeof entry !== 'object' || entry === null) return false
      const event = entry as Partial<AuditEvent>
      return event.action === 'auth.sign_in' || event.action === 'auth.sign_out'
    })
  } catch {
    sessionStorage.removeItem(AUTH_AUDIT_STORAGE_KEY)
    return []
  }
}

export const deviceRecords: Device[] = devices.map((device) => ({ ...device }))
export const deviceAuditEvents: AuditEvent[] = [...auditEvents, ...restoreAuthAuditEvents()]

let deviceSequence = deviceRecords.reduce((maximum, device) => {
  const sequence = Number(device.device_id.match(/^device-(\d+)$/)?.[1] ?? 0)
  return Math.max(maximum, sequence)
}, 0)
let auditSequence = deviceAuditEvents.length
let auditActor: User = adminUser

export function setAuditActor(user: User) {
  auditActor = user
}

type RegisterDeviceInput = {
  name: string
  platform: Device['OS']['platform']
  osVersion: string
  serial: string
  assignedUserId: string | null
  ownership: Exclude<Device['ownership'], 'unknown'>
  tenantId: string
  workspaceId: string
  reason: string
}

export function addDeviceRecord(input: RegisterDeviceInput) {
  if (!auditActor.role.permissions.includes('devices.manage')) {
    throw new Error('Your role cannot do this')
  }
  if (!input.reason.trim()) {
    throw new Error('A reason is required to register a device.')
  }
  if (!workspaces.some((workspace) =>
    workspace.id === input.workspaceId && workspace.tenantId === input.tenantId && workspace.status === 'active',
  )) {
    throw new Error('Choose an active workspace in the active tenant.')
  }
  if (input.assignedUserId && !users.some((user) =>
    user.id === input.assignedUserId && user.tenant_id === input.tenantId && user.status === 'active',
  )) {
    throw new Error('Choose an active user in the active tenant.')
  }

  deviceSequence += 1
  const deviceId = `device-${String(deviceSequence).padStart(3, '0')}`
  const timestamp = new Date().toISOString()
  const createSignal = (source: string): LastUsedSignal => ({
    source,
    observed_at: null,
    freshness: 'unknown',
    last_used_at: null,
  })
  const signals = {
    mdm: createSignal('Manual registration'),
    entra: createSignal('Microsoft Entra'),
    app: createSignal('App usage'),
    network: createSignal('Network observation'),
    vpn: createSignal('VPN gateway'),
    wifi: createSignal('Wireless controller'),
    email: createSignal('Email provider'),
    manual: createSignal('Admin note'),
  }
  const serialIdentifier = {
    id: `${deviceId}-serial`,
    type: 'serial' as const,
    value: input.serial.trim(),
    source: 'Administrator registration',
    first_seen: timestamp,
    last_seen: timestamp,
    current: true,
    confidence: 'medium' as const,
  }
  const os = {
    platform: input.platform,
    name: input.platform,
    version: input.osVersion.trim(),
    build: 'Not reported',
  }
  const device: Device = {
    device_id: deviceId,
    id: deviceId,
    name: input.name.trim(),
    provider: 'Manual registration',
    provider_device_id: '',
    tenant_id: input.tenantId,
    workspace_id: input.workspaceId,
    serial: input.serial.trim(),
    imei: '',
    MACs: [],
    mac_addresses: [],
    OS: os,
    os,
    enrollment_mode: 'unknown',
    ownership: input.ownership,
    assigned_user: input.assignedUserId,
    assigned_user_id: input.assignedUserId,
    lifecycle_state: 'active',
    approval_state: 'pending',
    compliance_state: 'unknown',
    activity_class: 'Unknown',
    identifiers: [serialIdentifier],
    last_used_mdm: signals.mdm,
    last_used_azure_ad: signals.entra,
    last_used_app_usage: signals.app,
    last_used_network: signals.network,
    last_used_vpn: signals.vpn,
    last_used_wifi: signals.wifi,
    last_used_email: signals.email,
    last_used_manual: signals.manual,
    last_used_signals: {
      mdm_last_seen: signals.mdm,
      entra_last_signin: signals.entra,
      app_usage_last_seen: signals.app,
      network_last_seen: signals.network,
      vpn_last_seen: signals.vpn,
      wifi_last_seen: signals.wifi,
      email_last_seen: signals.email,
      manual_last_used: signals.manual,
    },
    tags: ['Manual registration'],
    updated_at: timestamp,
    created_at: timestamp,
  }

  deviceRecords.push(device)
  writeDeviceAudit({
    device,
    action: 'device.register',
    reason: input.reason.trim(),
    after: {
      name: device.name,
      platform: device.OS.platform,
      approval_state: device.approval_state,
      lifecycle_state: device.lifecycle_state,
      compliance_state: device.compliance_state,
    },
  })
  return device
}

export function updateDeviceRecord(
  deviceId: string,
  tenantId: string,
  changes: Partial<Pick<Device, 'approval_state' | 'lifecycle_state'>>,
) {
  const device = deviceRecords.find((record) => record.device_id === deviceId && record.tenant_id === tenantId)
  if (!device) return null
  Object.assign(device, changes, { updated_at: new Date().toISOString() })
  return device
}

export function requestRemoteCommand(
  device: Device,
  commandName: RemoteCommand['command'],
  reason: string,
  requiresDualApproval: boolean,
  confirmed: boolean,
) {
  if (!auditActor.role.permissions.includes('devices.manage')) {
    throw new Error('Your role cannot do this')
  }
  if ((commandName === 'wipe' || commandName === 'retire') && !canManageDestructiveDeviceActions(auditActor)) {
    throw new Error('Your role cannot do this')
  }
  const confirmationRequired = commandName === 'wipe' || commandName === 'retire'
  if (confirmationRequired && !confirmed) {
    throw new Error('Confirm the destructive command before submitting.')
  }
  const timestamp = new Date().toISOString()
  const command: RemoteCommand = {
    id: `command-live-${Date.now()}`,
    device_id: device.device_id,
    tenant_id: device.tenant_id,
    workspace_id: device.workspace_id,
    command: commandName,
    status: 'Pending',
    requested_by: auditActor.name,
    reason,
    requested_at: timestamp,
    acknowledged_at: null,
    completed_at: null,
    failed_at: null,
    failure_reason: null,
    confirmation: confirmationRequired ? 'Confirmed' : 'Not required',
    requires_dual_approval: requiresDualApproval,
    dual_approval_state: requiresDualApproval ? 'pending' : 'not_required',
  }
  remoteCommands.unshift(command)
  writeDeviceAudit({
    device,
    action: 'device.command',
    reason,
    after: { command: commandName, status: 'Pending', requires_dual_approval: requiresDualApproval },
    metadata: { command_id: command.id, status: command.status, requires_dual_approval: requiresDualApproval },
  })
  return command
}

export function acknowledgeMockAlert(alertId: string, reason: string) {
  const alert = alerts.find((item) => item.id === alertId)
  if (!alert || alert.status !== 'open') return null
  const before = { status: alert.status, unread: alert.unread }
  alert.status = 'acknowledged'
  alert.acknowledged_at = new Date().toISOString()
  alert.unread = false
  writeAuditEvent({
    tenant_id: alert.tenant_id,
    workspace_id: alert.workspace_id,
    action: 'alert.acknowledge',
    target_type: 'alert',
    target_id: alert.id,
    reason,
    before,
    after: { status: alert.status, unread: alert.unread, acknowledged_at: alert.acknowledged_at },
    metadata: { device_id: alert.device_id ?? 'none', type: alert.type },
  })
  return alert
}

type AuditInput = {
  device: Device
  action: AuditAction
  reason: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  metadata?: AuditEvent['metadata']
}

export function writeDeviceAudit({ device, action, reason, before = null, after = null, metadata = {} }: AuditInput) {
  return writeAuditEvent({
    tenant_id: device.tenant_id,
    workspace_id: device.workspace_id,
    actor_id: auditActor.id,
    actor_name: auditActor.name,
    action,
    target_type: 'device',
    target_id: device.device_id,
    reason,
    before,
    after,
    metadata,
  })
}

type GenericAuditInput = {
  tenant_id: string
  workspace_id: string
  action: AuditAction
  target_type: AuditEvent['target_type']
  target_id: string
  reason: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  metadata?: AuditEvent['metadata']
  actor_id?: string
  actor_name?: string
}

export function writeAuditEvent({
  tenant_id,
  workspace_id,
  actor_id = auditActor.id,
  actor_name = auditActor.name,
  action,
  target_type,
  target_id,
  reason,
  before = null,
  after = null,
  metadata = {},
}: GenericAuditInput) {
  auditSequence += 1
  const timestamp = new Date().toISOString()
  const event: AuditEvent = {
    audit_event_id: `audit-live-${auditSequence}`,
    id: `audit-live-${auditSequence}`,
    tenant_id,
    workspace_id,
    actor_id,
    actor_name,
    action,
    target_type,
    target_id,
    reason,
    timestamp,
    created_at: timestamp,
    result: 'success',
    ip_address: 'Not recorded in mock session',
    user_agent: 'GateLogiq Admin Console',
    before,
    after,
    metadata,
    event_type: action,
    category: action.startsWith('device.') ? 'Device'
      : action.startsWith('policy.') ? 'Policy'
        : action.startsWith('report.') || action.startsWith('audit.') ? 'Audit'
          : action.startsWith('support_mode.') ? 'Security'
            : action.startsWith('tenant.') || action.startsWith('workspace.') ? 'Administration'
              : action.startsWith('integration.') ? 'Integration'
                : action.startsWith('application.') ? 'Application'
                  : action.startsWith('enrollment.') ? 'Enrollment'
                    : action.startsWith('user.') || action.startsWith('role.') || action.startsWith('auth.') ? 'Identity'
                      : 'Alert',
    actor_type: 'administrator',
    device_id: target_type === 'device' ? target_id : typeof metadata.device_id === 'string' ? metadata.device_id : null,
    occurred_at_utc: timestamp,
    recorded_at_utc: timestamp,
    application_id: typeof metadata.application_id === 'string' ? metadata.application_id : null,
    session_id: typeof metadata.session_id === 'string' ? metadata.session_id : null,
    correlation_id: `corr-live-${auditSequence}`,
    source: 'Admin Console',
    storage: 'live',
    verification_status: 'verified',
  }
  deviceAuditEvents.unshift(event)
  if (action === 'auth.sign_in' || action === 'auth.sign_out') {
    sessionStorage.setItem(
      AUTH_AUDIT_STORAGE_KEY,
      JSON.stringify(deviceAuditEvents.filter((item) => item.action === 'auth.sign_in' || item.action === 'auth.sign_out')),
    )
  }
  return event
}
