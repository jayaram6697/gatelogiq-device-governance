import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, LockKeyhole, ShieldCheck } from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { useAuth } from '../auth/authContext'
import { applications, tenants, users, workspaces } from '../data/mockData'
import {
  accessPolicyRecords,
  complianceRuleRecords,
  replaceAccessPolicy,
  replaceComplianceRules,
  replaceTrackingPolicy,
  trackingPolicyRecords,
} from '../data/policyStore'
import { deviceRecords, writeAuditEvent } from '../data/deviceStore'
import type { AccessPolicy, ComplianceRule, TrackingPolicy } from '../types'
import { PAGE_REFERENCE_TIME, useScope } from './mdmUtils'

const policyTabs = [
  { id: 'compliance', label: 'Compliance rules' },
  { id: 'access', label: 'PWA access policy' },
  { id: 'tracking', label: 'Tracking policy' },
]

const requiredAuthorizationChecks = [
  'User is authenticated and active',
  'User belongs to the requested tenant and workspace',
  'Device is registered and active',
  'Device is approved by an IT administrator',
  'Device is compliant and compliance data is current',
  'Device credential or session is valid and active',
  'PWA is enabled for this workspace and requested scope',
]

const denyCodes = [
  'USER_UNAUTHENTICATED',
  'USER_DISABLED',
  'ACCESS_POLICY_DENY',
  'TENANT_WORKSPACE_MISMATCH',
  'APPLICATION_DISABLED',
  'DEVICE_UNREGISTERED',
  'DEVICE_NOT_APPROVED',
  'DEVICE_SCOPE_NOT_APPROVED',
  'DEVICE_NONCOMPLIANT',
  'COMPLIANCE_DATA_STALE',
  'DEVICE_CREDENTIAL_INVALID',
  'SCOPE_NOT_AUTHORIZED',
]
const requestedScopes = ['devices.read', 'devices.manage', 'policies.manage', 'audit.read']

type TestCheck = { label: string; passed: boolean; reasonCode: string }

function freshPolicyForScope<T extends AccessPolicy | TrackingPolicy>(policy: T, tenantId: string, workspaceId: string): T {
  return { ...policy, tenant_id: tenantId, workspace_id: workspaceId }
}

function evaluatePolicyTest(
  deviceId: string,
  userId: string,
  applicationId: string,
  requestedScope: string,
  validGrant: boolean,
  policy: AccessPolicy,
  trackingPolicy: TrackingPolicy,
): TestCheck[] {
  const device = deviceRecords.find((item) => item.device_id === deviceId)
  const user = users.find((item) => item.id === userId)
  const application = applications.find((item) => item.id === applicationId)
  if (!device || !user || !application) return []

  const rule = policy.tenant_id === device.tenant_id && policy.workspace_id === device.workspace_id
    ? policy
    : accessPolicyRecords.find((item) => item.tenant_id === device.tenant_id && item.workspace_id === device.workspace_id) ?? policy
  const activeTenant = tenants.some((tenant) => tenant.id === device.tenant_id && tenant.status === 'active')
  const hasWorkspaceMembership = workspaces.some((workspace) =>
    workspace.id === device.workspace_id &&
    workspace.tenant_id === device.tenant_id &&
    workspace.status === 'active' &&
    (user.workspace_id === workspace.id || workspace.user_ids?.includes(user.id)),
  )
  const providerSyncAge = device.last_used_mdm.observed_at
    ? (PAGE_REFERENCE_TIME - new Date(device.last_used_mdm.observed_at).getTime()) / 86_400_000
    : Number.POSITIVE_INFINITY
  const checkResults: TestCheck[] = [
    {
      label: requiredAuthorizationChecks[0],
      passed: user.status === 'active',
      reasonCode: user.status === 'active' ? '' : 'USER_DISABLED',
    },
    {
      label: requiredAuthorizationChecks[1],
      passed: activeTenant && user.tenant_id === device.tenant_id && hasWorkspaceMembership,
      reasonCode: 'TENANT_WORKSPACE_MISMATCH',
    },
    {
      label: requiredAuthorizationChecks[2],
      passed: Boolean(device.provider_device_id) && device.lifecycle_state === 'active',
      reasonCode: 'DEVICE_UNREGISTERED',
    },
    {
      label: requiredAuthorizationChecks[3],
      passed: device.approval_state === 'approved' &&
        rule.target_device_states.includes(device.lifecycle_state) &&
        rule.target_ownership.includes(device.ownership),
      reasonCode: 'DEVICE_NOT_APPROVED',
    },
    {
      label: requiredAuthorizationChecks[4],
      passed: device.compliance_state === 'compliant' &&
        device.last_used_mdm.freshness === 'fresh' &&
        providerSyncAge <= trackingPolicy.stale_source_days,
      reasonCode: device.compliance_state === 'compliant' ? 'COMPLIANCE_DATA_STALE' : 'DEVICE_NONCOMPLIANT',
    },
    {
      label: requiredAuthorizationChecks[5],
      passed: validGrant,
      reasonCode: 'DEVICE_CREDENTIAL_INVALID',
    },
    {
      label: requiredAuthorizationChecks[6],
      passed: (application.status ?? 'active') === 'active' &&
        application.workspace_ids?.includes(device.workspace_id) === true &&
        application.platforms.includes(device.OS.platform) &&
        (application.api_scopes ?? []).includes(requestedScope) &&
        user.role.permissions.includes(requestedScope) &&
        rule.tenant_id === device.tenant_id &&
        rule.workspace_id === device.workspace_id &&
        rule.enabled &&
        rule.allowed &&
        rule.enabled_application_ids.includes(application.id) &&
        rule.authorized_scopes.includes(requestedScope),
      reasonCode: application.status === 'inactive' ? 'APPLICATION_DISABLED' : 'SCOPE_NOT_AUTHORIZED',
    },
  ]
  return checkResults
}

export function PoliciesPage() {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')?.toLowerCase()
  const activeTab = requestedTab === 'pwa'
    ? 'access'
    : policyTabs.find((tab) => tab.id === requestedTab)?.id ?? 'compliance'
  const showTabBar = false
  const pageTitle = activeTab === 'compliance' ? 'Compliance Rules' : activeTab === 'access' ? 'PWAs' : 'Tracking'
  const [rules, setRules] = useState<ComplianceRule[]>(() => complianceRuleRecords.map((rule) => ({ ...rule })))
  const [ruleReason, setRuleReason] = useState('')
  const [ruleErrors, setRuleErrors] = useState<Record<string, string>>({})
  const [accessPolicy, setAccessPolicy] = useState<AccessPolicy>(() => {
    const policy = accessPolicyRecords.find((item) => item.tenant_id === tenantId && item.workspace_id === workspaceId)
    const template = policy ?? accessPolicyRecords[0]
    return freshPolicyForScope({
      ...template,
      id: policy?.id ?? `${template.id}-${workspaceId}`,
      enabled_application_ids: [...(template.enabled_application_ids ?? applications.map((application) => application.id))],
      authorized_scopes: [...(template.authorized_scopes ?? requestedScopes)],
      target_device_states: [...(template.target_device_states ?? [])],
      target_ownership: [...(template.target_ownership ?? [])],
      deny_reason_codes: [...(template.deny_reason_codes ?? denyCodes)],
    }, tenantId, workspaceId)
  })
  const [accessReason, setAccessReason] = useState('')
  const [accessError, setAccessError] = useState('')
  const [testDeviceId, setTestDeviceId] = useState('')
  const [testUserId, setTestUserId] = useState('')
  const [testApplicationId, setTestApplicationId] = useState('')
  const [testScope, setTestScope] = useState('devices.read')
  const [validGrant, setValidGrant] = useState(true)
  const [testError, setTestError] = useState('')
  const [testLoading, setTestLoading] = useState(false)
  const [testChecks, setTestChecks] = useState<TestCheck[] | null>(null)
  const [trackingPolicy, setTrackingPolicy] = useState<TrackingPolicy>(() => {
    const existing = trackingPolicyRecords.find((item) => item.tenant_id === tenantId && item.workspace_id === workspaceId)
    const policy = existing ?? trackingPolicyRecords[0]
    return {
      ...freshPolicyForScope({ ...policy, id: existing?.id ?? `${policy.id}-${workspaceId}` }, tenantId, workspaceId),
      telemetry: { ...policy.telemetry },
      privacy: { ...policy.privacy },
      alert_thresholds: { ...policy.alert_thresholds },
    }
  })
  const [trackingReason, setTrackingReason] = useState('')
  const [trackingErrors, setTrackingErrors] = useState<Record<string, string>>({})
  const canManagePolicies = user?.role.permissions.includes('policies.manage') ?? false
  const currentDevices = deviceRecords.filter((device) => device.tenant_id === tenantId && device.workspace_id === workspaceId)
  const tenantUsers = users.filter((user) => user.tenant_id === tenantId)

  const saveRules = () => {
    if (!canManagePolicies) return
    const errors: Record<string, string> = {}
    rules.forEach((rule) => {
      if (!rule.name.trim()) errors[`${rule.id}-name`] = 'Enter a rule name.'
      if (!Number.isInteger(rule.freshness_days) || rule.freshness_days < 1) errors[`${rule.id}-freshness`] = 'Freshness must be a whole number greater than zero.'
      if (!rule.remediation_guidance.trim()) errors[`${rule.id}-remediation`] = 'Enter remediation guidance.'
    })
    if (!ruleReason.trim()) errors.reason = 'Enter a reason for updating compliance rules.'
    if (!canManagePolicies) errors.permission = 'Policy management permission is required.'
    setRuleErrors(errors)
    if (Object.keys(errors).length) return
    const before = complianceRuleRecords.map((rule) => ({ ...rule }))
    replaceComplianceRules(rules)
    writeAuditEvent({
      tenant_id: tenantId,
      workspace_id: workspaceId,
      action: 'policy.update',
      target_type: 'policy',
      target_id: `compliance-rules-${workspaceId}`,
      reason: ruleReason,
      before: { rule_count: before.length },
      after: { rule_count: rules.length, freshness_days: rules.map((rule) => rule.freshness_days).join(',') },
      metadata: { policy_area: 'compliance rules' },
    })
    setRuleReason('')
  }

  const saveAccessPolicy = () => {
    if (!canManagePolicies) return
    const errors: string[] = []
    if (!accessPolicy.name.trim()) errors.push('Enter a policy name.')
    if (!accessPolicy.description.trim()) errors.push('Enter a policy description.')
    if (accessPolicy.deny_reason_codes.length === 0) errors.push('Keep at least one deny reason code.')
    if (!accessReason.trim()) errors.push('Enter a reason for updating the PWA access policy.')
    if (!canManagePolicies) errors.push('Policy management permission is required.')
    setAccessError(errors.join(' '))
    if (errors.length) return
    const before = accessPolicyRecords.find((policy) => policy.id === accessPolicy.id)
    const next = { ...accessPolicy, tenant_id: tenantId, workspace_id: workspaceId }
    replaceAccessPolicy(accessPolicy.id, next)
    writeAuditEvent({
      tenant_id: tenantId,
      workspace_id: workspaceId,
      action: 'policy.update',
      target_type: 'policy',
      target_id: next.id,
      reason: accessReason,
      before: before ? { enabled: before.enabled, requires_approval: before.requires_approval } : null,
      after: { enabled: next.enabled, requires_approval: next.requires_approval, deny_reason_codes: next.deny_reason_codes.join(',') },
      metadata: { policy_area: 'PWA access policy' },
    })
    setAccessReason('')
    setAccessError('')
  }

  const testDevice = () => {
    if (!testDeviceId || !testUserId || !testApplicationId || !testScope) {
      setTestError('Select a device, user, application and requested scope.')
      setTestChecks(null)
      return
    }
    if (!currentDevices.some((device) => device.device_id === testDeviceId) ||
      !tenantUsers.some((user) => user.id === testUserId) ||
      !applications.some((application) => application.id === testApplicationId)) {
      setTestError('The selected device, user or application is no longer available in this scope.')
      setTestChecks(null)
      return
    }
    setTestError('')
    setTestChecks(null)
    setTestLoading(true)
    window.setTimeout(() => {
      setTestChecks(evaluatePolicyTest(testDeviceId, testUserId, testApplicationId, testScope, validGrant, accessPolicy, trackingPolicy))
      setTestLoading(false)
    }, 250)
  }

  const saveTrackingPolicy = () => {
    if (!canManagePolicies) return
    const errors: Record<string, string> = {}
    if (!trackingPolicy.name.trim()) errors.name = 'Enter a policy name.'
    const numericFields: Array<[keyof TrackingPolicy, number]> = [
      ['activity_threshold_days', trackingPolicy.activity_threshold_days],
      ['dormant_threshold_days', trackingPolicy.dormant_threshold_days],
      ['stale_source_days', trackingPolicy.stale_source_days],
      ['retain_activity_days', trackingPolicy.retain_activity_days],
    ]
    numericFields.forEach(([key, value]) => {
      if (!Number.isInteger(value) || value < 1) errors[String(key)] = 'Enter a whole number greater than zero.'
    })
    if (trackingPolicy.activity_threshold_days > trackingPolicy.dormant_threshold_days) errors.dormant_threshold_days = 'Dormant threshold must be at least the recently-active threshold.'
    if (!Number.isInteger(trackingPolicy.privacy.network_history_days) || trackingPolicy.privacy.network_history_days < 1) errors.network_history_days = 'Network retention must be a whole number greater than zero.'
    if (!Number.isInteger(trackingPolicy.privacy.identifier_history_days) || trackingPolicy.privacy.identifier_history_days < 1) errors.identifier_history_days = 'Identifier retention must be a whole number greater than zero.'
    if (!Number.isInteger(trackingPolicy.alert_thresholds.no_activity_days) || trackingPolicy.alert_thresholds.no_activity_days < 1) errors.no_activity_days = 'Enter a whole number greater than zero.'
    if (!Number.isInteger(trackingPolicy.alert_thresholds.repeated_auth_failures) || trackingPolicy.alert_thresholds.repeated_auth_failures < 1) errors.repeated_auth_failures = 'Enter a whole number greater than zero.'
    if (!Number.isInteger(trackingPolicy.alert_thresholds.unusual_devices_per_user) || trackingPolicy.alert_thresholds.unusual_devices_per_user < 1) errors.unusual_devices_per_user = 'Enter a whole number greater than zero.'
    if (!trackingReason.trim()) errors.reason = 'Enter a reason for updating tracking policy.'
    if (!canManagePolicies) errors.permission = 'Policy management permission is required.'
    setTrackingErrors(errors)
    if (Object.keys(errors).length) return
    const before = trackingPolicyRecords.find((policy) => policy.id === trackingPolicy.id)
    replaceTrackingPolicy(trackingPolicy.id, trackingPolicy)
    writeAuditEvent({
      tenant_id: tenantId,
      workspace_id: workspaceId,
      action: 'policy.update',
      target_type: 'policy',
      target_id: trackingPolicy.id,
      reason: trackingReason,
      before: before ? { enabled: before.enabled, retain_activity_days: before.retain_activity_days } : null,
      after: {
        enabled: trackingPolicy.enabled,
        retain_activity_days: trackingPolicy.retain_activity_days,
        stale_source_days: trackingPolicy.stale_source_days,
        location_history: trackingPolicy.telemetry.location_history,
      },
      metadata: { policy_area: 'tracking policy' },
    })
    setTrackingReason('')
  }

  const actionLabel = activeTab === 'compliance' ? 'Save rules' : activeTab === 'access' ? 'Save access policy' : 'Save tracking policy'
  const onAction = activeTab === 'compliance' ? saveRules : activeTab === 'access' ? saveAccessPolicy : saveTrackingPolicy

  return (
    <>
      <PageHeader
        title={pageTitle}
        subtitle={activeTab === 'access' ? 'PWA access policy' : undefined}
        actionLabel={actionLabel}
        onAction={onAction}
        actionDisabled={!canManagePolicies}
        actionTitle={!canManagePolicies ? 'You do not have permission to change policies' : undefined}
      />
      {showTabBar && <Tabs tabs={policyTabs} activeTab={activeTab} onChange={(tab) => {
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('tab', tab === 'access' ? 'pwa' : tab)
        setSearchParams(nextParams)
        setTestChecks(null)
      }} />}
      {!canManagePolicies && <p className="error-state" role="alert">You do not have permission to change policies.</p>}

      {activeTab === 'compliance' && <section className="policy-panel">
        <div className="operation-heading policy-section-heading">
          <span className="policy-heading-icon" aria-hidden="true"><ShieldCheck size={22} /></span>
          <div className="policy-heading-copy"><h2>Set rule severity and freshness</h2><p>Set rule severity, evaluation freshness and clear remediation guidance.</p></div>
          <div className="policy-heading-meta" aria-label="Compliance rule summary">
            <span>{rules.length} rules</span>
            <span>{rules.filter((rule) => rule.enabled).length} active</span>
            <span>{rules.filter((rule) => rule.required).length} required</span>
          </div>
        </div>
        <fieldset className="policy-edit-fieldset" aria-label="Compliance policy settings" disabled={!canManagePolicies}>
          {rules.length ? <div className="compliance-rule-list">
            {rules.map((rule) => <article className="compliance-rule-editor" data-severity={rule.severity} key={rule.id}>
            <div className="policy-rule-meta">
              <span className={`policy-severity-pill policy-severity-${rule.severity}`}>{rule.severity}</span>
              <span className="policy-platform-pill">{rule.platform === 'All' ? 'All platforms' : rule.platform}</span>
            </div>
            <label>Rule name<input value={rule.name} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, name: event.target.value } : item))} /></label>
            {ruleErrors[`${rule.id}-name`] && <p className="validation-message">{ruleErrors[`${rule.id}-name`]}</p>}
            <p className="muted-copy">{rule.description}</p>
            <div className="policy-field-row">
              <label>Severity<select value={rule.severity} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, severity: event.target.value as ComplianceRule['severity'] } : item))}>
                {(['critical', 'high', 'medium', 'low'] as const).map((severity) => <option key={severity} value={severity}>{severity}</option>)}
              </select></label>
              <label>Freshness limit (days)<input type="number" min="1" value={rule.freshness_days} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, freshness_days: Number(event.target.value) } : item))} /></label>
            </div>
            {ruleErrors[`${rule.id}-freshness`] && <p className="validation-message">{ruleErrors[`${rule.id}-freshness`]}</p>}
            <label>Remediation guidance<textarea value={rule.remediation_guidance} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, remediation_guidance: event.target.value } : item))} /></label>
            {ruleErrors[`${rule.id}-remediation`] && <p className="validation-message">{ruleErrors[`${rule.id}-remediation`]}</p>}
            <div className="rule-state"><label className="check-field"><input type="checkbox" checked={rule.enabled} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, enabled: event.target.checked } : item))} />Enabled</label>
              <label className="check-field"><input type="checkbox" checked={rule.required} onChange={(event) => setRules((current) => current.map((item) => item.id === rule.id ? { ...item, required: event.target.checked } : item))} />Required</label></div>
            </article>)}
          </div> : <EmptyState title="No compliance rules" description="Create a compliance rule to define device posture requirements." />}
          <label className="reason-field">Reason for changes<textarea value={ruleReason} onChange={(event) => { setRuleReason(event.target.value); setRuleErrors((current) => ({ ...current, reason: '' })) }} /></label>
          {ruleErrors.reason && <p className="validation-message">{ruleErrors.reason}</p>}
          {ruleErrors.permission && <p className="validation-message">{ruleErrors.permission}</p>}
        </fieldset>
      </section>}

      {activeTab === 'access' && <section className="policy-panel">
        <div className="operation-heading policy-section-heading">
          <span className="policy-heading-icon policy-heading-access" aria-hidden="true"><LockKeyhole size={22} /></span>
          <div className="policy-heading-copy"><h2>Access conditions</h2><p>Block unknown or unsafe phones and laptops from company PWAs and APIs. For example, block devices missing a required screen lock or running outdated software. Allow access only when all seven checks below pass.</p><p>Employees keep using their company PWA; they do not need a separate GateLogiq app. When connected, the access service checks sign-in and device status in the background. This demo is not connected to a live company PWA.</p></div>
        </div>
        <fieldset className="policy-edit-fieldset" aria-label="PWA access policy settings" disabled={!canManagePolicies}>
        <div className="policy-form-grid">
          <label>Policy name<input value={accessPolicy.name} onChange={(event) => setAccessPolicy((current) => ({ ...current, name: event.target.value }))} /></label>
          <label>Policy description<textarea value={accessPolicy.description} onChange={(event) => setAccessPolicy((current) => ({ ...current, description: event.target.value }))} /></label>
          <label className="check-field"><input type="checkbox" checked={accessPolicy.enabled} onChange={(event) => setAccessPolicy((current) => ({ ...current, enabled: event.target.checked }))} />Policy enabled</label>
          <label className="check-field"><input type="checkbox" checked={accessPolicy.allowed} onChange={(event) => setAccessPolicy((current) => ({ ...current, allowed: event.target.checked }))} />Allow access when all checks pass</label>
          <label className="check-field"><input type="checkbox" checked={accessPolicy.requires_approval} onChange={(event) => setAccessPolicy((current) => ({ ...current, requires_approval: event.target.checked }))} />Require customer approval</label>
        </div>
        <h3>Applications enabled for this scope</h3>
        <div className="deny-code-grid">{applications.map((application) => <label className="check-field" key={application.id}>
          <input type="checkbox" checked={accessPolicy.enabled_application_ids.includes(application.id)} onChange={(event) => setAccessPolicy((current) => ({
            ...current,
            enabled_application_ids: event.target.checked
              ? [...current.enabled_application_ids, application.id]
              : current.enabled_application_ids.filter((id) => id !== application.id),
          }))} />{application.name}
        </label>)}</div>
        <h3>Authorized API scopes</h3>
        <div className="deny-code-grid">{requestedScopes.map((scope) => <label className="check-field" key={scope}>
          <input type="checkbox" checked={accessPolicy.authorized_scopes.includes(scope)} onChange={(event) => setAccessPolicy((current) => ({
            ...current,
            authorized_scopes: event.target.checked
              ? [...current.authorized_scopes, scope]
              : current.authorized_scopes.filter((item) => item !== scope),
          }))} />{scope}
        </label>)}</div>
        <h3>Mandatory authorization checks</h3>
        <ul className="authorization-checks">{requiredAuthorizationChecks.map((check) => <li key={check}><span aria-hidden="true">✓</span>{check}</li>)}</ul>
        <h3>Deny reason codes</h3>
        <div className="deny-code-grid">{denyCodes.map((code) => <label className="check-field" key={code}>
          <input type="checkbox" checked={accessPolicy.deny_reason_codes.includes(code)} onChange={(event) => setAccessPolicy((current) => ({
            ...current,
            deny_reason_codes: event.target.checked
              ? [...current.deny_reason_codes, code]
              : current.deny_reason_codes.filter((item) => item !== code),
          }))} />{code}
        </label>)}</div>
        {accessError && <p className="validation-message" role="alert">{accessError}</p>}
        <label className="reason-field">Reason for changes<textarea value={accessReason} onChange={(event) => setAccessReason(event.target.value)} /></label>
        </fieldset>

        <div className="device-test-tool">
          <h3>Test a device</h3>
          <p>Simulate the complete authorization decision for the selected user, device, application and API scope.</p>
          <div className="analytics-filters">
            <label>Device<select value={testDeviceId} onChange={(event) => setTestDeviceId(event.target.value)} disabled={!canManagePolicies}>
              <option value="">Select a device</option>{currentDevices.map((device) => <option key={device.device_id} value={device.device_id}>{device.name}</option>)}
            </select></label>
            <label>User<select value={testUserId} onChange={(event) => setTestUserId(event.target.value)} disabled={!canManagePolicies}>
              <option value="">Select a user</option>{tenantUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.status}</option>)}
            </select></label>
            <label>Application<select value={testApplicationId} onChange={(event) => setTestApplicationId(event.target.value)} disabled={!canManagePolicies}>
              <option value="">Select an application</option>{applications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
            </select></label>
            <label>Requested API scope<select value={testScope} onChange={(event) => setTestScope(event.target.value)} disabled={!canManagePolicies}>
              {['devices.read', 'devices.manage', 'policies.manage', 'audit.read'].map((scope) => <option key={scope} value={scope}>{scope}</option>)}
            </select></label>
          </div>
          <label className="check-field"><input type="checkbox" checked={validGrant} onChange={(event) => setValidGrant(event.target.checked)} disabled={!canManagePolicies} />Device credential/session grant is valid, unexpired and not revoked</label>
          {testError && <p className="validation-message" role="alert">{testError}</p>}
          <button type="button" className={`secondary-button${testLoading ? ' button-loading' : ''}`} disabled={testLoading} aria-busy={testLoading} onClick={testDevice}>{testLoading && <span className="button-spinner" aria-hidden="true" />}<span>Test device</span></button>
          {testLoading && <p className="loading-state" role="status">Evaluating authorization checks…</p>}
          {testChecks && <div className="test-result" role="status">
            <h4>{testChecks.every((check) => check.passed) ? 'ALLOW' : 'DENY'}</h4>
            {!testChecks.every((check) => check.passed) && <p>Deny reason codes: {testChecks.filter((check) => !check.passed).map((check) => check.reasonCode).join(', ')}</p>}
            <ul>{testChecks.map((check) => <li key={check.label} className={check.passed ? 'check-pass' : 'check-fail'}><strong>{check.passed ? 'Pass' : 'Fail'}</strong> · {check.label}{!check.passed && ` · ${check.reasonCode}`}</li>)}</ul>
          </div>}
        </div>
        <div className="reason-field"><span>Configuration scope</span><strong>{tenantId} / {workspaceId}</strong></div>
      </section>}

      {activeTab === 'tracking' && <section className="policy-panel">
        <div className="operation-heading policy-section-heading">
          <span className="policy-heading-icon policy-heading-tracking" aria-hidden="true"><Activity size={22} /></span>
          <div className="policy-heading-copy"><h2>Configure tracking rules</h2><p>Configure telemetry, activity classification, privacy, retention and tracking alert thresholds.</p></div>
        </div>
        <fieldset className="policy-edit-fieldset" aria-label="Tracking policy settings" disabled={!canManagePolicies}>
        <label>Policy name<input value={trackingPolicy.name} onChange={(event) => setTrackingPolicy((current) => ({ ...current, name: event.target.value }))} /></label>
        {trackingErrors.name && <p className="validation-message">{trackingErrors.name}</p>}
        <div className="policy-subsection"><h3>Telemetry</h3>
          {([
            ['pwa_activity', 'Meaningful PWA activity'],
            ['app_usage', 'Application usage'],
            ['mdm_signals', 'MDM signals'],
            ['network_observations', 'Network observations'],
            ['location_history', 'Location history (off by default)'],
          ] as const).map(([key, label]) => <label className="check-field" key={key}>
            <input type="checkbox" checked={trackingPolicy.telemetry[key]} onChange={(event) => setTrackingPolicy((current) => ({ ...current, telemetry: { ...current.telemetry, [key]: event.target.checked } }))} />{label}
          </label>)}
        </div>
        <div className="policy-subsection"><h3>Inactivity thresholds</h3><div className="policy-field-row">
          <label>Recently active through (days)<input type="number" min="1" value={trackingPolicy.activity_threshold_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, activity_threshold_days: Number(event.target.value) }))} /></label>
          <label>Dormant after (days)<input type="number" min="1" value={trackingPolicy.dormant_threshold_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, dormant_threshold_days: Number(event.target.value) }))} /></label>
          <label>Stale source after (days)<input type="number" min="1" value={trackingPolicy.stale_source_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, stale_source_days: Number(event.target.value) }))} /></label>
        </div>
          <p className="data-limitation">Default classification: Active Today ≤ 1 day, Recently Active ≤ 7 days, Inactive ≤ 30 days, Dormant &gt; 30 days. Thresholds can be configured per tenant/workspace.</p>
          {trackingErrors.activity_threshold_days && <p className="validation-message">{trackingErrors.activity_threshold_days}</p>}
          {trackingErrors.dormant_threshold_days && <p className="validation-message">{trackingErrors.dormant_threshold_days}</p>}
          {trackingErrors.stale_source_days && <p className="validation-message">{trackingErrors.stale_source_days}</p>}
        </div>
        <div className="policy-subsection"><h3>Privacy and retention</h3>
          <label className="check-field"><input type="checkbox" checked={trackingPolicy.privacy.mask_identifiers} onChange={(event) => setTrackingPolicy((current) => ({ ...current, privacy: { ...current.privacy, mask_identifiers: event.target.checked } }))} />Mask serial, IMEI and MAC by default</label>
          <label className="check-field"><input type="checkbox" checked={trackingPolicy.privacy.location_requires_reason} onChange={(event) => setTrackingPolicy((current) => ({ ...current, privacy: { ...current.privacy, location_requires_reason: event.target.checked } }))} />Require a reason and audit event for location access</label>
          <div className="policy-field-row">
            <label>Activity retention (days)<input type="number" min="1" value={trackingPolicy.retain_activity_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, retain_activity_days: Number(event.target.value) }))} /></label>
            <label>Network history retention (days)<input type="number" min="1" value={trackingPolicy.privacy.network_history_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, privacy: { ...current.privacy, network_history_days: Number(event.target.value) } }))} /></label>
            <label>Identifier history retention (days)<input type="number" min="1" value={trackingPolicy.privacy.identifier_history_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, privacy: { ...current.privacy, identifier_history_days: Number(event.target.value) } }))} /></label>
          </div>
          {trackingErrors.retain_activity_days && <p className="validation-message">{trackingErrors.retain_activity_days}</p>}
          {trackingErrors.network_history_days && <p className="validation-message">{trackingErrors.network_history_days}</p>}
          {trackingErrors.identifier_history_days && <p className="validation-message">{trackingErrors.identifier_history_days}</p>}
        </div>
        <div className="policy-subsection"><h3>Alert thresholds</h3>
          <label className="check-field"><input type="checkbox" checked={trackingPolicy.alert_thresholds.never_used} onChange={(event) => setTrackingPolicy((current) => ({ ...current, alert_thresholds: { ...current.alert_thresholds, never_used: event.target.checked } }))} />Alert when an approved device is never used</label>
          <div className="policy-field-row">
            <label>No activity after (days)<input type="number" min="1" value={trackingPolicy.alert_thresholds.no_activity_days} onChange={(event) => setTrackingPolicy((current) => ({ ...current, alert_thresholds: { ...current.alert_thresholds, no_activity_days: Number(event.target.value) } }))} /></label>
            <label>Repeated authentication failures<input type="number" min="1" value={trackingPolicy.alert_thresholds.repeated_auth_failures} onChange={(event) => setTrackingPolicy((current) => ({ ...current, alert_thresholds: { ...current.alert_thresholds, repeated_auth_failures: Number(event.target.value) } }))} /></label>
            <label>Unusual devices per user<input type="number" min="1" value={trackingPolicy.alert_thresholds.unusual_devices_per_user} onChange={(event) => setTrackingPolicy((current) => ({ ...current, alert_thresholds: { ...current.alert_thresholds, unusual_devices_per_user: Number(event.target.value) } }))} /></label>
          </div>
          {trackingErrors.no_activity_days && <p className="validation-message">{trackingErrors.no_activity_days}</p>}
          {trackingErrors.repeated_auth_failures && <p className="validation-message">{trackingErrors.repeated_auth_failures}</p>}
          {trackingErrors.unusual_devices_per_user && <p className="validation-message">{trackingErrors.unusual_devices_per_user}</p>}
        </div>
        <label className="reason-field">Reason for changes<textarea value={trackingReason} onChange={(event) => { setTrackingReason(event.target.value); setTrackingErrors((current) => ({ ...current, reason: '' })) }} /></label>
        {trackingErrors.reason && <p className="validation-message">{trackingErrors.reason}</p>}
        {trackingErrors.permission && <p className="validation-message">{trackingErrors.permission}</p>}
        </fieldset>
        <div className="policy-scope-note">Active scope: {tenantId} / {workspaceId}</div>
      </section>}
    </>
  )
}
