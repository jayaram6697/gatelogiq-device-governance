export type TenantStatus = 'active' | 'suspended'

export type Tenant = {
  id: string
  name: string
  status: TenantStatus
  created_at: string
  plan?: string
  device_limit?: number
  support_access?: boolean
  primary_admin_user_id?: string
}

export type Workspace = {
  id: string
  tenantId: string
  tenant_id: string
  name: string
  status: 'active' | 'archived'
  admin_user_ids?: string[]
  user_ids?: string[]
  application_ids?: string[]
  policy_id?: string
}

export type ApplicationPlatform = 'iOS' | 'Android' | 'Windows'

export type Application = {
  id: string
  name: string
  publisher: string
  bundle_id: string
  version: string
  platforms: ApplicationPlatform[]
  origins?: string[]
  client_id?: string
  api_scopes?: string[]
  workspace_ids?: string[]
  status?: 'active' | 'inactive'
}

export type Role = {
  id: string
  name: string
  permissions: string[]
  responsibilities?: string
  scope_description?: string
  tenant_id?: string
}

export type AdminAccessLevel = 'view' | 'edit' | 'full'

export type User = {
  id: string
  name: string
  email: string
  username?: string
  mobile?: string
  company_type?: string
  admin_access_level?: AdminAccessLevel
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
export type EnrollmentMode = 'fully_managed' | 'work_profile' | 'supervised' | 'unknown'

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
  enrollment_mode: EnrollmentMode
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
  freshness_days: number
  remediation_guidance: string
}

export type AccessPolicy = {
  id: string
  name: string
  description: string
  tenant_id: string
  workspace_id: string
  enabled: boolean
  enabled_application_ids: string[]
  authorized_scopes: string[]
  target_device_states: LifecycleState[]
  target_ownership: Ownership[]
  allowed: boolean
  requires_approval: boolean
  deny_reason_codes: string[]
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
  telemetry: {
    pwa_activity: boolean
    app_usage: boolean
    mdm_signals: boolean
    network_observations: boolean
    location_history: boolean
  }
  privacy: {
    mask_identifiers: boolean
    location_requires_reason: boolean
    network_history_days: number
    identifier_history_days: number
  }
  alert_thresholds: {
    no_activity_days: number
    never_used: boolean
    repeated_auth_failures: number
    unusual_devices_per_user: number
  }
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
    supported_commands?: RemoteCommand['command'][]
    supported_commands_by_enrollment_mode?: Partial<Record<EnrollmentMode, RemoteCommand['command'][]>>
  }
  last_sync_at: string | null
  consent_status?: 'granted' | 'pending' | 'revoked'
  sync_schedule_minutes?: number
  health_status?: 'healthy' | 'stale' | 'error'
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
  confirmation?: 'Confirmed' | 'Not required'
  requires_dual_approval?: boolean
  dual_approval_state?: 'not_required' | 'pending' | 'approved'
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
  acknowledged_at?: string | null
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
  | 'device.register'
  | 'device.reveal_identifier'
  | 'device.approve'
  | 'device.reject'
  | 'device.request_remediation'
  | 'device.suspend'
  | 'device.revoke'
  | 'device.bulk_suspend'
  | 'device.bulk_revoke'
  | 'alert.acknowledge'
  | 'location.view'
  | 'device.retire'
  | 'device.quarantine'
  | 'device.command'
  | 'policy.create'
  | 'policy.update'
  | 'policy.delete'
  | 'report.create'
  | 'report.export'
  | 'audit.search'
  | 'application.create'
  | 'integration.update'
  | 'enrollment.create'
  | 'support_mode.enable'
  | 'support_mode.disable'
  | 'user.update'
  | 'role.update'
  | 'auth.sign_in'
  | 'auth.sign_out'

export type AuditEvent = {
  audit_event_id: string
  id: string
  tenant_id: string
  workspace_id: string
  actor_id: string
  actor_name: string
  action: AuditAction
  target_type: 'tenant' | 'workspace' | 'device' | 'policy' | 'report' | 'user' | 'role' | 'command' | 'alert' | 'application' | 'integration' | 'enrollment'
  target_id: string
  reason: string
  timestamp: string
  created_at: string
  result: 'success' | 'failure' | 'denied' | 'pending'
  ip_address: string
  user_agent: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  metadata: Record<string, string | number | boolean | null>
  event_type?: string
  category?: string
  actor_type?: 'end_user' | 'administrator' | 'service' | 'provider' | 'system'
  device_id?: string | null
  occurred_at_utc?: string
  recorded_at_utc?: string
  identifier_reference?: string | null
  application_id?: string | null
  session_id?: string | null
  correlation_id?: string
  source?: string
  storage?: 'live' | 'archived'
  verification_status?: 'verified' | 'pending' | 'failed'
}

export type EnrollmentRequest = {
  id: string
  tenant_id: string
  workspace_id: string
  user_id: string | null
  user_name: string
  email: string
  platform: ApplicationPlatform
  provider: string | null
  status: 'pending' | 'in_progress' | 'complete' | 'failed'
  requested_at: string
}

export type EnrollmentPortalSettings = {
  enabled: boolean
  instructions: string
  allowed_platforms: ApplicationPlatform[]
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
