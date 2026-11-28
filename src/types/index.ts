export type TenantStatus = 'active' | 'suspended'

export type Tenant = {
  id: string
  name: string
  status: TenantStatus
  created_at: string
}

export type Workspace = {
  id: string
  tenantId: string
  tenant_id: string
  name: string
  status: 'active' | 'archived'
}

export type ApplicationPlatform = 'iOS' | 'Android' | 'Windows'

export type Application = {
  id: string
  name: string
  publisher: string
  bundle_id: string
  version: string
  platforms: ApplicationPlatform[]
}

export type Role = {
  id: string
  name: string
  permissions: string[]
}

export type User = {
  id: string
  name: string
  email: string
  role_id: string
  role: Role
  tenant_id: string
  workspace_id: string
  status: 'active' | 'disabled'
}

export type Os = {
  platform: 'iOS' | 'Android' | 'Windows'
  name: string
  version: string
  build: string
}

export type Ownership = 'company' | 'personal' | 'shared' | 'unknown'
export type LifecycleState = 'active' | 'pending' | 'suspended' | 'retired' | 'quarantined' | 'lost' | 'stolen'
export type ApprovalState = 'approved' | 'pending' | 'rejected' | 'revoked'
export type ComplianceState = 'compliant' | 'warning' | 'noncompliant' | 'unknown'
export type ActivityClass = 'Active Today' | 'Recently Active' | 'Inactive' | 'Dormant' | 'Never Used' | 'Unknown'

export type IdentifierType = 'serial' | 'imei' | 'mac' | 'udid' | 'imei2' | 'hardware_id'
export type IdentifierConfidence = 'high' | 'medium' | 'low'

export type Identifier = {
  id: string
  type: IdentifierType
  value: string
  source: string
  first_seen: string
  last_seen: string
  current: boolean
  confidence: IdentifierConfidence
}

export type LastUsedSignal = {
  source: string
  observed_at: string | null
  freshness: 'fresh' | 'stale' | 'unknown'
  last_used_at: string | null
}

export type Device = {
  device_id: string
  id: string
  name: string
  provider: string
  provider_device_id: string
  tenant_id: string
  workspace_id: string
  serial: string
  imei: string
  MACs: string[]
  mac_addresses: Identifier[]
  OS: Os
  os: Os
  ownership: Ownership
  assigned_user: string | null
  assigned_user_id: string | null
  lifecycle_state: LifecycleState
  approval_state: ApprovalState
  compliance_state: ComplianceState
  activity_class: ActivityClass
  identifiers: Identifier[]
  last_used_mdm: LastUsedSignal
  last_used_azure_ad: LastUsedSignal
  last_used_app_usage: LastUsedSignal
  last_used_network: LastUsedSignal
  last_used_vpn: LastUsedSignal
  last_used_wifi: LastUsedSignal
  last_used_email: LastUsedSignal
  last_used_manual: LastUsedSignal
  last_used_signals: Record<string, LastUsedSignal>
  tags: string[]
  updated_at: string
  created_at: string
}

export type ActivityEventType =
  | 'app_launch'
  | 'app_usage'
  | 'login'
  | 'logout'
  | 'network_connection'
  | 'wifi_connection'
  | 'vpn_connection'
  | 'mdm_checkin'
  | 'policy_sync'
  | 'location_update'
  | 'power_on'
  | 'power_off'

export type ActivityEvent = {
  id: string
  device_id: string
  tenant_id: string
  workspace_id: string
  type: ActivityEventType
  source: string
  occurred_at: string
  first_seen: string
  last_seen: string
  application_id: string | null
  application_name: string | null
  network_id: string | null
  details: Record<string, string | number | boolean | null>
}

export type AppUsage = {
  id: string
  device_id: string
  application_id: string
  application_name: string
  source: string
  first_used_at: string | null
  last_used_at: string | null
  foreground_seconds: number
  launch_count: number
  observed_at: string
  freshness: 'fresh' | 'stale' | 'unknown'
}

export type NetworkObservation = {
  id: string
  device_id: string
  type: 'wifi' | 'vpn' | 'ethernet' | 'cellular'
  source: string
  network_name: string | null
  ip_address: string | null
  mac_address: string | null
  first_seen: string
  last_seen: string
  connected: boolean
  freshness: 'fresh' | 'stale' | 'unknown'
}

export type RuleSeverity = 'critical' | 'high' | 'medium' | 'low'

export type ComplianceRule = {
  id: string
  name: string
  description: string
  platform: ApplicationPlatform | 'All'
  severity: RuleSeverity
  enabled: boolean
  required: boolean
}

export type AccessPolicy = {
  id: string
  name: string
  description: string
  tenant_id: string
  workspace_id: string
  enabled: boolean
  target_device_states: LifecycleState[]
  target_ownership: Ownership[]
  allowed: boolean
  requires_approval: boolean
}

export type TrackingPolicy = {
  id: string
  name: string
  description: string
  tenant_id: string
  workspace_id: string
  enabled: boolean
  activity_threshold_days: number
  dormant_threshold_days: number
  stale_source_days: number
  retain_activity_days: number
}

export type MdmProvider = {
  id: string
  name: string
  type: 'Intune' | 'Jamf' | 'Workspace ONE' | 'Microsoft Entra' | 'Other'
  status: 'connected' | 'error' | 'disconnected'
  capabilities: {
    inventory: boolean
    compliance: boolean
    remote_commands: boolean
    app_usage: boolean
    network_observation: boolean
    identifier_resolution: boolean
  }
  last_sync_at: string | null
}

export type RemoteCommandStatus = 'Pending' | 'Acknowledged' | 'Completed' | 'Failed'

export type RemoteCommand = {
  id: string
  device_id: string
  tenant_id: string
  workspace_id: string
  command: 'lock' | 'restart' | 'wipe' | 'sync' | 'retire' | 'locate'
  status: RemoteCommandStatus
  requested_by: string
  reason: string
  requested_at: string
  acknowledged_at: string | null
  completed_at: string | null
  failed_at: string | null
  failure_reason: string | null
}

export type AlertType =
  | 'device_not_seen'
  | 'compliance_failed'
  | 'approval_needed'
  | 'duplicate_identifier'
  | 'stale_provider'
  | 'provider_error'
  | 'lost_device'
  | 'stolen_device'
  | 'unauthorized_access'
  | 'command_failed'
  | 'retired_device_active'
  | 'policy_violation'

export type Alert = {
  id: string
  tenant_id: string
  workspace_id: string
  device_id: string | null
  type: AlertType
  severity: 'high' | 'medium' | 'low'
  status: 'open' | 'acknowledged' | 'resolved'
  title: string
  message: string
  unread: boolean
  created_at: string
  resolved_at: string | null
}

export type Notification = {
  id: string
  user_id: string
  tenant_id: string
  workspace_id: string
  title: string
  message: string
  type: AlertType
  read: boolean
  created_at: string
  link: string | null
}

export type AuditAction =
  | 'tenant.create'
  | 'tenant.update'
  | 'workspace.switch'
  | 'workspace.create'
  | 'device.view'
  | 'device.reveal_identifier'
  | 'device.approve'
  | 'device.reject'
  | 'device.request_remediation'
  | 'device.suspend'
  | 'device.revoke'
  | 'device.bulk_suspend'
  | 'device.bulk_revoke'
  | 'device.retire'
  | 'device.quarantine'
  | 'device.command'
  | 'policy.create'
  | 'policy.update'
  | 'policy.delete'
  | 'report.create'
  | 'report.export'
  | 'user.update'
  | 'role.update'

export type AuditEvent = {
  audit_event_id: string
  id: string
  tenant_id: string
  workspace_id: string
  actor_id: string
  actor_name: string
  action: AuditAction
  target_type: 'tenant' | 'workspace' | 'device' | 'policy' | 'report' | 'user' | 'role' | 'command'
  target_id: string
  reason: string
  timestamp: string
  created_at: string
  result: 'success' | 'failure'
  ip_address: string
  user_agent: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  metadata: Record<string, string | number | boolean | null>
}

export type Report = {
  id: string
  name: string
  description: string
  tenant_id: string
  workspace_id: string
  created_by: string
  created_at: string
  format: 'csv' | 'pdf' | 'xlsx'
  status: 'ready' | 'generating' | 'failed'
}
