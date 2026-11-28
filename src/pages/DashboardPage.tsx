import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Hourglass,
  Moon,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import type { ActivityTrendPoint } from '../components/ActivityTrendChart'
import { activityEvents, alerts, applications, mdmProviders, workspaces } from '../data/mockData'
import { deviceRecords } from '../data/deviceStore'
import { SectionCard } from './mdmShared'
import { formatAdminTime, scopedDevices, useScope } from './mdmUtils'

const ActivityTrendChart = lazy(() => import('../components/ActivityTrendChart').then((module) => ({ default: module.ActivityTrendChart })))

type Metric = { label: string; value: number; query: string; group: 'status' | 'activity'; icon: LucideIcon }

export function DashboardPage() {
  const navigate = useNavigate()
  const { tenantId, workspaceId } = useScope()
  const [trendPeriod, setTrendPeriod] = useState<'daily' | 'weekly'>('daily')
  const [trendWorkspace, setTrendWorkspace] = useState(workspaceId)
  const [applicationId, setApplicationId] = useState('')

  const currentDevices = scopedDevices(deviceRecords, tenantId, workspaceId)
  const statusMetrics: Metric[] = [
    { label: 'Total enrolled', value: currentDevices.length, query: '', group: 'status', icon: Smartphone },
    { label: 'Pending approval', value: currentDevices.filter((device) => device.approval_state === 'pending').length, query: 'approval=pending', group: 'status', icon: Hourglass },
    { label: 'Approved', value: currentDevices.filter((device) => device.approval_state === 'approved').length, query: 'approval=approved', group: 'status', icon: CheckCircle2 },
    { label: 'Non-compliant', value: currentDevices.filter((device) => device.compliance_state === 'noncompliant').length, query: 'compliance=noncompliant', group: 'status', icon: AlertTriangle },
    { label: 'Suspended', value: currentDevices.filter((device) => device.lifecycle_state === 'suspended').length, query: 'lifecycle=suspended', group: 'status', icon: Ban },
    { label: 'Revoked', value: currentDevices.filter((device) => device.approval_state === 'revoked').length, query: 'approval=revoked', group: 'status', icon: ShieldAlert },
    { label: 'Retired', value: currentDevices.filter((device) => device.lifecycle_state === 'retired').length, query: 'lifecycle=retired', group: 'status', icon: Archive },
  ]
  const activityIcons: Record<string, LucideIcon> = {
    'Active Today': Activity,
    'Recently Active': Clock3,
    Inactive: CircleHelp,
    Dormant: Moon,
    'Never Used': Sparkles,
    Unknown: CircleHelp,
  }
  const activityMetrics: Metric[] = ['Active Today', 'Recently Active', 'Inactive', 'Dormant', 'Never Used', 'Unknown'].map((activityClass) => ({
    label: activityClass,
    value: currentDevices.filter((device) => device.activity_class === activityClass).length,
    query: `activity=${activityClass}`,
    group: 'activity',
    icon: activityIcons[activityClass],
  }))
  const trendEvents = useMemo(() => activityEvents.filter((event) =>
    event.tenant_id === tenantId &&
    (trendWorkspace === 'all' || event.workspace_id === trendWorkspace) &&
    (!applicationId || event.application_id === applicationId),
  ), [tenantId, trendWorkspace, applicationId])
  const trendPoints = useMemo<ActivityTrendPoint[]>(() => Array.from({ length: 7 }, (_, index) => {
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
    date: dateLabel,
      activeDevices: new Set(matching.map((event) => event.device_id)).size,
      sessions: matching.filter((event) => event.type === 'app_usage' || event.type === 'login').length,
    }
  }), [trendEvents, trendPeriod])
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
              <span className="dashboard-metric-heading"><span className="dashboard-metric-icon"><metric.icon size={18} aria-hidden="true" /></span><span className="dashboard-metric-hint">View <ArrowUpRight size={14} aria-hidden="true" /></span></span>
              <strong className="dashboard-metric-value">{metric.value}</strong>
              <span className="dashboard-metric-label">{metric.label}</span>
            </Link>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Device activity">
        <div className="metric-grid activity-metrics">
          {activityMetrics.map((metric) => (
            <Link key={metric.label} className="metric-card" to={metricUrl(metric)}>
              <span className="dashboard-metric-heading"><span className="dashboard-metric-icon"><metric.icon size={18} aria-hidden="true" /></span><span className="dashboard-metric-hint">View <ArrowUpRight size={14} aria-hidden="true" /></span></span>
              <strong className="dashboard-metric-value">{metric.value}</strong>
              <span className="dashboard-metric-label">{metric.label}</span>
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
        <div
          className="activity-trend-chart"
          role="img"
          aria-label={`${trendPeriod} active devices and PWA sessions. Select a date to view matching devices.`}
        >
          <Suspense fallback={<div className="chart-loading-state">Loading activity trend…</div>}>
            <ActivityTrendChart points={trendPoints} onSelectDate={(index) => navigate(trendUrl((6 - index) * (trendPeriod === 'daily' ? 1 : 7)))} />
          </Suspense>
        </div>
      </SectionCard>

      <div className="dashboard-lower">
        <SectionCard title="MDM health">
          <dl className="health-list">
            <div><dt><span className="health-icon"><Activity size={17} aria-hidden="true" /></span>Last successful sync</dt><dd>{formatAdminTime(lastSync)}</dd></div>
            <div><dt><span className="health-icon"><Clock3 size={17} aria-hidden="true" /></span>Devices with stale data</dt><dd>{staleDeviceCount}</dd></div>
            <div><dt><span className="health-icon"><AlertTriangle size={17} aria-hidden="true" /></span>Integration errors</dt><dd>{integrationErrors.length}</dd></div>
            <div><dt><span className="health-icon"><Hourglass size={17} aria-hidden="true" /></span>Approval queue backlog</dt><dd>{currentDevices.filter((device) => device.approval_state === 'pending').length}</dd></div>
          </dl>
          <div className="provider-list">
            {mdmProviders.map((provider) => (
              <div key={provider.id}><span><span className={`severity-dot severity-${provider.status === 'connected' ? 'low' : 'high'}`} />{provider.name}</span><span>{provider.status} · {formatAdminTime(provider.last_sync_at)}</span></div>
            ))}
          </div>
        </SectionCard>
        <SectionCard title="Alerts">
          {tenantAlerts.length === 0 ? <p className="muted-copy">No open alerts for this tenant.</p> : (
            <ul className="alert-list">
              {tenantAlerts.slice(0, 5).map((alert) => (
                <li key={alert.id}>
                  <span className={`alert-item-icon severity-${alert.severity}`}><ShieldAlert size={17} aria-hidden="true" /></span>
                  <div><strong>{alert.title}</strong><p>{alert.message}</p><small>{formatAdminTime(alert.created_at)}</small></div>
                  <span className={`severity-dot severity-${alert.severity}`} aria-label={`${alert.severity} severity`} />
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
