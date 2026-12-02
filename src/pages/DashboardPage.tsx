import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import type { ActivityTrendPoint } from '../components/ActivityTrendChart'
import { useAuth } from '../auth/authContext'
import { activityEvents, alerts, applications, mdmProviders, users, workspaces } from '../data/mockData'
import { deviceRecords } from '../data/deviceStore'
import type { Device } from '../types'
import { formatAdminTime, PAGE_REFERENCE_TIME, scopedDevices, useScope } from './mdmUtils'

const ActivityTrendChart = lazy(() => import('../components/ActivityTrendChart').then((module) => ({ default: module.ActivityTrendChart })))

type SummarySegment = {
  label: string
  value: number
  href: string
  tone: 'good' | 'pending' | 'blocked' | 'muted'
}

function DashboardCard({
  title,
  children,
  action,
  className = '',
}: {
  title: string
  children: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <section className={`dashboard-card ${className}`}>
      <div className="dashboard-card-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function SegmentedSummary({ segments, label }: { segments: SummarySegment[]; label: string }) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0)

  return (
    <div className="dashboard-summary">
      <div
        className="dashboard-segment-bar"
        role="img"
        aria-label={`${label}; counts are based on current device data`}
      >
        {segments.filter((segment) => segment.value > 0).map((segment) => (
          <span
            key={segment.label}
            className={`dashboard-segment dashboard-segment-${segment.tone}`}
            style={{ flexGrow: segment.value / Math.max(total, 1) }}
          />
        ))}
      </div>
      <div className="dashboard-summary-legend">
        {segments.map((segment) => (
          <Link className="dashboard-legend-item" key={segment.label} to={segment.href}>
            <span className={`dashboard-legend-dot dashboard-segment-${segment.tone}`} aria-hidden="true" />
            <span className="dashboard-legend-label">{segment.label}</span>
            <strong>{segment.value}</strong>
          </Link>
        ))}
      </div>
    </div>
  )
}

function timeAgo(value: string | null | undefined) {
  if (!value) return 'Time unavailable'
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return 'Time unavailable'
  const minutes = Math.max(0, Math.floor((PAGE_REFERENCE_TIME - timestamp) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

function timeSinceCreated(device: Device) {
  return timeAgo(device.created_at)
}

export function DashboardPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { tenantId, workspaceId, tenantName, workspaceName } = useScope()
  const [trendPeriod, setTrendPeriod] = useState<'daily' | 'weekly'>('daily')
  const [trendWorkspace, setTrendWorkspace] = useState(workspaceId)
  const [applicationId, setApplicationId] = useState('')

  const canReadDevices = user?.role.permissions.includes('devices.read') ?? false
  const canManageDevices = user?.role.permissions.includes('devices.manage') ?? false
  const currentDevices = scopedDevices(deviceRecords, tenantId, workspaceId)
  const waitingDevices = currentDevices.filter((device) => device.approval_state === 'pending')
  const statusSegments: SummarySegment[] = [
    { label: 'Approved', value: currentDevices.filter((device) => device.approval_state === 'approved').length, href: `/devices?approval=approved&workspaceId=${workspaceId}`, tone: 'good' },
    { label: 'Pending approval', value: currentDevices.filter((device) => device.approval_state === 'pending').length, href: `/devices?approval=pending&workspaceId=${workspaceId}`, tone: 'pending' },
    { label: 'Non-compliant', value: currentDevices.filter((device) => device.compliance_state === 'noncompliant').length, href: `/devices?compliance=noncompliant&workspaceId=${workspaceId}`, tone: 'blocked' },
    { label: 'Suspended', value: currentDevices.filter((device) => device.lifecycle_state === 'suspended').length, href: `/devices?lifecycle=suspended&workspaceId=${workspaceId}`, tone: 'blocked' },
    { label: 'Revoked', value: currentDevices.filter((device) => device.approval_state === 'revoked').length, href: `/devices?approval=revoked&workspaceId=${workspaceId}`, tone: 'blocked' },
    { label: 'Retired', value: currentDevices.filter((device) => device.lifecycle_state === 'retired').length, href: `/devices?lifecycle=retired&workspaceId=${workspaceId}`, tone: 'muted' },
  ]
  const activitySegments: SummarySegment[] = [
    { label: 'Active today', value: currentDevices.filter((device) => device.activity_class === 'Active Today').length, href: `/devices?activity=Active%20Today&workspaceId=${workspaceId}`, tone: 'good' },
    { label: 'Recently active', value: currentDevices.filter((device) => device.activity_class === 'Recently Active').length, href: `/devices?activity=Recently%20Active&workspaceId=${workspaceId}`, tone: 'good' },
    { label: 'Inactive', value: currentDevices.filter((device) => device.activity_class === 'Inactive').length, href: `/devices?activity=Inactive&workspaceId=${workspaceId}`, tone: 'pending' },
    { label: 'Dormant', value: currentDevices.filter((device) => device.activity_class === 'Dormant').length, href: `/devices?activity=Dormant&workspaceId=${workspaceId}`, tone: 'blocked' },
    { label: 'Never used', value: currentDevices.filter((device) => device.activity_class === 'Never Used').length, href: `/devices?activity=Never%20Used&workspaceId=${workspaceId}`, tone: 'muted' },
    { label: 'Unknown', value: currentDevices.filter((device) => device.activity_class === 'Unknown').length, href: `/devices?activity=Unknown&workspaceId=${workspaceId}`, tone: 'muted' },
  ]
  const trendEvents = useMemo(() => activityEvents.filter((event) =>
    event.tenant_id === tenantId &&
    (trendWorkspace === 'all' || event.workspace_id === trendWorkspace) &&
    (!applicationId || event.application_id === applicationId),
  ), [tenantId, trendWorkspace, applicationId])
  const trendPoints = useMemo<ActivityTrendPoint[]>(() => Array.from({ length: 7 }, (_, index) => {
    const bucketSize = trendPeriod === 'daily' ? 1 : 7
    const startAgeDays = (6 - index) * bucketSize
    const matching = trendEvents.filter((event) => {
      const ageDays = Math.floor((PAGE_REFERENCE_TIME - new Date(event.occurred_at).getTime()) / 86_400_000)
      return ageDays >= startAgeDays && ageDays < startAgeDays + bucketSize
    })
    const endDate = new Date(PAGE_REFERENCE_TIME)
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
  const hasTrendData = trendPoints.some((point) => point.activeDevices > 0 || point.sessions > 0)
  const tenantWorkspaces = workspaces.filter((workspace) => workspace.tenantId === tenantId)
  const trendApplications = applications.filter((application) =>
    trendWorkspace === 'all' || !application.workspace_ids || application.workspace_ids.includes(trendWorkspace),
  )
  const latestAlerts = alerts
    .filter((alert) => alert.tenant_id === tenantId && alert.workspace_id === workspaceId && alert.status !== 'resolved')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 4)
  const integrationErrors = mdmProviders.filter((provider) => provider.status === 'error').length

  const deviceUrl = (filters: Record<string, string>) => {
    const params = new URLSearchParams({ ...filters, workspaceId })
    return `/devices?${params.toString()}`
  }
  const trendUrl = (index: number) => {
    const bucketSize = trendPeriod === 'daily' ? 1 : 7
    const startAgeDays = (6 - index) * bucketSize
    const params = new URLSearchParams({
      workspaceId: trendWorkspace,
      trendStartAgeDays: String(startAgeDays),
      trendBucketSizeDays: String(bucketSize),
    })
    if (applicationId) params.set('applicationId', applicationId)
    return `/devices?${params.toString()}`
  }

  return (
    <div className="dashboard-page">
      <header className="dashboard-title-row">
        <div>
          <h1>What needs your attention today?</h1>
          <p>{tenantName} / {workspaceName}</p>
          <p className="dashboard-purpose">See when devices were last used, review their timelines, find the most-used apps, and spot devices that have been inactive for a long time.</p>
        </div>
      </header>

      {canReadDevices && <>
        <section className="dashboard-priority-grid" aria-label="Device priorities">
          <Link className="dashboard-priority-card" to="/approvals">
            <span className="dashboard-priority-heading">Waiting for approval <ArrowUpRight size={16} aria-hidden="true" /></span>
            <strong>{waitingDevices.length}</strong>
            <span className="dashboard-priority-hint">Review and decide</span>
          </Link>
          <Link className="dashboard-priority-card" to={deviceUrl({ compliance: 'noncompliant' })}>
            <span className="dashboard-priority-heading">Needs a fix (non-compliant) <ArrowUpRight size={16} aria-hidden="true" /></span>
            <strong>{currentDevices.filter((device) => device.compliance_state === 'noncompliant').length}</strong>
            <span className="dashboard-priority-hint">Resolve compliance issues</span>
          </Link>
          <Link className="dashboard-priority-card" to={deviceUrl({ activity: 'Inactive' })}>
            <span className="dashboard-priority-heading">Inactive devices <ArrowUpRight size={16} aria-hidden="true" /></span>
            <strong>{currentDevices.filter((device) => device.activity_class === 'Inactive').length}</strong>
            <span className="dashboard-priority-hint">Check recent activity</span>
          </Link>
          <Link className="dashboard-priority-card" to={deviceUrl({})}>
            <span className="dashboard-priority-heading">All devices <ArrowUpRight size={16} aria-hidden="true" /></span>
            <strong>{currentDevices.length}</strong>
            <span className="dashboard-priority-hint">View this workspace</span>
          </Link>
        </section>

        <div className="dashboard-columns">
          <div className="dashboard-column">
            {canManageDevices && <DashboardCard
              title="Needs your OK"
              className="dashboard-approval-card"
              action={<Link className="dashboard-text-link" to="/approvals">See all</Link>}
            >
              {waitingDevices.length === 0 ? <p className="dashboard-empty-copy">Nothing is waiting for approval.</p> : (
                <ul className="dashboard-approval-list">
                  {waitingDevices.slice(0, 3).map((device) => {
                    const person = users.find((item) => item.id === device.assigned_user_id)?.name ?? 'Unassigned'
                    return <li key={device.device_id}>
                      <span className="dashboard-device-avatar" aria-hidden="true">{device.name.charAt(0).toUpperCase()}</span>
                      <span className="dashboard-approval-copy">
                        <strong>{device.name}</strong>
                        <span>{person} · {timeSinceCreated(device)}</span>
                      </span>
                      <Link className="dashboard-review-link" to="/approvals" aria-label={`Review ${device.name}`}>Review</Link>
                    </li>
                  })}
                </ul>
              )}
            </DashboardCard>}

            <DashboardCard title="Device status" className="dashboard-status-card">
              <SegmentedSummary segments={statusSegments} label="Device status summary" />
              <p className="dashboard-status-note">Approval and compliance counts are separate.</p>
            </DashboardCard>

            <DashboardCard title="Device activity" className="dashboard-activity-card">
              <SegmentedSummary segments={activitySegments} label="Device activity summary" />
            </DashboardCard>
          </div>

          <div className="dashboard-column">
            <DashboardCard
              title="Latest alerts"
              className="dashboard-alerts-card"
              action={<Link className="dashboard-text-link" to="/audit?tab=alerts">See all alerts</Link>}
            >
              {latestAlerts.length === 0 ? <p className="dashboard-empty-copy">No recent alerts.</p> : (
                <ul className="dashboard-alert-list">
                  {latestAlerts.map((alert) => (
                    <li key={alert.id}>
                      <span className={`severity-dot severity-${alert.severity}`} aria-hidden="true" />
                      <span className={`dashboard-alert-severity dashboard-alert-${alert.severity}`}>{alert.severity}</span>
                      <Link to={alert.device_id ? `/devices/${alert.device_id}` : '/audit?tab=alerts'}>{alert.title}</Link>
                      <time dateTime={alert.created_at} title={formatAdminTime(alert.created_at)}>{timeAgo(alert.created_at)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </DashboardCard>

            <DashboardCard title="Connections" className="dashboard-connections-card">
              <ul className="dashboard-connection-list">
                {mdmProviders.map((provider) => (
                  <li key={provider.id}>
                    <span className={`severity-dot severity-${provider.status === 'connected' ? 'low' : 'high'}`} aria-hidden="true" />
                    <span className="dashboard-connection-name">{provider.name}</span>
                    <span className="dashboard-connection-status">{provider.status === 'connected' ? 'Connected' : provider.status}</span>
                    <time dateTime={provider.last_sync_at ?? undefined} title={formatAdminTime(provider.last_sync_at)}>
                      {provider.last_sync_at ? timeAgo(provider.last_sync_at) : 'No sync yet'}
                    </time>
                  </li>
                ))}
              </ul>
              {integrationErrors > 0 && <p className="dashboard-integration-errors">{integrationErrors} integration {integrationErrors === 1 ? 'error' : 'errors'}</p>}
            </DashboardCard>
          </div>
        </div>
      </>}

      {canReadDevices && <DashboardCard title="Activity trend" className="dashboard-trend-card">
        <details className="dashboard-filters">
          <summary><ChevronDown size={16} aria-hidden="true" />Filters</summary>
          <div className="dashboard-filter-fields">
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
                {trendApplications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
              </select>
            </label>
          </div>
        </details>
        {hasTrendData ? (
          <div
            className="activity-trend-chart"
            role="group"
            aria-label={`${trendPeriod} active devices and PWA sessions. Select a date to view matching devices.`}
          >
            <Suspense fallback={<div className="chart-loading-state">Loading activity trend…</div>}>
              <ActivityTrendChart points={trendPoints} onSelectDate={(index) => navigate(trendUrl(index))} />
            </Suspense>
          </div>
        ) : <p className="dashboard-empty-copy dashboard-chart-empty">No activity yet for this period</p>}
      </DashboardCard>}
    </div>
  )
}
