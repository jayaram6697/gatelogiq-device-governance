import { adminUser, alerts, auditEvents, devices, remoteCommands } from './mockData'
import type { AuditAction, AuditEvent, Device, RemoteCommand, User } from '../types'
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

let auditSequence = deviceAuditEvents.length
let auditActor: User = adminUser

export function setAuditActor(user: User) {
  auditActor = user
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
