import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { alerts, workspaces } from '../data/mockData'
import { acknowledgeMockAlert } from '../data/deviceStore'
import type { Alert, AlertType } from '../types'
import { formatAdminTime, useScope } from './mdmUtils'

const alertCategories: Array<{ id: string; label: string; types: AlertType[] }> = [
  { id: 'approval', label: 'Approval requests', types: ['approval_needed'] },
  { id: 'compliance', label: 'Compliance', types: ['compliance_failed', 'policy_violation'] },
  { id: 'sync', label: 'Sync', types: ['stale_provider', 'provider_error', 'device_not_seen'] },
  { id: 'commands', label: 'Command results', types: ['command_failed', 'retired_device_active'] },
  { id: 'security', label: 'Security', types: ['duplicate_identifier', 'lost_device', 'stolen_device', 'unauthorized_access'] },
]

function alertCategory(type: AlertType) {
  return alertCategories.find((category) => category.types.includes(type))?.label ?? 'Security'
}

export function AlertsPage({ embedded = false }: { embedded?: boolean }) {
  const { tenantId, workspaceId } = useScope()
  const [workspaceFilter, setWorkspaceFilter] = useState(workspaceId)
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'acknowledged' | 'resolved'>('open')
  const [loaded, setLoaded] = useState(false)
  const [revision, setRevision] = useState(0)
  const [selectedAlert, setSelectedAlert] = useState<Alert | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const tenantWorkspaces = workspaces.filter((workspace) => workspace.tenant_id === tenantId)
  const filteredAlerts = alerts.filter((alert) =>
    alert.tenant_id === tenantId &&
    (workspaceFilter === 'all' || alert.workspace_id === workspaceFilter) &&
    (statusFilter === 'all' || alert.status === statusFilter),
  ).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  const detailAlert = filteredAlerts[0] ?? null
  const openAlertsCount = filteredAlerts.filter((alert) => alert.status === 'open').length
  const highAlertsCount = filteredAlerts.filter((alert) => alert.severity === 'high').length
  const mediumAlertsCount = filteredAlerts.filter((alert) => alert.severity === 'medium').length

  useEffect(() => {
    const timer = window.setTimeout(() => setLoaded(true), 120)
    return () => window.clearTimeout(timer)
  }, [])

  const acknowledge = () => {
    if (!selectedAlert) return
    if (!reason.trim()) {
      setError('Enter a reason to acknowledge this alert.')
      return
    }
    if (!acknowledgeMockAlert(selectedAlert.id, reason)) {
      setError('This alert is no longer open. Refresh the list and try again.')
      return
    }
    setSelectedAlert(null)
    setReason('')
    setError('')
    setRevision((value) => value + 1)
  }

  const requestAcknowledgement = (alert: Alert) => {
    setSelectedAlert(alert)
    setReason('')
    setError('')
  }

  return (
    <>
      {!embedded && <PageHeader title="Alerts" />}
      <section className="alert-view alert-triage-page">
        <section className="alert-triage-hero">
          <div className="alert-triage-hero-copy">
            <span>Monitoring · Triage Queue</span>
            <h1>Alerts</h1>
            <p>Review open security, sync, and approval alerts across your workspaces and acknowledge resolved items.</p>
          </div>
          <div className="alert-triage-metrics" aria-label="Alert summary">
            <div><span>Open</span><strong>{openAlertsCount}</strong></div>
            <div><span>High</span><strong>{highAlertsCount}</strong></div>
            <div><span>Medium</span><strong>{mediumAlertsCount}</strong></div>
          </div>
        </section>
        <div className="audit-filters alert-filters alert-triage-filters">
          <label className="alert-triage-filter-field"><span>Workspace</span><select value={workspaceFilter} onChange={(event) => setWorkspaceFilter(event.target.value)}>
            <option value="all">All allowed workspaces</option>
            {tenantWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select></label>
          <label className="alert-triage-filter-field"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
            <option value="all">All</option><option value="open">Open</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option>
          </select></label>
          <span className="alert-count-pill">{filteredAlerts.length} alert{filteredAlerts.length === 1 ? '' : 's'}</span>
        </div>
        {!loaded && <div className="loading-state" role="status">Loading alerts…</div>}
        {loaded && filteredAlerts.length === 0 && <div className="content-card alert-triage-empty"><EmptyState title="No alerts" description="No alerts match this tenant, workspace and status." /></div>}
        {loaded && detailAlert && <div className="alert-triage-layout">
          <div className="alert-list alert-triage-list">
            {filteredAlerts.map((alert) => <article className={`alert-row alert-triage-card${alert.id === detailAlert.id ? ' alert-triage-card-selected' : ''}`} key={alert.id}>
              <div className="alert-copy alert-triage-copy">
                <div className="alert-triage-card-meta">
                  <span className="alert-category">{alertCategory(alert.type)}</span>
                  <span className={`status-badge alert-triage-status ${alert.status === 'open' ? 'status-blocked' : 'status-pending'}`}>{alert.status}</span>
                  <span className={`alert-severity-pill alert-severity-${alert.severity}`}>{alert.severity}</span>
                </div>
                <h2>{alert.title}</h2>
                <p>{alert.message}</p>
                <small className="alert-triage-timestamp">{workspaces.find((workspace) => workspace.id === alert.workspace_id)?.name ?? alert.workspace_id} · {formatAdminTime(alert.created_at)}</small>
                {alert.device_id && <Link className="alert-triage-device-link" to={`/devices/${alert.device_id}?workspaceId=${alert.workspace_id}`}>Open device</Link>}
              </div>
              {alert.status === 'open' && <button className="secondary-button alert-triage-acknowledge" type="button" onClick={() => requestAcknowledgement(alert)}>Acknowledge</button>}
            </article>)}
          </div>
          <aside className="alert-inspector">
            <div className="alert-inspector-heading">
              <div>
                <span>{alertCategory(detailAlert.type)}</span>
                <h2>{detailAlert.title}</h2>
              </div>
              <span className={`status-badge alert-triage-status ${detailAlert.status === 'open' ? 'status-blocked' : 'status-pending'}`}>{detailAlert.status}</span>
            </div>
            <p>{detailAlert.message}</p>
            <div className="alert-inspector-tiles">
              <div><span>Severity</span><strong>{detailAlert.severity}</strong></div>
              <div><span>Workspace</span><strong>{workspaces.find((workspace) => workspace.id === detailAlert.workspace_id)?.name ?? detailAlert.workspace_id}</strong></div>
              <div className="alert-inspector-time"><span>Timestamp</span><strong>{formatAdminTime(detailAlert.created_at)}</strong></div>
            </div>
            <div className="alert-inspector-actions">
              {detailAlert.device_id && <Link className="alert-triage-device-link" to={`/devices/${detailAlert.device_id}?workspaceId=${detailAlert.workspace_id}`}>Open device</Link>}
              {detailAlert.status === 'open' && <button className="primary-button" type="button" onClick={() => requestAcknowledgement(detailAlert)}>Acknowledge</button>}
            </div>
          </aside>
        </div>}
        <span className="sr-only" aria-live="polite">{revision ? `${revision} alert acknowledgements recorded.` : ''}</span>
      </section>

      {selectedAlert && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSelectedAlert(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="alert-ack-title">
          <h2 id="alert-ack-title">Acknowledge {selectedAlert.title}</h2>
          <label><span>Reason</span><textarea value={reason} onChange={(event) => { setReason(event.target.value); setError('') }} required /></label>
          {error && <p className="validation-message" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" onClick={() => setSelectedAlert(null)}>Cancel</button><button type="button" className="primary-button" onClick={acknowledge}>Acknowledge</button></div>
        </div>
      </div>}
    </>
  )
}
