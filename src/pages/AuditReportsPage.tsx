import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, Archive, BarChart3, Cable, Clock3, ClipboardCheck, Download, FileText, Fingerprint, Info, Package, ShieldCheck, Terminal } from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { useAuth } from '../auth/authContext'
import { applications, appUsage, devices, mdmProviders, remoteCommands, tenants, users, workspaces } from '../data/mockData'
import { deviceAuditEvents, writeAuditEvent } from '../data/deviceStore'
import type { AuditEvent, Device } from '../types'
import { AlertsPage } from './AlertsPage'
import { useScope } from './mdmUtils'

const pageTabs = [
  { id: 'audit', label: 'Audit log' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'reports', label: 'Reports' },
]

type AuditFilters = {
  tenantId: string
  workspaceId: string
  actorId: string
  deviceId: string
  userId: string
  applicationId: string
  category: string
  result: string
  correlationId: string
  dateFrom: string
  dateTo: string
}

type ReportData = {
  id: string
  name: string
  description: string
  columns: string[]
  rows: Record<string, string>[]
}

const reportDefinitions = [
  { id: 'inventory', name: 'Device inventory', description: 'Device inventory by tenant, workspace, user, OS, model, ownership and lifecycle.' },
  { id: 'approvals', name: 'Approval history', description: 'Pending approvals, approval and rejection outcomes, and turnaround.' },
  { id: 'compliance', name: 'Compliance posture', description: 'Current compliance posture and non-compliant device trends.' },
  { id: 'activity', name: 'Last used and activity', description: 'Last-used signals and activity classification by device.' },
  { id: 'inactivity', name: 'Never-used and inactive devices', description: 'Never-used, inactive and dormant devices requiring review.' },
  { id: 'usage', name: 'Application usage', description: 'Usage by PWA, device, user, workspace and period.' },
  { id: 'identifiers', name: 'Identifier and network history', description: 'Masked identifier history and available network signal history.' },
  { id: 'commands', name: 'Remote command history', description: 'Remote command requests, acknowledgements, completion and failures.' },
  { id: 'audit', name: 'Audit and security events', description: 'Administrative, audit and security event history.' },
  { id: 'integrations', name: 'MDM integration health', description: 'Provider health, sync schedule, capabilities and synchronization failures.' },
]

function utcTimestamp(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Invalid timestamp'
  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date)} UTC`
}

function eventCategory(event: AuditEvent) {
  if (event.category) return event.category
  if (event.action.startsWith('device.')) return 'Device'
  if (event.action.startsWith('policy.')) return 'Policy'
  if (event.action.startsWith('report.') || event.action.startsWith('audit.')) return 'Audit'
  return event.target_type
}

function redactAuditValue(value: unknown, key = ''): unknown {
  if (/password|token|secret|serial|imei|mac|identifier|credential|private.?key/i.test(key)) return '[REDACTED]'
  if (Array.isArray(value)) return value.map((item) => redactAuditValue(item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [
      childKey,
      redactAuditValue(childValue, childKey),
    ]))
  }
  return value
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  return `"${text.replaceAll('"', '""')}"`
}

function downloadText(filename: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function rowsForReport(reportId: string, scopedDevices: Device[]): ReportData {
  const workspaceName = (workspaceId: string) => workspaces.find((item) => item.id === workspaceId)?.name ?? 'Unknown workspace'
  const userName = (userId: string | null) => users.find((item) => item.id === userId)?.name ?? 'Unassigned'
  const report = reportDefinitions.find((item) => item.id === reportId) ?? reportDefinitions[0]
  let columns: string[]
  let rows: Record<string, string>[]

  if (reportId === 'inventory') {
    columns = ['Device UUID', 'Name', 'Workspace', 'Assigned user', 'Platform / model', 'OS', 'Ownership', 'Lifecycle', 'Approval', 'Compliance']
    rows = scopedDevices.map((device) => ({
      'Device UUID': device.device_id,
      Name: device.name,
      Workspace: workspaceName(device.workspace_id),
      'Assigned user': userName(device.assigned_user_id),
      'Platform / model': `${device.OS.platform} / ${device.OS.name}`,
      OS: `${device.OS.name} ${device.OS.version} (${device.OS.build})`,
      Ownership: device.ownership,
      Lifecycle: device.lifecycle_state,
      Approval: device.approval_state,
      Compliance: device.compliance_state,
    }))
  } else if (reportId === 'approvals') {
    columns = ['Device UUID', 'Device', 'User', 'Workspace', 'Approval state', 'Lifecycle', 'Updated']
    rows = scopedDevices.filter((device) => device.approval_state !== 'approved' || device.lifecycle_state === 'active').map((device) => ({
      'Device UUID': device.device_id,
      Device: device.name,
      User: userName(device.assigned_user_id),
      Workspace: workspaceName(device.workspace_id),
      'Approval state': device.approval_state,
      Lifecycle: device.lifecycle_state,
      Updated: utcTimestamp(device.updated_at),
    }))
  } else if (reportId === 'compliance') {
    columns = ['Device UUID', 'Device', 'Platform', 'Compliance state', 'MDM source', 'Freshness', 'Observed']
    rows = scopedDevices.map((device) => ({
      'Device UUID': device.device_id,
      Device: device.name,
      Platform: device.OS.platform,
      'Compliance state': device.compliance_state,
      'MDM source': device.last_used_mdm.source,
      Freshness: device.last_used_mdm.freshness,
      Observed: utcTimestamp(device.last_used_mdm.observed_at ?? ''),
    }))
  } else if (reportId === 'activity') {
    columns = ['Device UUID', 'Device', 'Activity class', 'Last PWA activity', 'Source', 'Freshness']
    rows = scopedDevices.map((device) => ({
      'Device UUID': device.device_id,
      Device: device.name,
      'Activity class': device.activity_class,
      'Last PWA activity': utcTimestamp(device.last_used_app_usage.last_used_at ?? ''),
      Source: device.last_used_app_usage.source,
      Freshness: device.last_used_app_usage.freshness,
    }))
  } else if (reportId === 'inactivity') {
    columns = ['Device UUID', 'Device', 'User', 'Activity class', 'Last PWA activity', 'Compliance']
    rows = scopedDevices.filter((device) => ['Never Used', 'Inactive', 'Dormant', 'Unknown'].includes(device.activity_class)).map((device) => ({
      'Device UUID': device.device_id,
      Device: device.name,
      User: userName(device.assigned_user_id),
      'Activity class': device.activity_class,
      'Last PWA activity': utcTimestamp(device.last_used_app_usage.last_used_at ?? ''),
      Compliance: device.compliance_state,
    }))
  } else if (reportId === 'usage') {
    columns = ['Application', 'Device', 'User', 'Workspace', 'Launches', 'Foreground minutes', 'First used', 'Last used', 'Source', 'Freshness']
    const deviceById = new Map(scopedDevices.map((device) => [device.device_id, device]))
    rows = appUsage.flatMap((usage) => {
      const device = deviceById.get(usage.device_id)
      return device ? [{
        Application: usage.application_name,
        Device: device.name,
        User: userName(device.assigned_user_id),
        Workspace: workspaceName(device.workspace_id),
        Launches: String(usage.launch_count),
        'Foreground minutes': String(Math.floor(usage.foreground_seconds / 60)),
        'First used': utcTimestamp(usage.first_used_at ?? ''),
        'Last used': utcTimestamp(usage.last_used_at ?? ''),
        Source: usage.source,
        Freshness: usage.freshness,
      }] : []
    })
  } else if (reportId === 'identifiers') {
    columns = ['Device UUID', 'Device', 'Type', 'Masked value', 'Source', 'First seen', 'Last seen', 'Network source', 'Network observed']
    rows = scopedDevices.flatMap((device) => device.identifiers.map((identifier) => ({
      'Device UUID': device.device_id,
      Device: device.name,
      Type: identifier.type,
      'Masked value': identifier.value.length > 8 ? `${identifier.value.slice(0, 3)}••••${identifier.value.slice(-3)}` : '••••',
      Source: identifier.source,
      'First seen': utcTimestamp(identifier.first_seen),
      'Last seen': utcTimestamp(identifier.last_seen),
      'Network source': device.last_used_network.source,
      'Network observed': utcTimestamp(device.last_used_network.observed_at ?? ''),
    })))
  } else if (reportId === 'commands') {
    columns = ['Command ID', 'Device UUID', 'Command', 'Status', 'Requested by', 'Reason', 'Requested', 'Completed', 'Failure']
    const deviceIds = new Set(scopedDevices.map((device) => device.device_id))
    rows = remoteCommands.filter((command) => deviceIds.has(command.device_id)).map((command) => ({
      'Command ID': command.id,
      'Device UUID': command.device_id,
      Command: command.command,
      Status: command.status,
      'Requested by': command.requested_by,
      Reason: command.reason,
      Requested: utcTimestamp(command.requested_at),
      Completed: utcTimestamp(command.completed_at ?? ''),
      Failure: command.failure_reason ?? '',
    }))
  } else if (reportId === 'audit') {
    const scopedIds = new Set(scopedDevices.map((device) => device.device_id))
    columns = ['UTC timestamp', 'Event', 'Actor', 'Device UUID', 'Target', 'Result', 'Reason', 'Source IP', 'Correlation ID']
    rows = deviceAuditEvents.filter((event) => event.tenant_id === scopedDevices[0]?.tenant_id &&
      (event.workspace_id === scopedDevices[0]?.workspace_id || scopedDevices.some((device) => device.workspace_id === event.workspace_id)))
      .map((event) => ({
        'UTC timestamp': utcTimestamp(event.occurred_at_utc ?? event.timestamp),
        Event: event.event_type ?? event.action,
        Actor: event.actor_name,
        'Device UUID': event.device_id && scopedIds.has(event.device_id) ? event.device_id : '',
        Target: `${event.target_type}:${event.target_id}`,
        Result: event.result,
        Reason: event.reason,
        'Source IP': event.ip_address,
        'Correlation ID': event.correlation_id ?? '',
      }))
  } else {
    columns = ['Provider', 'Status', 'Consent', 'Last sync', 'Schedule (minutes)', 'Health', 'Capabilities']
    rows = mdmProviders.map((provider) => ({
      Provider: provider.name,
      Status: provider.status,
      Consent: provider.consent_status ?? 'unknown',
      'Last sync': utcTimestamp(provider.last_sync_at ?? ''),
      'Schedule (minutes)': String(provider.sync_schedule_minutes ?? 'Not set'),
      Health: provider.health_status ?? provider.status,
      Capabilities: Object.entries(provider.capabilities).filter(([, value]) => value === true).map(([key]) => key).join(', '),
    }))
  }
  return { ...report, columns, rows }
}

export function AuditReportsPage() {
  const { tenantId, workspaceId } = useScope()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const activeTab = pageTabs.find((tab) => tab.id === requestedTab)?.id ?? 'audit'
  const showTabBar = false
  const pageTitle = activeTab === 'audit' ? 'Audit Logs' : activeTab === 'alerts' ? 'Alerts' : 'Reports'
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [selectedReportId, setSelectedReportId] = useState(reportDefinitions[0].id)
  const [filters, setFilters] = useState<AuditFilters>({
    tenantId,
    workspaceId,
    actorId: 'all',
    deviceId: 'all',
    userId: 'all',
    applicationId: 'all',
    category: 'all',
    result: 'all',
    correlationId: '',
    dateFrom: '',
    dateTo: '',
  })
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null)
  const [exportRequest, setExportRequest] = useState<{ report: ReportData | null; format: 'CSV' | 'JSON' } | null>(null)
  const [exportReason, setExportReason] = useState('')
  const [exportError, setExportError] = useState('')
  const [exportedNote, setExportedNote] = useState('')
  const [filterError, setFilterError] = useState('')
  const [revision, setRevision] = useState(0)
  const canReadAudit = user?.role.permissions.includes('audit.read') ?? false
  const canExport = (user?.role.permissions.includes('reports.create') ?? false) && canReadAudit
  const canViewAllTenants = user?.role.permissions.includes('tenants.manage') ?? false
  const auditTenants = canViewAllTenants ? tenants : tenants.filter((tenant) => tenant.id === tenantId)
  const auditWorkspaces = workspaces.filter((workspace) => workspace.tenant_id === filters.tenantId)
  const auditUsers = users.filter((user) => user.tenant_id === filters.tenantId)
  const auditDevices = devices.filter((device) => device.tenant_id === filters.tenantId)
  const scopedDevices = devices.filter((device) =>
    device.tenant_id === filters.tenantId && (filters.workspaceId === 'all' || device.workspace_id === filters.workspaceId),
  )

  useEffect(() => {
    const timer = window.setTimeout(() => setLoaded(true), 120)
    return () => window.clearTimeout(timer)
  }, [])

  const from = filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00.000Z`).getTime() : Number.NEGATIVE_INFINITY
  const to = filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999Z`).getTime() : Number.POSITIVE_INFINITY
  const categoryCandidateEvents = !Array.isArray(deviceAuditEvents) ? [] : deviceAuditEvents.filter((event) => {
    const occurredAt = new Date(event.occurred_at_utc ?? event.timestamp).getTime()
    const eventDeviceId = event.device_id ?? (event.target_type === 'device' ? event.target_id : '')
    const metadataUserId = event.metadata.user_id
    const metadataAppId = event.metadata.application_id
    return event.tenant_id === filters.tenantId &&
      (filters.workspaceId === 'all' || event.workspace_id === filters.workspaceId) &&
      (filters.actorId === 'all' || event.actor_id === filters.actorId) &&
      (filters.deviceId === 'all' || eventDeviceId === filters.deviceId) &&
      (filters.userId === 'all' || event.actor_id === filters.userId || (event.target_type === 'user' && event.target_id === filters.userId) || metadataUserId === filters.userId) &&
      (filters.applicationId === 'all' || event.application_id === filters.applicationId || metadataAppId === filters.applicationId) &&
      (filters.result === 'all' || event.result === filters.result) &&
      (!filters.correlationId || (event.correlation_id ?? '').toLowerCase().includes(filters.correlationId.toLowerCase())) &&
      occurredAt >= from && occurredAt <= to
  })
  const filteredEvents = !loaded || !canReadAudit ? [] : categoryCandidateEvents
    .filter((event) => filters.category === 'all' || eventCategory(event) === filters.category)
    .sort((a, b) => new Date(b.occurred_at_utc ?? b.timestamp).getTime() - new Date(a.occurred_at_utc ?? a.timestamp).getTime())

  const reports = reportDefinitions.map((definition) => rowsForReport(definition.id, scopedDevices))
  const reportRecordCount = reports.reduce((total, report) => total + report.rows.length, 0)
  const selectedReport = reports.find((report) => report.id === selectedReportId) ?? reports[0]
  const reportScopeLabel = `${tenants.find((tenant) => tenant.id === tenantId)?.name ?? tenantId} / ${workspaceId === 'all' ? 'all allowed workspaces' : workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? workspaceId}`
  const categories = [...new Set(categoryCandidateEvents.map(eventCategory))]
  const sampleCategoryOrder = ['Identity', 'Administration', 'Enrollment', 'Security', 'Device', 'Policy', 'Audit']
  const categoryPills = [...categories].sort((left, right) => {
    const leftOrder = sampleCategoryOrder.indexOf(left)
    const rightOrder = sampleCategoryOrder.indexOf(right)
    if (leftOrder < 0 && rightOrder < 0) return left.localeCompare(right)
    if (leftOrder < 0) return 1
    if (rightOrder < 0) return -1
    return leftOrder - rightOrder
  })
  const categoryPillCount = !loaded || !canReadAudit ? 0 : categoryCandidateEvents.length
  const advancedFilterCount = [
    filters.deviceId !== 'all',
    filters.userId !== 'all',
    filters.applicationId !== 'all',
    filters.category !== 'all',
    filters.result !== 'all',
    filters.correlationId.trim() !== '',
  ].filter(Boolean).length
  const setFilter = (key: keyof AuditFilters, value: string) => setFilters((current) => ({ ...current, [key]: value }))

  const applyFilters = () => {
    if (filters.dateFrom && filters.dateTo && new Date(`${filters.dateFrom}T00:00:00.000Z`) > new Date(`${filters.dateTo}T23:59:59.999Z`)) {
      setFilterError('Start date must be on or before end date.')
      return
    }
    if (!canReadAudit) {
      setFilterError('Audit read permission is required.')
      return
    }
    setFilterError('')
    writeAuditEvent({
      tenant_id: filters.tenantId,
      workspace_id: filters.workspaceId === 'all' ? workspaceId : filters.workspaceId,
      action: 'audit.search',
      target_type: 'report',
      target_id: 'audit-log-search',
      reason: 'Audit log search',
      after: { filters_applied: true },
      metadata: { correlation_id: filters.correlationId, category: filters.category, result: filters.result },
    })
    setRevision((value) => value + 1)
  }

  const beginExport = (report: ReportData | null, format: 'CSV' | 'JSON') => {
    if (!canExport) {
      setExportError('Audit and report export permission is required.')
      return
    }
    setExportRequest({ report, format })
    setExportReason('')
    setExportError('')
  }

  const completeExport = () => {
    if (!exportRequest) return
    if (!exportReason.trim()) {
      setExportError('Enter a reason for exporting these records.')
      return
    }
    const watermark = `GateLogiq · ${user?.name ?? 'Unknown user'} · ${new Date().toISOString()} · CONFIDENTIAL`
    if (exportRequest.report) {
      const report = exportRequest.report
      const body = [
        `# WATERMARK: ${watermark}`,
        report.columns.map(csvCell).join(','),
        ...report.rows.map((row) => report.columns.map((column) => csvCell(row[column])).join(',')),
      ].join('\r\n')
      downloadText(`${report.id}.csv`, 'text/csv;charset=utf-8', body)
      writeAuditEvent({
        tenant_id: filters.tenantId,
        workspace_id: filters.workspaceId === 'all' ? workspaceId : filters.workspaceId,
        action: 'report.export',
        target_type: 'report',
        target_id: report.id,
        reason: exportReason,
        after: { format: 'CSV', row_count: report.rows.length },
        metadata: { watermark, report_name: report.name },
      })
      setExportedNote(`${report.name} CSV exported with a watermark. The export was recorded in the audit log.`)
    } else {
      const eventData = filteredEvents.map((event) => ({
        ...event,
        before: redactAuditValue(event.before),
        after: redactAuditValue(event.after),
        metadata: redactAuditValue(event.metadata),
      }))
      const content = exportRequest.format === 'JSON'
        ? JSON.stringify({ watermark, exported_at_utc: new Date().toISOString(), filters, events: eventData }, null, 2)
        : [
            `# WATERMARK: ${watermark}`,
            ['UTC timestamp', 'Event', 'Actor', 'Device reference', 'Target', 'Result', 'Reason', 'Source IP', 'Correlation ID'].map(csvCell).join(','),
            ...eventData.map((event) => [
              utcTimestamp(event.occurred_at_utc ?? event.timestamp),
              event.event_type ?? event.action,
              event.actor_name,
              event.device_id ?? '',
              `${event.target_type}:${event.target_id}`,
              event.result,
              event.reason,
              event.ip_address,
              event.correlation_id ?? '',
            ].map(csvCell).join(',')),
          ].join('\r\n')
      downloadText(`audit-log.${exportRequest.format.toLowerCase()}`, exportRequest.format === 'JSON' ? 'application/json' : 'text/csv;charset=utf-8', content)
      writeAuditEvent({
        tenant_id: filters.tenantId,
        workspace_id: filters.workspaceId === 'all' ? workspaceId : filters.workspaceId,
        action: 'report.export',
        target_type: 'report',
        target_id: 'audit-log-export',
        reason: exportReason,
        after: { format: exportRequest.format, row_count: filteredEvents.length },
        metadata: { watermark, filters: JSON.stringify(filters) },
      })
      setExportedNote(`Audit log exported as ${exportRequest.format} with a watermark. The export itself was recorded in the audit log.`)
    }
    setRevision((value) => value + 1)
    setExportRequest(null)
    setExportReason('')
    setExportError('')
  }

  const actorForEvent = (event: AuditEvent) => users.find((user) => user.id === event.actor_id)
  const deviceForEvent = (event: AuditEvent) => {
    const deviceId = event.device_id ?? (event.target_type === 'device' ? event.target_id : '')
    return devices.find((device) => device.device_id === deviceId)
  }
  const integritySummary = {
    live: filteredEvents.filter((event) => (event.storage ?? 'live') === 'live').length,
    archived: filteredEvents.filter((event) => event.storage === 'archived').length,
    verified: filteredEvents.filter((event) => (event.verification_status ?? 'pending') === 'verified').length,
    pending: filteredEvents.filter((event) => event.verification_status === 'pending').length,
    failed: filteredEvents.filter((event) => event.verification_status === 'failed').length,
  }

  return (
    <div className={`audit-reports-page${activeTab === 'alerts' ? ' audit-alerts-redesign' : activeTab === 'audit' ? ' audit-ledger-page' : activeTab === 'reports' ? ' reports-console-page' : ''}`}>
      {activeTab !== 'reports' && <PageHeader title={pageTitle} />}
      {showTabBar && <Tabs tabs={pageTabs} activeTab={activeTab} onChange={(tab) => {
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('tab', tab)
        setSearchParams(nextParams)
      }} />}

      {activeTab === 'audit' && <>
        <section className="audit-ledger-hero">
          <div className="audit-ledger-hero-heading">
            <div className="audit-ledger-hero-copy">
              <div><h1>Audit Logs</h1><span>Security Ledger</span></div>
              <p>Search recorded user, device and admin actions, then export matching logs for security reviews. This demo uses mock records; permanent, tamper-resistant storage is not connected.</p>
            </div>
            {canExport && <button className="audit-ledger-export-button" type="button" onClick={() => beginExport(null, 'CSV')}>
              <Download size={17} aria-hidden="true" />Export filtered
            </button>}
          </div>
          <div className="audit-integrity-bar audit-ledger-metrics" aria-label="Audit integrity" data-revision={revision}>
            <div className="audit-integrity-metric">
              <div className="audit-ledger-metric-heading">
                <span>Audit events</span><Activity size={17} aria-hidden="true" />
              </div>
              <strong>{filteredEvents.length}</strong>
              <small>Within current filters</small>
            </div>
            <div className="audit-integrity-metric">
              <div className="audit-ledger-metric-heading">
                <span>Storage state</span><Archive size={17} aria-hidden="true" />
              </div>
              <strong>{integritySummary.live} live · {integritySummary.archived} archived</strong>
              <div className="audit-ledger-progress" role="img" aria-label={`${integritySummary.live} live and ${integritySummary.archived} archived events`}>
                <span style={{ width: `${filteredEvents.length ? integritySummary.live / filteredEvents.length * 100 : 0}%` }} />
              </div>
            </div>
            <div className="audit-integrity-metric">
              <div className="audit-ledger-metric-heading">
                <span>Verification state</span><ShieldCheck size={17} aria-hidden="true" />
              </div>
              <strong>{integritySummary.verified} verified · {integritySummary.pending} pending · {integritySummary.failed} failed</strong>
              <div className="audit-ledger-progress audit-ledger-verification-progress" role="img" aria-label={`${integritySummary.verified} verified, ${integritySummary.pending} pending, ${integritySummary.failed} failed events`}>
                <span style={{ width: `${filteredEvents.length ? integritySummary.verified / filteredEvents.length * 100 : 0}%` }} />
              </div>
            </div>
          </div>
          <div className="audit-ledger-info">
            <Info size={16} aria-hidden="true" />
            <span>Mock archive verification state; cryptographic hash verification is not connected.</span>
          </div>
        </section>
        <section className="audit-panel">
          <div className="audit-filter-card">
            <div className="audit-filter-heading">
              <div><h2>Filter events</h2><p>Choose a time range and scope, or refine by event details.</p></div>
              <button type="button" className="secondary-button" aria-expanded={advancedFiltersOpen} aria-controls="audit-advanced-filters" onClick={() => setAdvancedFiltersOpen((open) => !open)}>
                {advancedFiltersOpen ? 'Fewer filters' : 'More filters'}
                {advancedFilterCount > 0 && <span className="audit-active-filter-count">{advancedFilterCount} active</span>}
              </button>
            </div>
            <div className="audit-ledger-category-row">
              <div className="audit-ledger-category-pills" role="group" aria-label="Filter by category">
                <button className={`audit-ledger-category-pill${filters.category === 'all' ? ' active' : ''}`} type="button" aria-pressed={filters.category === 'all'} onClick={() => setFilter('category', 'all')}>All ({categoryPillCount})</button>
                {categoryPills.map((category) => <button className={`audit-ledger-category-pill${filters.category === category ? ' active' : ''}`} key={category} type="button" aria-pressed={filters.category === category} onClick={() => setFilter('category', category)}>{category}</button>)}
              </div>
              <span className="audit-ledger-event-count">{filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'}</span>
            </div>
            <div className="audit-filters audit-primary-filters">
              <label>Date from<input type="date" value={filters.dateFrom} onChange={(event) => setFilter('dateFrom', event.target.value)} /></label>
              <label>Date to<input type="date" value={filters.dateTo} onChange={(event) => setFilter('dateTo', event.target.value)} /></label>
              <label>Tenant<select value={filters.tenantId} onChange={(event) => { setFilter('tenantId', event.target.value); setFilter('workspaceId', 'all') }}>
                {auditTenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
              </select></label>
              <label>Workspace<select value={filters.workspaceId} onChange={(event) => setFilter('workspaceId', event.target.value)}>
                <option value="all">All workspaces</option>{auditWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
              </select></label>
              <label>Actor<select value={filters.actorId} onChange={(event) => setFilter('actorId', event.target.value)}>
                <option value="all">All actors</option>{auditUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
              </select></label>
              <label>Result<select value={filters.result} onChange={(event) => setFilter('result', event.target.value)}>
                <option value="all">All results</option>{['success', 'failure', 'denied', 'pending'].map((result) => <option key={result} value={result}>{result}</option>)}
              </select></label>
            </div>
            <div className="audit-filters audit-advanced-filters" id="audit-advanced-filters" hidden={!advancedFiltersOpen}>
              <label>Device<select value={filters.deviceId} onChange={(event) => setFilter('deviceId', event.target.value)}>
                <option value="all">All devices</option>{auditDevices.map((device) => <option key={device.device_id} value={device.device_id}>{device.name}</option>)}
              </select></label>
              <label>User<select value={filters.userId} onChange={(event) => setFilter('userId', event.target.value)}>
                <option value="all">All users</option>{auditUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
              </select></label>
              <label>Application<select value={filters.applicationId} onChange={(event) => setFilter('applicationId', event.target.value)}>
                <option value="all">All applications</option>{applications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
              </select></label>
              <label>Event category<select value={filters.category} onChange={(event) => setFilter('category', event.target.value)}>
                <option value="all">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select></label>
              <label>Correlation ID<input value={filters.correlationId} onChange={(event) => setFilter('correlationId', event.target.value)} placeholder="Search trace ID" /></label>
            </div>
            {filterError && <p className="validation-message" role="alert">{filterError}</p>}
            <div className="audit-filter-actions">
              <button type="button" className="secondary-button audit-ledger-apply-button" onClick={applyFilters}>Apply filters</button>
              {canExport && <button type="button" className="secondary-button" onClick={() => beginExport(null, 'JSON')}>Export JSON</button>}
            </div>
            {exportedNote && <p className="watermark-note" role="status">{exportedNote}</p>}
          </div>
          {!canReadAudit && <p className="error-state" role="alert">Audit read permission is required to view these records.</p>}
          {!loaded && <div className="loading-state" role="status">Loading audit events…</div>}
          {loaded && canReadAudit && filteredEvents.length === 0 && <div className="content-card"><EmptyState title="No audit events found" description="No events match the active tenant, workspace and filter criteria." /></div>}
          {loaded && canReadAudit && filteredEvents.length > 0 && <div className="table-card audit-table-card audit-table-scroll" role="region" aria-label="Audit event list. Select a row to inspect the full event details." tabIndex={0}>
            <table className="audit-event-table">
              <thead><tr>
                <th>UTC timestamp</th><th>Event</th><th>Actor</th><th>Target</th><th>Verification</th><th>Result</th><th className="audit-optional-column">Device reference</th><th className="audit-optional-column">Reason</th><th className="audit-optional-column">Source IP</th><th className="audit-optional-column">Correlation ID</th>
              </tr></thead>
              <tbody>{filteredEvents.map((event) => {
                const device = deviceForEvent(event)
                const storage = event.storage ?? 'live'
                const verification = event.verification_status ?? 'pending'
                return <tr key={event.audit_event_id} tabIndex={0} role="button" aria-label={`Open audit event ${event.event_type ?? event.action}`} onClick={() => setSelectedEvent(event)} onKeyDown={(keyboardEvent) => {
                  if (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ') {
                    keyboardEvent.preventDefault()
                    setSelectedEvent(event)
                  }
                }}>
                  <td className="audit-event-time">{utcTimestamp(event.occurred_at_utc ?? event.timestamp)}</td>
                  <td className="audit-event-name"><span>{event.event_type ?? event.action}</span><small className="table-subtext">{eventCategory(event)}</small></td>
                  <td className="audit-event-actor"><strong>{event.actor_name}</strong><small className="table-subtext">{event.actor_type ?? 'administrator'}</small></td>
                  <td className="audit-event-target">{event.target_type}:{event.target_id}</td>
                  <td className="audit-event-verification"><span><span className="audit-verification-dot" data-verification={verification} aria-hidden="true" />{storage} · {verification}</span></td>
                  <td><span className="audit-result" data-result={event.result}>{event.result}</span></td>
                  <td className="audit-optional-column">{device ? `${device.name} · ${device.device_id}` : event.device_id ?? '—'}</td>
                  <td className="audit-optional-column">{event.reason}</td>
                  <td className="audit-optional-column">{event.ip_address}</td>
                  <td className="audit-optional-column">{event.correlation_id ?? 'Not recorded'}</td>
                </tr>
              })}</tbody>
            </table>
          </div>}
        </section>
      </>}

      {activeTab === 'reports' && <section className="standard-reports reports-console-layout">
        <div className="reports-console-hero">
          <div className="reports-console-hero-copy">
            <div className="reports-console-title-row">
              <h1>Reports</h1>
              <span className="reports-console-count">{reports.length} standard reports</span>
            </div>
            <p>Preview operational data and export records for your current scope. Scope: {reportScopeLabel}.</p>
            {!canExport && <small>Exporting requires report export permission.</small>}
          </div>
          <div className="reports-console-total">
            <span>Records in scope</span>
            <strong>{reportRecordCount}</strong>
          </div>
        </div>
        {!loaded && <div className="loading-state" role="status">Loading standard reports…</div>}
        {loaded && <div className="reports-console-workbench">
          <div className="reports-console-category-row" role="group" aria-label="Report categories">
            <span className="reports-console-category-pill active" aria-current="true">All ({reports.length})</span>
          </div>
          <div className="reports-console-columns">
            <div className="reports-console-list" role="group" aria-label="Standard reports">
              {reports.map((report) => {
                const ReportIcon = {
                  inventory: Package,
                  approvals: ClipboardCheck,
                  compliance: ShieldCheck,
                  activity: Activity,
                  inactivity: Clock3,
                  usage: BarChart3,
                  identifiers: Fingerprint,
                  commands: Terminal,
                  audit: FileText,
                  integrations: Cable,
                }[report.id] ?? FileText
                const isSelected = report.id === selectedReportId
                return <button
                  type="button"
                  className={`standard-report-card reports-console-card${isSelected ? ' is-selected' : ''}`}
                  data-report-id={report.id}
                  key={report.id}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedReportId(report.id)}
                >
                  <span className="standard-report-icon"><ReportIcon size={20} aria-hidden="true" /></span>
                  <span className="reports-console-card-copy">
                    <span className="reports-console-card-name">{report.name}</span>
                    <span className="reports-console-card-count">{report.rows.length} records in scope</span>
                  </span>
                  <svg className="reports-console-chevron" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m6 3 5 5-5 5" />
                  </svg>
                </button>
              })}
            </div>
            <section className="reports-console-preview-panel" aria-labelledby="selected-report-title">
              <div className="reports-console-preview-heading">
                <div>
                  <span className="reports-console-export-format">CSV export</span>
                  <span className="reports-console-preview-count">{selectedReport.rows.length} records in scope</span>
                </div>
                {canExport && <button type="button" className="secondary-button" onClick={() => beginExport(selectedReport, 'CSV')}>
                  <Download size={15} aria-hidden="true" />Export CSV
                </button>}
              </div>
              <h2 id="selected-report-title">{selectedReport.name}</h2>
              <p>{selectedReport.description}</p>
              <div className="reports-console-preview-meta">
                <span>Preview {Math.min(4, selectedReport.rows.length)} of {selectedReport.rows.length} rows</span>
                <span className="reports-console-preview-scope">Scope: {reportScopeLabel}</span>
              </div>
              {selectedReport.rows.length ? <div className="table-card audit-report-table" role="region" aria-label={`${selectedReport.name} preview table`} tabIndex={0}><table>
                <thead><tr>{selectedReport.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
                <tbody>{selectedReport.rows.slice(0, 4).map((row, index) => <tr key={`${selectedReport.id}-${index}`}>{selectedReport.columns.map((column) => <td key={column}>{row[column]}</td>)}</tr>)}</tbody>
              </table></div> : <EmptyState title="No report data" description="There are no records in the active scope for this report." />}
            </section>
          </div>
        </div>}
        {exportedNote && <p className="watermark-note" role="status">{exportedNote}</p>}
      </section>}

      {activeTab === 'alerts' && <AlertsPage embedded />}

      {selectedEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSelectedEvent(null)}>
        <div className="modal audit-detail-modal" role="dialog" aria-modal="true" aria-labelledby="audit-event-title">
          <h2 id="audit-event-title">Audit event detail</h2>
          <dl className="audit-detail-grid">
            <dt>Event</dt><dd>{selectedEvent.event_type ?? selectedEvent.action}</dd>
            <dt>UTC timestamp</dt><dd>{utcTimestamp(selectedEvent.occurred_at_utc ?? selectedEvent.timestamp)}</dd>
            <dt>Actor</dt><dd>{selectedEvent.actor_name} · {selectedEvent.actor_type ?? 'administrator'}</dd>
            <dt>Source</dt><dd>{selectedEvent.source ?? selectedEvent.user_agent}</dd>
            <dt>Category / result</dt><dd>{eventCategory(selectedEvent)} / {selectedEvent.result}</dd>
            <dt>Reason</dt><dd>{selectedEvent.reason}</dd>
            <dt>Source IP</dt><dd>{selectedEvent.ip_address}</dd>
            <dt>Correlation ID</dt><dd>{selectedEvent.correlation_id ?? 'Not recorded'}</dd>
            <dt>Integrity</dt><dd>{selectedEvent.storage ?? 'live'} · {selectedEvent.verification_status ?? 'pending'}</dd>
            <dt>Before</dt><dd><pre>{JSON.stringify(redactAuditValue(selectedEvent.before), null, 2)}</pre></dd>
            <dt>After</dt><dd><pre>{JSON.stringify(redactAuditValue(selectedEvent.after), null, 2)}</pre></dd>
            <dt>Metadata</dt><dd><pre>{JSON.stringify(redactAuditValue(selectedEvent.metadata), null, 2)}</pre></dd>
            <dt>Linked records</dt><dd className="audit-linked-records">
              {deviceForEvent(selectedEvent) && <Link to={`/devices/${deviceForEvent(selectedEvent)?.device_id}?workspaceId=${deviceForEvent(selectedEvent)?.workspace_id}`}>Device: {deviceForEvent(selectedEvent)?.name}</Link>}
              {actorForEvent(selectedEvent) && <span>User: {actorForEvent(selectedEvent)?.name}</span>}
              {selectedEvent.application_id && <span>Application: {applications.find((application) => application.id === selectedEvent.application_id)?.name ?? selectedEvent.application_id}</span>}
              {selectedEvent.session_id && <span>Session: {selectedEvent.session_id}</span>}
              {selectedEvent.identifier_reference && <span>Identifier reference: {selectedEvent.identifier_reference}</span>}
              {!selectedEvent.device_id && !selectedEvent.application_id && !selectedEvent.session_id && <span>No linked device/session/provider event is present in this mock record.</span>}
            </dd>
          </dl>
          <div className="modal-actions"><button type="button" onClick={() => setSelectedEvent(null)}>Close</button></div>
        </div>
      </div>}

      {exportRequest && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setExportRequest(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
          <h2 id="export-title">Confirm export</h2>
          <p>Exporting {exportRequest.report?.name ?? `${filteredEvents.length} filtered audit events`} as {exportRequest.format}. The file will be watermarked and this export will be audited.</p>
          <label><span>Reason</span><textarea value={exportReason} onChange={(event) => { setExportReason(event.target.value); setExportError('') }} required /></label>
          {exportError && <p className="validation-message" role="alert">{exportError}</p>}
          <div className="modal-actions">
            <button type="button" onClick={() => setExportRequest(null)}>Cancel</button>
            <button type="button" className="primary-button" onClick={completeExport}>Export and audit</button>
          </div>
        </div>
      </div>}
    </div>
  )
}
