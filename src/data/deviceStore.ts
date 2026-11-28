import { adminUser, auditEvents, devices } from './mockData'
import type { AuditAction, AuditEvent, Device } from '../types'

export const deviceRecords: Device[] = devices.map((device) => ({ ...device }))
export const deviceAuditEvents: AuditEvent[] = [...auditEvents]

let auditSequence = deviceAuditEvents.length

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

type AuditInput = {
  device: Device
  action: AuditAction
  reason: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  metadata?: AuditEvent['metadata']
}

export function writeDeviceAudit({ device, action, reason, before = null, after = null, metadata = {} }: AuditInput) {
  auditSequence += 1
  const timestamp = new Date().toISOString()
  const event: AuditEvent = {
    audit_event_id: `audit-live-${auditSequence}`,
    id: `audit-live-${auditSequence}`,
    tenant_id: device.tenant_id,
    workspace_id: device.workspace_id,
    actor_id: adminUser.id,
    actor_name: adminUser.name,
    action,
    target_type: 'device',
    target_id: device.device_id,
    reason,
    timestamp,
    created_at: timestamp,
    result: 'success',
    ip_address: 'Not recorded in mock session',
    user_agent: 'GateLogiq Admin Console',
    before,
    after,
    metadata,
  }
  deviceAuditEvents.unshift(event)
  return event
}
