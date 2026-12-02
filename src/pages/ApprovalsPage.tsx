import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../api/client'
import { EmptyState } from '../components/EmptyState'
import { applications, mdmProviders, users, workspaces } from '../data/mockData'
import { deviceRecords, updateDeviceRecord, writeDeviceAudit } from '../data/deviceStore'
import { useAuth } from '../auth/authContext'
import type { AuditAction } from '../types'
import { DeviceBadges, PlatformIcon, StateBadge } from './mdmShared'
import { formatAdminTime, PAGE_REFERENCE_TIME, scopedDevices, useScope } from './mdmUtils'

type Decision = 'Approve' | 'Reject' | 'Request remediation' | 'Suspend'

const mask = (value: string) => {
  if (!value) return 'Not reported'
  if (value.length <= 8) return '••••'
  return `${value.slice(0, 3)}••••${value.slice(-3)}`
}

export function ApprovalsPage() {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const canManageDevices = user?.role.permissions.includes('devices.manage') ?? false
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [decision, setDecision] = useState<Decision | ''>('')
  const [reason, setReason] = useState('')
  const [expiry, setExpiry] = useState('')
  const [scope, setScope] = useState('workspace')
  const [applicationId, setApplicationId] = useState('')
  const [handledIds, setHandledIds] = useState<string[]>([])
  const [decisionNotice, setDecisionNotice] = useState('')
  const [decisionError, setDecisionError] = useState('')
  const [, setRevision] = useState(0)
  const queue = scopedDevices(deviceRecords, tenantId, workspaceId)
    .filter((device) => device.approval_state === 'pending' && !handledIds.includes(device.device_id))
  const selectedDevice = queue.find((device) => device.device_id === selectedId) ?? queue[0]
  const provider = mdmProviders.find((item) => item.name === selectedDevice?.provider)
  const requestedBy = selectedDevice?.assigned_user_id
    ? users.find((user) => user.id === selectedDevice.assigned_user_id)?.name ?? 'Unknown user'
    : 'Unassigned'
  const deviceWorkspace = workspaces.find((item) => item.id === selectedDevice?.workspace_id)
  const duplicateValues = selectedDevice ? selectedDevice.identifiers.filter((identifier) =>
    deviceRecords.some((other) => other.device_id !== selectedDevice.device_id && other.tenant_id === tenantId &&
      other.identifiers.some((candidate) => candidate.value && candidate.value === identifier.value)),
  ) : []
  const staleSignals = selectedDevice ? Object.entries(selectedDevice.last_used_signals)
    .filter(([, signal]) => signal.freshness === 'stale') : []
  const possibleCorrelationWarnings = selectedDevice?.identifiers.filter((identifier) => identifier.confidence === 'low') ?? []
  const securityFindingCount = [
    selectedDevice?.compliance_state === 'noncompliant',
    selectedDevice?.compliance_state === 'warning',
    staleSignals.length > 0,
    duplicateValues.length > 0,
    possibleCorrelationWarnings.length > 0,
  ].filter(Boolean).length
  const createdTime = selectedDevice ? new Date(selectedDevice.created_at).getTime() : 0
  const ageDays = selectedDevice ? Math.max(0, Math.floor((PAGE_REFERENCE_TIME - createdTime) / 86_400_000)) : 0

  const startDecision = (selected: Decision) => {
    setDecision(selected)
    setReason('')
    setExpiry('')
    setScope('workspace')
    setApplicationId('')
    setDecisionError('')
    setDecisionNotice('')
  }
  const submit = async () => {
    if (!canManageDevices) {
      setDecisionError('Your role does not have permission to make device decisions.')
      return
    }
    if (!selectedDevice || !decision || !reason.trim() || (scope === 'application' && !applicationId)) return
    if (decision === 'Approve' || decision === 'Reject') {
      try {
        await apiRequest(`/api/v1/admin/approvals/${selectedDevice.device_id}/decision`, {
          method: 'POST',
          body: JSON.stringify({
            decision: decision === 'Approve' ? 'approved' : 'rejected',
            reason: reason.trim(),
            scope: scope === 'application' ? 'application' : 'workspace',
            applicationId: scope === 'application' ? applicationId : null,
          }),
        })
      } catch (error) {
        setDecisionError(error instanceof Error ? error.message : 'The approval decision could not be saved.')
        return
      }
    } else {
      setDecisionError('Request remediation and suspend actions require the device lifecycle API and are not available in this build.')
      return
    }
    const before = { approval_state: selectedDevice.approval_state, lifecycle_state: selectedDevice.lifecycle_state }
    let changes: Parameters<typeof updateDeviceRecord>[2]
    let action: AuditAction
    if (decision === 'Approve') {
      changes = {
        approval_state: 'approved',
        ...(selectedDevice.lifecycle_state === 'pending' ? { lifecycle_state: 'active' } : {}),
      }
      action = 'device.approve'
    } else if (decision === 'Reject') {
      changes = { approval_state: 'rejected' }
      action = 'device.reject'
    } else if (decision === 'Request remediation') {
      changes = { lifecycle_state: 'quarantined' }
      action = 'device.request_remediation'
    } else {
      changes = { lifecycle_state: 'suspended' }
      action = 'device.suspend'
    }
    const updatedDevice = updateDeviceRecord(selectedDevice.device_id, tenantId, changes)
    if (!updatedDevice) {
      setDecisionError('The device could not be updated. Close this dialog and try again.')
      return
    }
    const selectedScope = scope === 'application' && applicationId ? 'application' : scope
    writeDeviceAudit({
      device: updatedDevice,
      action,
      reason,
      before,
      after: { approval_state: updatedDevice.approval_state, lifecycle_state: updatedDevice.lifecycle_state },
      metadata: {
        decision,
        expiry: expiry || null,
        scope: selectedScope,
        application_id: selectedScope === 'application' ? applicationId : null,
        policy_version: 'Not available in mock data',
      },
    })
    setDecisionNotice(`${decision} recorded for ${selectedDevice.name}. The request was removed from the waiting queue.`)
    setHandledIds((current) => [...current, selectedDevice.device_id])
    setSelectedId(null)
    setDecision('')
    setReason('')
    setRevision((value) => value + 1)
  }

  return (
    <div className="approval-page">
      <header className="approval-page-header">
        <div className="approval-title-copy">
          <div className="approval-title-row">
            <h1>Approvals</h1>
            <span className="approval-page-tag">FLEET TRIAGE</span>
          </div>
          <p>Review device requests before granting zero-trust credential access.</p>
        </div>
        {queue.length > 0 && <span className="approval-queue-count"><span aria-hidden="true" />{queue.length} waiting review</span>}
      </header>
      {decisionNotice && <p className="approval-decision-notice" role="status">{decisionNotice}</p>}
      {queue.length ? <div className="approval-layout">
        <aside className="approval-list" aria-label="Pending device approvals">
          <div className="approval-list-heading">
            <div className="approval-list-title"><strong>Waiting for review</strong><span>{queue.length}</span></div>
            <p>Select a request to inspect cryptographic telemetry &amp; evidence</p>
          </div>
          <div className="approval-queue-items">
            {queue.map((device) => {
              const age = Math.max(0, Math.floor((PAGE_REFERENCE_TIME - new Date(device.created_at).getTime()) / 86_400_000))
              const ageLabel = age === 1 ? '1 day' : `${age} days`
              const queuePerson = users.find((item) => item.id === device.assigned_user_id)?.name ?? 'Unassigned'
              const isSelected = selectedDevice?.device_id === device.device_id
              return <button type="button" key={device.device_id} className={isSelected ? 'approval-item active' : 'approval-item'} onClick={() => { setSelectedId(device.device_id); setDecisionNotice('') }}>
                {isSelected && <span className="approval-inspecting-tag">INSPECTING</span>}
                <span className="approval-item-main">
                  <PlatformIcon platform={device.OS.platform} />
                  <span>
                    <strong>{device.name}<svg className="approval-lock-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg></strong>
                    <small>{queuePerson} · waiting {ageLabel}</small>
                    <small className="approval-item-provider">{device.provider} · {device.OS.version}</small>
                  </span>
                </span>
                <StateBadge value="pending" />
              </button>
            })}
          </div>
        </aside>
        {selectedDevice && <section className="approval-detail">
          <div className="approval-selected-device-card">
            <div className="approval-heading">
              <div className="approval-device-heading">
                <PlatformIcon platform={selectedDevice.OS.platform} />
                <div>
                  <div className="approval-device-title-row">
                    <h2>{selectedDevice.name}</h2>
                    <span className="approval-zero-trust-chip"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>Zero-Trust Enforced</span>
                  </div>
                  <p>{selectedDevice.device_id} · waiting {ageDays === 1 ? '1 day' : `${ageDays} days`}</p>
                </div>
              </div>
              <Link className="secondary-button approval-open-device" to={`/devices/${selectedDevice.device_id}`}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 2h5v5M14 2 7 9" /><path d="M12 9v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4" /></svg>Open device</Link>
            </div>
            <div className="approval-badges"><DeviceBadges device={selectedDevice} /><StateBadge value={selectedDevice.lifecycle_state} /></div>
          </div>

          <section className="approval-evidence-section approval-request-section">
            <div className="approval-evidence-heading">
              <div><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="10" height="12" rx="2" /><path d="M6 5h4M6 8h4M6 11h2" /></svg><h3>Request details</h3></div>
              <span className="approval-provenance-tag">PROVENANCE</span>
            </div>
            <div className="info-grid approval-evidence approval-summary-evidence">
              <div><span>Request age</span><strong>{ageDays === 1 ? '1 day' : `${ageDays} days`}</strong><small>Created {formatAdminTime(selectedDevice.created_at)}</small></div>
              <div><span>Requesting user</span><strong>{requestedBy}</strong></div>
              <div><span>Workspace</span><strong>{deviceWorkspace?.name ?? 'Unknown'}</strong></div>
              <div><span>Platform</span><strong>{selectedDevice.OS.platform}</strong></div>
              <div><span>MDM enrollment state</span><strong>{selectedDevice.lifecycle_state}</strong></div>
              <div><span>Provider integration</span><strong>{provider ? provider.status : 'Unavailable'}</strong></div>
            </div>
          </section>

          <section className="approval-evidence-section approval-device-section">
            <div className="approval-evidence-heading">
              <div><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 13 3.5v4c0 3-2.1 5.4-5 7-2.9-1.6-5-4-5-7v-4l5-2Z" /><path d="m6 8 1.3 1.3L10.5 6" /></svg><h3>Device evidence</h3></div>
              {provider?.last_sync_at && <span className="approval-sync-tag"><span aria-hidden="true" />Last MDM sync: <time dateTime={provider.last_sync_at} title={formatAdminTime(provider.last_sync_at)}>{formatAdminTime(provider.last_sync_at)}</time></span>}
            </div>
            <div className="info-grid approval-evidence approval-device-evidence">
              <div><span>Device UUID</span><strong>{selectedDevice.device_id}</strong></div>
              <div><span>Provider device ID</span><strong>{selectedDevice.provider_device_id}</strong></div>
              <div><span>Device name</span><strong>{selectedDevice.name}</strong></div>
              <div><span>Operating system</span><strong>{selectedDevice.OS.name} {selectedDevice.OS.version} · build {selectedDevice.OS.build}</strong></div>
              <div><span>Ownership</span><strong>{selectedDevice.ownership}</strong></div>
              <div><span>Assigned user</span><strong>{requestedBy}</strong></div>
              <div><span>Enrollment source</span><strong>{selectedDevice.provider}</strong></div>
            </div>
          </section>
          <div className="identifier-list approval-identifiers" aria-label="Masked device identifiers">
            {selectedDevice.identifiers.map((identifier) => <article key={identifier.id}>
              <div className="approval-identifier-heading">
                <strong>{identifier.type.toUpperCase()}</strong>
                <span>{mask(identifier.value)}</span>
                <span className="approval-identifier-state">{identifier.current ? 'Current' : 'Historical'}</span>
              </div>
              <small>{identifier.source}</small>
              <small>First seen {formatAdminTime(identifier.first_seen)} · Last seen {formatAdminTime(identifier.last_seen)}</small>
            </article>)}
          </div>

          <section className="approval-evidence-section approval-security-section">
            <div className="approval-security-heading">
              <div className="approval-security-title"><span className="approval-security-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M8 1.5 13 3.5v4c0 3-2.1 5.4-5 7-2.9-1.6-5-4-5-7v-4l5-2Z" /><path d="m5.5 10.5 5-5" /></svg></span><h3>Security posture</h3></div>
              {securityFindingCount > 0 && <span className="approval-finding-count">{securityFindingCount} Non-Compliances</span>}
            </div>
            <div className="security-warnings">
              {selectedDevice.compliance_state === 'noncompliant' && <p className="warning-message"><span className="approval-warning-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m8 1.5 6.5 12H1.5l6.5-12Z" /><path d="M8 5.5v4M8 11.5h.01" /></svg></span><span>Policy failure: device is non-compliant.</span></p>}
              {selectedDevice.compliance_state === 'warning' && <p className="warning-message"><span className="approval-warning-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m8 1.5 6.5 12H1.5l6.5-12Z" /><path d="M8 5.5v4M8 11.5h.01" /></svg></span><span>Risk indicator: compliance is in warning state.</span></p>}
              {staleSignals.length > 0 && <p className="warning-message"><span className="approval-warning-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M8 2v6l4 2" /><circle cx="8" cy="8" r="6.5" /></svg></span><span>Stale data: {staleSignals.map(([name]) => name.replaceAll('_', ' ')).join(', ')}.</span></p>}
              {duplicateValues.length > 0 && <p className="warning-message"><span className="approval-warning-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="8" height="8" rx="1.5" /><path d="M5.5 13.5h7a1 1 0 0 0 1-1v-7" /></svg></span><span>Duplicate identifiers: {duplicateValues.map((identifier) => identifier.type).join(', ')} match another device.</span></p>}
              {possibleCorrelationWarnings.length > 0 && <p className="warning-message"><span className="approval-warning-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><circle cx="6.5" cy="6.5" r="4" /><path d="m9.5 9.5 4 4M6.5 4.5v2M6.5 8.5h.01" /></svg></span><span>Correlation warning: low-confidence identifier match.</span></p>}
              {!staleSignals.length && !duplicateValues.length && !possibleCorrelationWarnings.length && selectedDevice.compliance_state === 'compliant' && <p className="muted-copy">No duplicate, stale-data, or policy-failure warnings identified in available evidence.</p>}
            </div>
          </section>
        </section>}
      </div> : <div className="content-card approval-empty-card"><EmptyState title="No approvals waiting" description="New device requests in the active tenant and workspace will appear here." /></div>}

      {selectedDevice && canManageDevices && <div className="approval-action-bar">
        <div className="approval-reviewing-as"><span className="approval-action-shield" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M8 1.5 13 3.5v4c0 3-2.1 5.4-5 7-2.9-1.6-5-4-5-7v-4l5-2Z" /><path d="m5.5 8 1.7 1.7L10.5 6" /></svg></span><span>Reviewing as <strong>{user?.email}</strong></span></div>
        <div className="decision-actions approval-decision-actions">
          {canManageDevices && (['Approve', 'Reject', 'Request remediation', 'Suspend'] as const).map((label) => (
            <button type="button" className={`approval-action-button ${label === 'Approve' ? 'primary-button' : 'secondary-button'}${label === 'Suspend' ? ' approval-suspend-button' : ''}`} key={label} disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => startDecision(label)}>
              {label === 'Approve' && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8 3 3 6-6" /></svg>}
              {label === 'Request remediation' && <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" /><path d="M8 4.5v4l2.5 1.5" /></svg>}
              {label === 'Suspend' && <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" /><path d="m3.5 3.5 9 9" /></svg>}
              {label}
            </button>
          ))}
        </div>
      </div>}

      {decision && selectedDevice && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setDecision('')}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="decision-title">
          <h2 id="decision-title">{decision}</h2>
          <p>Decision for {selectedDevice.name}. The state change and reason will be added to the audit log.</p>
          <label><span>Reason</span><textarea value={reason} onChange={(event) => { setReason(event.target.value); setDecisionError('') }} required /></label>
          <label><span>Optional expiry</span><input type="datetime-local" value={expiry} onChange={(event) => setExpiry(event.target.value)} /></label>
          <label><span>Scope</span><select value={scope} onChange={(event) => { setScope(event.target.value); setDecisionError('') }}>
            <option value="workspace">Workspace: {deviceWorkspace?.name ?? 'Current workspace'}</option>
            <option value="device">Selected device</option>
            <option value="application">Application</option>
          </select></label>
          {scope === 'application' && <label><span>Application</span><select value={applicationId} onChange={(event) => { setApplicationId(event.target.value); setDecisionError('') }}>
            <option value="">Select an application</option>{applications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
          </select></label>}
          {!canManageDevices && <p className="validation-message" role="alert">Your role does not have permission to make device decisions.</p>}
          {decisionError && <p className="validation-message" role="alert">{decisionError}</p>}
          {canManageDevices && !reason.trim() && <p className="approval-form-hint">Enter a reason to enable this decision.</p>}
          {canManageDevices && scope === 'application' && !applicationId && <p className="approval-form-hint">Select an application to continue.</p>}
          <div className="modal-actions">
            <button type="button" onClick={() => setDecision('')}>Cancel</button>
            <button className="primary-button" type="button" disabled={!canManageDevices || !reason.trim() || (scope === 'application' && !applicationId)} title={!canManageDevices ? 'Your role cannot do this' : !reason.trim() ? 'Enter a reason to continue' : scope === 'application' && !applicationId ? 'Select an application to continue' : undefined} onClick={submit}>Confirm decision</button>
          </div>
        </div>
      </div>}
    </div>
  )
}
