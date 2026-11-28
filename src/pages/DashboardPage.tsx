import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { activityEvents, alerts, applications, mdmProviders, workspaces } from '../data/mockData'
import { deviceRecords } from '../data/deviceStore'
import { SectionCard } from './mdmShared'
import { formatAdminTime, scopedDevices, useScope } from './mdmUtils'

type Metric = { label: string; value: number; query: string; group: 'status' | 'activity' }

export function DashboardPage() {
  const navigate = useNavigate()
  const { tenantId, workspaceId } = useScope()
  const [trendPeriod, setTrendPeriod] = useState<'daily' | 'weekly'>('daily')
  const [trendWorkspace, setTrendWorkspace] = useState(workspaceId)
  const [applicationId, setApplicationId] = useState('')

  const currentDevices = scopedDevices(deviceRecords, tenantId, workspaceId)
  const statusMetrics: Metric[] = [
    { label: 'Total enrolled', value: currentDevices.length, query: '', group: 'status' },
    { label: 'Pending approval', value: currentDevices.filter((device) => device.approval_state === 'pending').length, query: 'approval=pending', group: 'status' },
    { label: 'Approved', value: currentDevices.filter((device) => device.approval_state === 'approved').length, query: 'approval=approved', group: 'status' },
    { label: 'Non-compliant', value: currentDevices.filter((device) => device.compliance_state === 'noncompliant').length, query: 'compliance=noncompliant', group: 'status' },
    { label: 'Suspended', value: currentDevices.filter((device) => device.lifecycle_state === 'suspended').length, query: 'lifecycle=suspended', group: 'status' },
    { label: 'Revoked', value: currentDevices.filter((device) => device.approval_state === 'revoked').length, query: 'approval=revoked', group: 'status' },
    { label: 'Retired', value: currentDevices.filter((device) => device.lifecycle_state === 'retired').length, query: 'lifecycle=retired', group: 'status' },
  ]
  const activityMetrics: Metric[] = ['Active Today', 'Recently Active', 'Inactive', 'Dormant', 'Never Used', 'Unknown'].map((activityClass) => ({
    label: activityClass,
    value: currentDevices.filter((device) => device.activity_class === activityClass).length,
    query: `activity=${activityClass}`,
    group: 'activity',
  }))
  const trendEvents = useMemo(() => activityEvents.filter((event) =>
    event.tenant_id === tenantId &&
    (trendWorkspace === 'all' || event.workspace_id === trendWorkspace) &&
    (!applicationId || event.application_id === applicationId),
  ), [tenantId, trendWorkspace, applicationId])
  const trendPoints = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const bucketSize = trendPeriod === 'daily' ? 1 : 7
    const startAgeDays = (6 - index) * bucketSize
    const matching = trendEvents.filter((event) => {
      const ageDays = Math.floor((Date.now() - new Date(event.occurred_at).getTime()) / 86_400_000)
      return ageDays >= startAgeDays && ageDays < startAgeDays + bucketSize
    })
    const endDate = new Date()
    endDate.setDate(endDate.getDate() - startAgeDays)
    const startDate = new Date(endDate)
    startDate.setDate(startDate.getDate() - bucketSize + 1)
    const dateLabel = trendPeriod === 'daily'
      ? endDate.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
      : `${startDate.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })}–${endDate.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })}`
    return {
      label: dateLabel,
      activeDevices: new Set(matching.map((event) => event.device_id)).size,
      sessions: matching.filter((event) => event.type === 'app_usage' || event.type === 'login').length,
    }
  }), [trendEvents, trendPeriod])
  const trendMax = Math.max(1, ...trendPoints.flatMap((point) => [point.activeDevices, point.sessions]))
  const trendTickStep = Math.max(1, Math.ceil(trendMax / 4))
  const trendScaleMax = trendTickStep * 4
  const trendTicks = [4, 3, 2, 1, 0].map((multiple) => multiple * trendTickStep)
  const tenantWorkspaces = workspaces.filter((workspace) => workspace.tenantId === tenantId)
  const tenantAlerts = alerts.filter((alert) => alert.tenant_id === tenantId && alert.workspace_id === workspaceId && alert.status !== 'resolved')
  const staleDeviceCount = currentDevices.filter((device) => Object.values(device.last_used_signals).some((signal) => signal.freshness === 'stale')).length
  const integrationErrors = mdmProviders.filter((provider) => provider.status === 'error')
  const lastSync = mdmProviders
    .map((provider) => provider.last_sync_at)
    .filter((timestamp): timestamp is string => Boolean(timestamp))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0]

  const metricUrl = (metric: Metric) => {
    const params = new URLSearchParams()
    if (metric.query) params.set(metric.query.split('=')[0], metric.query.split('=').slice(1).join('='))
    params.set('workspaceId', workspaceId)
    return `/devices?${params.toString()}`
  }
  const trendUrl = (ageDays: number) => {
    const params = new URLSearchParams({ workspaceId: trendWorkspace, trendDays: String(ageDays) })
    if (applicationId) params.set('applicationId', applicationId)
    return `/devices?${params.toString()}`
  }

  return (
    <>
      <PageHeader title="Dashboard" actionLabel="View devices" onAction={() => navigate('/devices')} />
      <SectionCard title="Device status">
        <div className="metric-grid status-metrics">
          {statusMetrics.map((metric) => (
            <Link key={metric.label} className="metric-card" to={metricUrl(metric)}>
              <span>{metric.label}</span><strong>{metric.value}</strong>
            </Link>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Device activity">
        <div className="metric-grid activity-metrics">
          {activityMetrics.map((metric) => (
            <Link key={metric.label} className="metric-card" to={metricUrl(metric)}>
              <span>{metric.label}</span><strong>{metric.value}</strong>
            </Link>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Activity trend" className="trend-card">
        <div className="filter-row">
          <label>Period
            <select value={trendPeriod} onChange={(event) => setTrendPeriod(event.target.value as 'daily' | 'weekly')}>
              <option value="daily">Daily</option><option value="weekly">Weekly</option>
            </select>
          </label>
          <label>Workspace
            <select value={trendWorkspace} onChange={(event) => setTrendWorkspace(event.target.value)}>
              <option value="all">All workspaces</option>
              {tenantWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label>Application
            <select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
              <option value="">All applications</option>
              {applications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
            </select>
          </label>
        </div>
        <div className="trend-chart" role="img" aria-label={`${trendPeriod} active devices and PWA sessions`}>
          <div className="trend-y-axis" aria-hidden="true">{trendTicks.map((tick) => <span key={tick}>{tick}</span>)}</div>
          <div className="trend-plot">{trendPoints.map((point, index) => (
            <div className="trend-column" key={`${point.label}-${index}`}>
              <div className="trend-bars">
                <Link
                  className="trend-bar active-device-bar"
                  style={{ height: `${Math.max(4, point.activeDevices / trendScaleMax * 100)}%` }}
                  to={trendUrl((6 - index) * (trendPeriod === 'daily' ? 1 : 7))}
                  aria-label={`${point.activeDevices} active devices`}
                />
                <Link
                  className="trend-bar session-bar"
                  style={{ height: `${Math.max(4, point.sessions / trendScaleMax * 100)}%` }}
                  to={trendUrl((6 - index) * (trendPeriod === 'daily' ? 1 : 7))}
                  aria-label={`${point.sessions} PWA sessions`}
                />
              </div>
              <span>{point.label}</span>
            </div>
          ))}</div>
        </div>
        <div className="trend-legend"><span>Active devices</span><span>PWA sessions</span></div>
      </SectionCard>

      <div className="dashboard-lower">
        <SectionCard title="MDM health">
          <dl className="health-list">
            <div><dt>Last successful sync</dt><dd>{formatAdminTime(lastSync)}</dd></div>
            <div><dt>Devices with stale data</dt><dd>{staleDeviceCount}</dd></div>
            <div><dt>Integration errors</dt><dd>{integrationErrors.length}</dd></div>
            <div><dt>Approval queue backlog</dt><dd>{currentDevices.filter((device) => device.approval_state === 'pending').length}</dd></div>
          </dl>
          <div className="provider-list">
            {mdmProviders.map((provider) => (
              <div key={provider.id}><span>{provider.name}</span><span>{provider.status} · {formatAdminTime(provider.last_sync_at)}</span></div>
            ))}
          </div>
        </SectionCard>
        <SectionCard title="Alerts">
          {tenantAlerts.length === 0 ? <p className="muted-copy">No open alerts for this tenant.</p> : (
            <ul className="alert-list">
              {tenantAlerts.slice(0, 5).map((alert) => (
                <li key={alert.id}>
                  <span className={`severity-dot severity-${alert.severity}`} />
                  <div><strong>{alert.title}</strong><p>{alert.message}</p><small>{formatAdminTime(alert.created_at)}</small></div>
                  {alert.device_id && <Link to={`/devices/${alert.device_id}`} aria-label={`Open ${alert.title}`}>Open</Link>}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  )
}
