import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, Check, Clock3, Download, Eye, Info, LockKeyhole, MonitorSmartphone, Pause, Plus, Search, ShieldAlert, ShieldOff, SlidersHorizontal, Terminal, UserRound, X } from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/Tabs'
import { activityEvents, appUsage, mdmProviders, users, workspaces } from '../data/mockData'
import { addDeviceRecord, deviceRecords, updateDeviceRecord, writeDeviceAudit } from '../data/deviceStore'
import { useAuth } from '../auth/authContext'
import { canManageDestructiveDeviceActions } from '../auth/permissions'
import type { Device, Identifier } from '../types'
import { PlatformIcon, StateBadge } from './mdmShared'
import { formatAdminTime, PAGE_REFERENCE_TIME, scopedDevices, useScope } from './mdmUtils'
import { ActivityTrackingTab, RemoteCommandsTab } from './DeviceOperationsTabs'
import { getDevices, type ApiDevice } from '../api/devices'
import { ApiError } from '../api/client'

type DeviceAction = 'Approve' | 'Reject' | 'Suspend' | 'Revoke' | 'Retire' | 'Export selected'
type DeviceActionName = Exclude<DeviceAction, 'Export selected'> | 'Command'
type DeviceActionDialog =
  | { type: 'denied'; action: DeviceActionName; deviceName: string }
  | { type: 'confirm'; action: Exclude<DeviceActionName, 'Command'>; deviceName: string; deviceIds: string[] }
type DeviceStatusTone = 'approved' | 'pending' | 'revoked' | 'suspended' | 'neutral'
type DeviceRegistrationDraft = {
  name: string
  platform: Device['OS']['platform'] | ''
  osVersion: string
  serial: string
  assignedUserId: string
  ownership: Exclude<Device['ownership'], 'unknown'>
  reason: string
}
type DeviceRegistrationErrors = Partial<Record<keyof DeviceRegistrationDraft, string>>

const emptyDeviceRegistration: DeviceRegistrationDraft = {
  name: '',
  platform: '',
  osVersion: '',
  serial: '',
  assignedUserId: '',
  ownership: 'company',
  reason: '',
}

const actionPermissionVerbs: Record<DeviceActionName, string> = {
  Approve: 'approve',
  Reject: 'reject',
  Suspend: 'suspend',
  Revoke: 'revoke',
  Retire: 'retire',
  Command: 'send commands to',
}

function getDeviceActionConfirmation(action: Exclude<DeviceActionName, 'Command'>, deviceName: string) {
  switch (action) {
    case 'Approve': return `Approve ${deviceName}? The device will be allowed to join.`
    case 'Reject': return `Reject ${deviceName}? The join request will be declined.`
    case 'Suspend': return `Suspend ${deviceName}? Access is paused temporarily (for example, during long leave).`
    case 'Revoke': return `Revoke ${deviceName}? Access is cancelled permanently and immediately (for example, a stolen phone). This cannot be undone.`
    case 'Retire': return `Retire ${deviceName}? The old device is cleanly removed (for example, after an upgrade).`
  }
}

const actionDescriptions: Record<DeviceAction, string> = {
  Approve: 'Approve this new device request. The device can access company apps only after it passes the required security checks.',
  Reject: 'Reject this device request. The device will remain blocked from company apps and APIs.',
  Suspend: "Temporarily pause this device's access. Use this when an employee is away for a while.",
  Revoke: "Immediately cancel this device's access. Use this if the device is lost or stolen.",
  Retire: 'Remove this device from active use while keeping its history. Use this when an employee upgrades to a new device.',
  'Export selected': 'Download the selected device records.',
}

const panelActionDescriptions = {
  approve: 'Approves access after review.',
  reject: 'Blocks access from company apps.',
  command: 'Open remote commands for this device.',
  suspend: 'Temporarily blocks access.',
  revoke: 'Permanently removes access.',
  retire: 'Removes it from active use and keeps history.',
}

function getDeviceStatus(device: Device): { label: string; tone: DeviceStatusTone } {
  if (device.approval_state === 'revoked') return { label: 'Revoked', tone: 'revoked' }
  if (device.lifecycle_state === 'suspended') return { label: 'Suspended', tone: 'suspended' }
  if (device.approval_state === 'pending') return { label: 'Pending', tone: 'pending' }
  if (device.approval_state === 'approved' && ['retired', 'quarantined', 'lost', 'stolen'].includes(device.lifecycle_state)) {
    return { label: device.lifecycle_state, tone: 'neutral' }
  }
  if (device.approval_state === 'approved') return { label: 'Approved', tone: 'approved' }
  return {
    label: device.approval_state === 'rejected' ? 'Rejected' : device.lifecycle_state.replaceAll('_', ' '),
    tone: 'neutral',
  }
}

function DeviceStatusBadge({ device }: { device: Device }) {
  const status = getDeviceStatus(device)
  const quarantinedClass = status.label === 'quarantined' ? ' device-row-status-quarantined' : ''
  const lifecycleDuplicateClass = status.label.toLowerCase() === device.lifecycle_state.replaceAll('_', ' ') ? ' device-row-status-lifecycle-duplicate' : ''
  return <span className={`device-row-status device-row-status-${status.tone}${quarantinedClass}${lifecycleDuplicateClass}`}>{status.label}</span>
}

const useMockData = (import.meta.env.VITE_USE_MOCK_DATA ?? 'true').toLowerCase() !== 'false'

function normalizeApiEnum(value: string, allowed: readonly string[], fallback: string) {
  const normalized = value.trim().toLowerCase()
  return allowed.includes(normalized) ? normalized : fallback
}

function mapApiDevice(device: ApiDevice, tenantId: string): Device {
  const lifecycleState = normalizeApiEnum(
    device.lifecycleState,
    ['active', 'pending', 'suspended', 'retired', 'quarantined', 'lost', 'stolen'],
    'pending',
  ) as Device['lifecycle_state']
  const approvalState = normalizeApiEnum(
    device.approvalState,
    ['approved', 'pending', 'rejected', 'revoked'],
    'pending',
  ) as Device['approval_state']
  const complianceState = normalizeApiEnum(
    device.complianceState,
    ['compliant', 'warning', 'noncompliant', 'unknown'],
    'unknown',
  ) as Device['compliance_state']
  const platform = normalizeApiEnum(device.platform, ['ios', 'android', 'windows'], 'unknown')
  const apiPlatform = platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : platform === 'windows' ? 'Windows' : null
  const osName = [device.manufacturer, device.model].filter(Boolean).join(' ').trim() || 'Not available'
  const os = {
    platform: (apiPlatform ?? 'Windows') as Device['OS']['platform'],
    name: osName,
    version: 'Not available',
    build: 'Not available',
  }
  const signalMap = new Map(device.lastUsedSignals.map((signal) => [signal.type, signal]))
  const createSignal = (type: string) => {
    const signal = signalMap.get(type)
    return {
      source: signal?.source?.trim() || 'Not available',
      observed_at: signal?.observedAt ?? null,
      freshness: normalizeApiEnum(signal?.freshness ?? 'unknown', ['fresh', 'stale', 'unknown'], 'unknown') as 'fresh' | 'stale' | 'unknown',
      last_used_at: signal?.lastUsedAt ?? null,
    }
  }
  const mdmSignal = createSignal('MdmLastSeen')
  if (!signalMap.has('MdmLastSeen') && device.lastMdmSyncAt) {
    mdmSignal.observed_at = device.lastMdmSyncAt
    mdmSignal.last_used_at = device.lastMdmSyncAt
  }
  const identifiers = device.identifiers.map((identifier) => {
    const knownTypes = ['serial', 'imei', 'mac', 'udid', 'imei2', 'hardware_id'] as const
    const type = normalizeApiEnum(identifier.type, knownTypes, 'hardware_id') as Identifier['type']
    return {
      id: identifier.id,
      type,
      value: identifier.maskedValue || 'Not available',
      source: identifier.source || 'Not available',
      first_seen: identifier.firstSeenAt,
      last_seen: identifier.lastSeenAt,
      current: identifier.isCurrent,
      confidence: normalizeApiEnum(identifier.confidence, ['high', 'medium', 'low'], 'low') as Device['identifiers'][number]['confidence'],
    }
  })
  const serial = identifiers.find((identifier) => identifier.type === 'serial')?.value ?? 'Not available'
  const imei = identifiers.find((identifier) => identifier.type === 'imei')?.value ?? 'Not available'
  const macs = identifiers.filter((identifier) => identifier.type === 'mac').map((identifier) => identifier.value)

  return {
    device_id: device.id,
    id: device.id,
    name: device.name || 'Not available',
    provider: device.provider || 'Not available',
    provider_device_id: device.providerDeviceId || 'Not available',
    tenant_id: tenantId,
    workspace_id: device.workspaceId || 'Not available',
    serial,
    imei,
    MACs: macs,
    mac_addresses: identifiers.filter((identifier) => identifier.type === 'mac'),
    OS: os,
    os,
    enrollment_mode: 'unknown',
    ownership: 'unknown',
    assigned_user: null,
    assigned_user_id: null,
    lifecycle_state: lifecycleState,
    approval_state: approvalState,
    compliance_state: complianceState,
    activity_class: 'Unknown',
    identifiers,
    last_used_mdm: mdmSignal,
    last_used_azure_ad: createSignal('EntraLastSignIn'),
    last_used_app_usage: createSignal('AppUsageLastSeen'),
    last_used_network: createSignal('NetworkLastSeen'),
    last_used_vpn: createSignal('VpnLastSeen'),
    last_used_wifi: createSignal('WifiLastSeen'),
    last_used_email: createSignal('EmailLastUsed'),
    last_used_manual: createSignal('ManualLastUsed'),
    last_used_signals: {},
    tags: [],
    updated_at: device.lastMdmSyncAt ?? 'Not available',
    created_at: 'Not available',
  }
}

export function DevicesPage() {
  const { tenantId, workspaceId, tenantName, workspaceName } = useScope()
  const { user, accessToken } = useAuth()
  const navigate = useNavigate()
  const canManageDevices = user?.role.permissions.includes('devices.manage') ?? false
  const canManageDestructiveActions = canManageDestructiveDeviceActions(user)
  const [params] = useSearchParams()
  const queryWorkspace = params.get('workspaceId')
  const availableWorkspaceIds = workspaces.filter((workspace) => workspace.tenantId === tenantId).map((workspace) => workspace.id)
  const effectiveWorkspace = queryWorkspace && availableWorkspaceIds.includes(queryWorkspace) ? queryWorkspace : workspaceId
  const activityParam = params.get('activity') ?? ''
  const [selected, setSelected] = useState<string[]>([])
  const [expandedDeviceId, setExpandedDeviceId] = useState<string | null>(null)
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null)
  const [action, setAction] = useState<DeviceAction | ''>('')
  const [actionDialog, setActionDialog] = useState<DeviceActionDialog | null>(null)
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [, setRevision] = useState(0)
  const [registrationOpen, setRegistrationOpen] = useState(false)
  const [registration, setRegistration] = useState<DeviceRegistrationDraft>(emptyDeviceRegistration)
  const [registrationErrors, setRegistrationErrors] = useState<DeviceRegistrationErrors>({})
  const [registrationError, setRegistrationError] = useState('')
  const [registrationNotice, setRegistrationNotice] = useState('')
  const [apiDevices, setApiDevices] = useState<Device[]>([])
  const [apiLoading, setApiLoading] = useState(!useMockData)
  const [apiError, setApiError] = useState<{ status?: number; message: string } | null>(null)
  const [search, setSearch] = useState('')
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('inventory')
  const [activityLoading, setActivityLoading] = useState(false)
  const [commandRequestOpen, setCommandRequestOpen] = useState(false)
  const sidePanelRef = useRef<HTMLElement | null>(null)
  const registrationPanelRef = useRef<HTMLElement | null>(null)
  const registrationTriggerRef = useRef<HTMLElement | null>(null)
  const panelReturnTargetRef = useRef<HTMLElement | null>(null)
  const [filters, setFilters] = useState({
    lifecycle: params.get('lifecycle') || 'all',
    approval: params.get('approval') || 'all',
    compliance: params.get('compliance') || 'all',
    platform: params.get('platform') || 'all',
    provider: 'all',
    ownership: 'all',
    assigned: 'all',
    activity: activityParam || 'all',
    applicationId: params.get('applicationId') || 'all',
    lastFrom: '',
    lastTo: '',
  })

  useEffect(() => {
    if (useMockData) return

    let cancelled = false
    getDevices({ page: 1, pageSize: 100, sortBy: 'name' })
      .then((page) => {
        if (cancelled) return
        setApiDevices(page.items.map((device) => mapApiDevice(device, tenantId)))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof ApiError && error.status === 401) {
          navigate('/login', { replace: true })
          return
        }
        if (error instanceof ApiError && error.status === 403) {
          setApiError({ status: 403, message: 'Your role does not have permission to view devices.' })
          return
        }
        setApiError({
          status: error instanceof ApiError ? error.status : undefined,
          message: error instanceof Error ? error.message : 'Could not load devices.',
        })
      })
      .finally(() => {
        if (!cancelled) setApiLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [accessToken, navigate, tenantId])

  const scoped = useMockData
    ? (queryWorkspace === 'all'
      ? deviceRecords.filter((device) => device.tenant_id === tenantId)
      : scopedDevices(deviceRecords, tenantId, effectiveWorkspace))
    : apiDevices
  const activeDevice = activeDeviceId ? scoped.find((device) => device.device_id === activeDeviceId) ?? null : null
  const activeDeviceSupportsRemoteCommands = Boolean(
    activeDevice && mdmProviders.find((provider) => provider.name === activeDevice.provider)?.capabilities.remote_commands,
  )
  const selectedDeviceName = selected.length === 1
    ? scoped.find((device) => device.device_id === selected[0])?.name
    : undefined
  const pendingApprovalCount = scoped.filter((device) => device.approval_state === 'pending').length
  const nonCompliantCount = scoped.filter((device) => device.compliance_state === 'noncompliant').length
  const platformCounts: Record<Device['OS']['platform'], number> = {
    iOS: scoped.filter((device) => device.OS.platform === 'iOS').length,
    Android: scoped.filter((device) => device.OS.platform === 'Android').length,
    Windows: scoped.filter((device) => device.OS.platform === 'Windows').length,
  }
  const trendStartAgeDays = params.get('trendStartAgeDays')
  const trendBucketSizeDays = params.get('trendBucketSizeDays')
  const trendBucket = trendStartAgeDays !== null && trendBucketSizeDays !== null
    ? { start: Number(trendStartAgeDays), size: Number(trendBucketSizeDays) }
    : null
  const filtered = scoped.filter((device) => {
      const lastActivity = device.last_used_app_usage.last_used_at
      const activityDate = lastActivity ? new Date(lastActivity) : null
      const searchText = `${device.name} ${device.device_id} ${device.provider_device_id} ${device.serial}`.toLowerCase()
      const matchesTrendBucket = !trendBucket || activityEvents.some((event) => {
        const ageDays = Math.floor((PAGE_REFERENCE_TIME - new Date(event.occurred_at).getTime()) / 86_400_000)
        return event.device_id === device.device_id &&
          event.tenant_id === tenantId &&
          (queryWorkspace === 'all' || event.workspace_id === effectiveWorkspace) &&
          (filters.applicationId === 'all' || event.application_id === filters.applicationId) &&
          ageDays >= trendBucket.start &&
          ageDays < trendBucket.start + trendBucket.size
      })
      return (filters.lifecycle === 'all' || device.lifecycle_state === filters.lifecycle) &&
        (filters.approval === 'all' || device.approval_state === filters.approval) &&
        (filters.compliance === 'all' || device.compliance_state === filters.compliance) &&
        (filters.platform === 'all' || device.OS.platform === filters.platform) &&
        (filters.provider === 'all' || device.provider === filters.provider) &&
        (filters.ownership === 'all' || device.ownership === filters.ownership) &&
        (filters.assigned === 'all' || device.assigned_user_id === filters.assigned) &&
        (filters.activity === 'all' || device.activity_class.toLowerCase() === filters.activity.toLowerCase()) &&
        (filters.applicationId === 'all' || trendBucket !== null || appUsage.some((usage) => usage.device_id === device.device_id && usage.application_id === filters.applicationId)) &&
        (!filters.lastFrom || Boolean(activityDate && activityDate >= new Date(`${filters.lastFrom}T00:00:00`))) &&
        (!filters.lastTo || Boolean(activityDate && activityDate <= new Date(`${filters.lastTo}T23:59:59`))) &&
        (!search || searchText.includes(search.toLowerCase())) &&
        matchesTrendBucket
    })
  const setFilter = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }))
  const toggleDevice = (deviceId: string) => setSelected((current) =>
    current.includes(deviceId) ? current.filter((id) => id !== deviceId) : [...current, deviceId],
  )
  const toggleAll = () => setSelected(selected.length === filtered.length ? [] : filtered.map((device) => device.device_id))
  const openDevicePanel = (deviceId: string, trigger: HTMLElement) => {
    const row = trigger.closest('tr')
    panelReturnTargetRef.current = row instanceof HTMLElement ? row : trigger
    setActiveDeviceId(deviceId)
  }
  const actionIsAllowed = (requestedAction: DeviceActionName) =>
    canManageDevices && (requestedAction !== 'Revoke' && requestedAction !== 'Retire' || canManageDestructiveActions)
  const openRegistration = (trigger: HTMLElement) => {
    if (!canManageDevices) return
    registrationTriggerRef.current = trigger
    setActiveDeviceId(null)
    setRegistration(emptyDeviceRegistration)
    setRegistrationErrors({})
    setRegistrationError('')
    setRegistrationNotice('')
    setRegistrationOpen(true)
  }
  function updateRegistrationField<K extends keyof DeviceRegistrationDraft>(
    field: K,
    value: DeviceRegistrationDraft[K],
  ) {
    setRegistration((current) => ({ ...current, [field]: value }))
    setRegistrationErrors((current) => ({ ...current, [field]: undefined }))
    setRegistrationError('')
  }
  const submitRegistration = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors: DeviceRegistrationErrors = {}
    if (!registration.name.trim()) errors.name = 'Enter a device name.'
    if (!registration.platform) errors.platform = 'Choose a platform.'
    if (!registration.osVersion.trim()) errors.osVersion = 'Enter an OS version.'
    if (!registration.serial.trim()) errors.serial = 'Enter a serial number.'
    if (!registration.reason.trim()) errors.reason = 'Enter a reason for registering this device.'
    setRegistrationErrors(errors)
    setRegistrationError('')
    if (Object.keys(errors).length) {
      document.getElementById(`device-registration-${Object.keys(errors)[0]}`)?.focus()
      return
    }
    if (!registration.platform) return

    try {
      addDeviceRecord({
        name: registration.name,
        platform: registration.platform,
        osVersion: registration.osVersion,
        serial: registration.serial,
        assignedUserId: registration.assignedUserId || null,
        ownership: registration.ownership,
        tenantId,
        workspaceId,
        reason: registration.reason,
      })
      setRevision((value) => value + 1)
      setRegistrationOpen(false)
      setRegistrationNotice('Device registered. Waiting for approval.')
    } catch (error) {
      setRegistrationError(error instanceof Error ? error.message : 'Could not register the device.')
    }
  }
  const requestDeviceAction = (requestedAction: Exclude<DeviceActionName, 'Command'>, deviceId: string, deviceName: string) => {
    if (!actionIsAllowed(requestedAction)) {
      setActionDialog({ type: 'denied', action: requestedAction, deviceName })
      return
    }
    setActionDialog({ type: 'confirm', action: requestedAction, deviceName, deviceIds: [deviceId] })
  }
  const requestCommandAction = (deviceId: string, deviceName: string) => {
    if (!actionIsAllowed('Command')) {
      setActionDialog({ type: 'denied', action: 'Command', deviceName })
      return
    }
    navigate(detailPath(deviceId, 'commands'))
  }
  const confirmRequestedAction = () => {
    if (!actionDialog || actionDialog.type !== 'confirm') return
    setSelected(actionDialog.deviceIds)
    setReason('')
    setConfirmed(false)
    setAction(actionDialog.action)
    setActionDialog(null)
  }

  useEffect(() => {
    if (activeDeviceId) {
      sidePanelRef.current?.focus()
      return
    }

    if (panelReturnTargetRef.current?.isConnected) panelReturnTargetRef.current.focus()
  }, [activeDeviceId])

  useEffect(() => {
    if (!activeDeviceId) return

    const handlePanelKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (actionDialog) {
          setActionDialog(null)
        } else if (action) {
          setAction('')
          setReason('')
          setConfirmed(false)
        } else {
          setActiveDeviceId(null)
        }
        return
      }

      if (event.key !== 'Tab' || action || actionDialog) return
      const panel = sidePanelRef.current
      if (!panel) return
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ))
      if (focusable.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handlePanelKeyDown)
    return () => document.removeEventListener('keydown', handlePanelKeyDown)
  }, [activeDeviceId, action, actionDialog])

  useEffect(() => {
    if (registrationOpen) {
      registrationPanelRef.current?.focus()
      return
    }
    if (registrationTriggerRef.current?.isConnected) registrationTriggerRef.current.focus()
  }, [registrationOpen])

  useEffect(() => {
    if (!registrationOpen) return

    const handleRegistrationKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setRegistrationOpen(false)
        return
      }
      if (event.key !== 'Tab') return

      const panel = registrationPanelRef.current
      if (!panel) return
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
      ))
      if (focusable.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleRegistrationKeyDown)
    return () => document.removeEventListener('keydown', handleRegistrationKeyDown)
  }, [registrationOpen])

  const confirmAction = () => {
    if (!action || !reason.trim() || !confirmed || !canManageDevices) return
    if ((action === 'Revoke' || action === 'Retire') && !canManageDestructiveActions) return
    const selectedDevices = deviceRecords.filter((device) =>
      selected.includes(device.device_id) &&
      device.tenant_id === tenantId &&
      (queryWorkspace === 'all' ? availableWorkspaceIds.includes(device.workspace_id) : device.workspace_id === effectiveWorkspace),
    )
    if (action === 'Export selected') {
      const rows = selectedDevices.map((device) => ({
        device_id: device.device_id,
        name: device.name,
        platform: device.OS.platform,
        workspace_id: device.workspace_id,
        ownership: device.ownership,
        approval: device.approval_state,
        compliance: device.compliance_state,
      }))
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'device-inventory.json'
      link.click()
      URL.revokeObjectURL(url)
      selectedDevices.forEach((device) => writeDeviceAudit({ device, action: 'report.export', reason, metadata: { format: 'JSON', device_id: device.device_id } }))
    } else {
      selectedDevices.forEach((device) => {
        const before = { lifecycle_state: device.lifecycle_state, approval_state: device.approval_state }
        if (action === 'Approve' && device.approval_state === 'pending') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, {
            approval_state: 'approved',
            ...(device.lifecycle_state === 'pending' ? { lifecycle_state: 'active' as const } : {}),
          })
          if (updated) writeDeviceAudit({ device: updated, action: 'device.approve', reason, before, after: { ...before, lifecycle_state: updated.lifecycle_state, approval_state: updated.approval_state } })
        } else if (action === 'Reject' && device.approval_state === 'pending') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { approval_state: 'rejected' })
          if (updated) writeDeviceAudit({ device: updated, action: 'device.reject', reason, before, after: { ...before, approval_state: updated.approval_state } })
        } else if (action === 'Suspend') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { lifecycle_state: 'suspended' })
          if (updated) writeDeviceAudit({ device: updated, action: selectedDevices.length > 1 ? 'device.bulk_suspend' : 'device.suspend', reason, before, after: { ...before, lifecycle_state: updated.lifecycle_state } })
        } else if (action === 'Revoke') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { approval_state: 'revoked' })
          if (updated) writeDeviceAudit({ device: updated, action: selectedDevices.length > 1 ? 'device.bulk_revoke' : 'device.revoke', reason, before, after: { ...before, approval_state: updated.approval_state } })
        } else if (action === 'Retire') {
          const updated = updateDeviceRecord(device.device_id, device.tenant_id, { lifecycle_state: 'retired' })
          if (updated) writeDeviceAudit({ device: updated, action: 'device.retire', reason, before, after: { ...before, lifecycle_state: updated.lifecycle_state } })
        }
      })
    }
    setSelected([])
    setAction('')
    setReason('')
    setConfirmed(false)
    setRevision((value) => value + 1)
  }

  const exportAllowed = canManageDevices
  const integrationUnavailable = mdmProviders.some((provider) =>
    provider.status !== 'connected' && scoped.some((device) => device.provider === provider.name),
  )
  const staleInventory = scoped.some((device) => device.last_used_mdm.freshness === 'stale')
  const assignedName = (id: string | null) => users.find((user) => user.id === id)?.name ?? 'Unassigned'
  const lifecycleOptions = ['active', 'pending', 'suspended', 'retired', 'quarantined', 'lost', 'stolen']
  const primaryFilterKeys: (keyof typeof filters)[] = ['lifecycle', 'approval', 'compliance']
  const filterDefinitions: { key: keyof typeof filters; label: string; options: string[] }[] = [
    { key: 'lifecycle', label: 'Lifecycle', options: lifecycleOptions },
    { key: 'approval', label: 'Approval', options: ['approved', 'pending', 'rejected', 'revoked'] },
    { key: 'compliance', label: 'Compliance', options: ['compliant', 'warning', 'noncompliant', 'unknown'] },
    { key: 'platform', label: 'Platform', options: ['iOS', 'Android', 'Windows'] },
    { key: 'provider', label: 'Provider', options: [...new Set(scoped.map((device) => device.provider))] },
    { key: 'ownership', label: 'Ownership', options: ['company', 'personal', 'shared', 'unknown'] },
    { key: 'assigned', label: 'Assigned user', options: users.map((person) => person.id) },
    { key: 'activity', label: 'Activity class', options: ['Active Today', 'Recently Active', 'Inactive', 'Dormant', 'Never Used', 'Unknown'] },
    { key: 'applicationId', label: 'Application', options: [...new Set(appUsage.map((usage) => usage.application_id))] },
  ]
  const renderFilter = ({ key, label, options }: (typeof filterDefinitions)[number]) => (
    <label key={key}>
      <span>{label}</span>
      <select value={filters[key]} onChange={(event) => setFilter(key, event.target.value)}>
        <option value="all">All</option>
        {options.map((option) => {
          const text = key === 'assigned'
            ? users.find((person) => person.id === option)?.name ?? option
            : key === 'applicationId'
              ? appUsage.find((usage) => usage.application_id === option)?.application_name ?? option
              : option
          return <option key={option} value={option}>{text}</option>
        })}
      </select>
    </label>
  )
  const detailPath = (deviceId: string, tab?: string) => {
    const device = deviceRecords.find((item) => item.device_id === deviceId)
    const params = new URLSearchParams()
    if (device) params.set('workspaceId', device.workspace_id)
    if (tab) params.set('tab', tab)
    return `/devices/${deviceId}?${params.toString()}`
  }

  const pageHeader = (
    <PageHeader
      title="Devices"
      subtitle={activeTab === 'inventory' ? 'See registered phones and laptops in one inventory' : undefined}
      extraActions={useMockData && activeTab === 'inventory' && canManageDevices && (
        <button className="primary-button" type="button" onClick={(event) => openRegistration(event.currentTarget)}>
          <Plus size={17} aria-hidden="true" />Register device
        </button>
      )}
      actionLabel={useMockData
        ? (activeTab === 'activity' ? 'Refresh activity' : canManageDevices ? activeTab === 'inventory' ? 'Export selected' : 'New command' : undefined)
        : undefined}
      actionIcon={useMockData && activeTab === 'inventory' ? <Download size={17} aria-hidden="true" /> : undefined}
      actionDisabled={useMockData && (activeTab === 'inventory' ? (!selected.length || !exportAllowed) : activeTab === 'commands' && !canManageDevices)}
      actionTitle={activeTab === 'inventory' && !selected.length ? 'Select at least one device to enable export' : activeTab !== 'activity' && !canManageDevices ? 'Your role cannot do this' : undefined}
      onAction={() => {
        if (activeTab === 'inventory') setAction('Export selected')
        else if (activeTab === 'activity') {
          setActivityLoading(true)
          window.setTimeout(() => setActivityLoading(false), 350)
        }
        else if (canManageDevices) setCommandRequestOpen(true)
      }}
    />
  )
  const pageTabs = (
    <Tabs
      tabs={useMockData
        ? [
          { id: 'inventory', label: 'Inventory' },
          { id: 'activity', label: 'Activity tracking' },
          { id: 'commands', label: 'Remote commands' },
        ]
        : [{ id: 'inventory', label: 'Inventory' }]}
      activeTab={activeTab}
      onChange={setActiveTab}
    />
  )

  return (
    <div className={`devices-page${activeTab === 'inventory' ? ' devices-inventory-page' : ''}`}>
      {activeTab === 'inventory'
        ? <div className="device-inventory-header">{pageHeader}<div className="device-header-tabs">{pageTabs}</div></div>
        : <>{pageHeader}{pageTabs}</>}
      {registrationNotice && <p className="device-registration-success" role="status">{registrationNotice}</p>}
      {!useMockData && apiLoading && <div className="content-card" role="status" aria-live="polite"><p>Loading devices…</p></div>}
      {!useMockData && apiError && <div className="content-card error-state" role={apiError.status === 403 ? 'alert' : 'alert'}>
        <strong>{apiError.status === 403 ? 'Insufficient permission' : 'Could not load devices'}</strong>
        <p>{apiError.message}</p>
      </div>}
      {activeTab === 'inventory' && <section className="device-overview" aria-label="Device inventory summary">
        <div className="device-overview-primary">
          <div className="device-overview-eyebrow">
            <span className="device-overview-label">Workspace posture</span>
            {staleInventory && <span className="device-overview-warning"><ShieldAlert size={15} aria-hidden="true" />Partial inventory warning: some provider data is stale</span>}
          </div>
          <div className="device-overview-primary-count">
            <strong>{scoped.length}</strong>
            <span>Devices in scope across iOS, Android &amp; Windows</span>
          </div>
          <div
            className="device-platform-distribution"
            role="img"
            aria-label={`Platforms in scope: iOS ${platformCounts.iOS}, Android ${platformCounts.Android}, Windows ${platformCounts.Windows}`}
          >
            {(['iOS', 'Android', 'Windows'] as const).map((platform) => (
              <span
                key={platform}
                className={`device-platform-segment device-platform-segment-${platform.toLowerCase()}`}
                title={`${platform}: ${platformCounts[platform]}`}
                style={{ width: `${scoped.length ? (platformCounts[platform] / scoped.length) * 100 : 0}%` }}
              />
            ))}
          </div>
        </div>
        <div className="device-overview-summary">
          <article className="device-overview-card device-overview-pending">
            <div className="device-overview-copy"><small>Pending approval</small><strong>{pendingApprovalCount}</strong></div>
            <button type="button" className="device-overview-chip device-overview-review" onClick={() => setFilter('approval', 'pending')}>Review</button>
          </article>
          <article className="device-overview-card device-overview-risk">
            <div className="device-overview-copy"><small>Non-compliant</small><strong>{nonCompliantCount}</strong></div>
          </article>
        </div>
      </section>}
      {activeTab === 'inventory' && <>
      <p className="device-inventory-explainer"><Info size={17} aria-hidden="true" /><span>See registered phones and laptops in one inventory, linked with the user and device IDs available in each record. This demo uses mock data; live device enrollment and automatic identity matching are not connected.</span></p>
      {queryWorkspace === 'all' && <p className="scope-note">Showing all workspaces in the active tenant. The selected tenant remains unchanged.</p>}
      {integrationUnavailable && <div className="error-state" role="alert">Provider integration unavailable. Inventory may be incomplete; check provider settings before taking action.</div>}
      <div className="filter-toolbar">
        <div className="device-platform-filters" role="group" aria-label="Filter by platform">
          <button type="button" className={`device-platform-filter${filters.platform === 'all' ? ' active' : ''}`} aria-pressed={filters.platform === 'all'} onClick={() => setFilter('platform', 'all')}>All platforms</button>
          {filterDefinitions.filter(({ key }) => key === 'platform').flatMap(({ options }) => options).map((platform) => (
            <button
              key={platform}
              type="button"
              className={`device-platform-filter${filters.platform === platform ? ' active' : ''}`}
              aria-pressed={filters.platform === platform}
              onClick={() => setFilter('platform', platform)}
            >
              {platform}
            </button>
          ))}
        </div>
        <label className="device-search">
          <span className="sr-only">Search devices</span>
          <span className="device-search-field"><Search size={17} aria-hidden="true" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search devices" /></span>
        </label>
        <div className="device-main-filters" aria-label="Main device filters">
          {filterDefinitions.filter(({ key }) => primaryFilterKeys.includes(key)).map(renderFilter)}
          <button type="button" className="more-filters-button" aria-expanded={moreFiltersOpen} aria-controls="device-more-filters" onClick={() => setMoreFiltersOpen(true)}>
            <SlidersHorizontal size={17} aria-hidden="true" />More filters
          </button>
        </div>
        <button type="button" className="device-reset-button" onClick={() => setFilters({
          lifecycle: 'all', approval: 'all', compliance: 'all', platform: 'all', provider: 'all',
          ownership: 'all', assigned: 'all', activity: 'all', applicationId: 'all', lastFrom: '', lastTo: '',
        })}>Reset</button>
      </div>
      {moreFiltersOpen && <div className="filters-drawer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setMoreFiltersOpen(false)}>
        <aside className="filters-drawer" id="device-more-filters" role="dialog" aria-modal="true" aria-labelledby="more-filters-title">
          <div className="filters-drawer-heading">
            <div><h2 id="more-filters-title">More filters</h2><p>Refine the inventory by provider, assignment, activity, and date.</p></div>
            <button type="button" className="icon-button" aria-label="Close filters" onClick={() => setMoreFiltersOpen(false)}><X size={19} /></button>
          </div>
          <div className="filters-drawer-fields">
            {filterDefinitions.filter(({ key }) => !primaryFilterKeys.includes(key) && key !== 'platform').map(renderFilter)}
            <label><span>Last activity from</span><input type="date" value={filters.lastFrom} onChange={(event) => setFilter('lastFrom', event.target.value)} /></label>
            <label><span>Last activity to</span><input type="date" value={filters.lastTo} onChange={(event) => setFilter('lastTo', event.target.value)} /></label>
          </div>
          <div className="filters-drawer-actions">
            <button type="button" className="primary-button" onClick={() => setMoreFiltersOpen(false)}>Show {filtered.length} devices</button>
          </div>
        </aside>
      </div>}

      <div className="device-list-header">
        <label className="device-select-all">
          <input type="checkbox" checked={selected.length === filtered.length && filtered.length > 0} onChange={toggleAll} aria-label="Select all filtered devices" />
          <span>SELECT ALL VISIBLE ENDPOINTS</span>
        </label>
        <span className="device-result-count">Showing {filtered.length} of {scoped.length} devices</span>
      </div>

      {useMockData && selected.length > 0 && canManageDevices && <div className="bulk-bar">
        <strong>{selected.length} selected</strong>
        <button type="button" disabled={!canManageDevices} title={!canManageDevices ? 'Your role cannot do this' : undefined} onClick={() => setAction('Suspend')}>Suspend</button>
        {canManageDestructiveActions && <>
          <button type="button" onClick={() => setAction('Revoke')}>Revoke</button>
          <button type="button" onClick={() => setAction('Retire')}>Retire</button>
        </>}
        <button type="button" disabled={!exportAllowed} title={!exportAllowed ? 'Your role cannot do this' : undefined} onClick={() => setAction('Export selected')}>Export selected</button>
      </div>}

      {!useMockData && apiLoading ? null : !useMockData && apiError ? null : filtered.length === 0 ? <div className="content-card"><EmptyState title="No devices found" description={useMockData ? 'No devices match these filters. Change or clear the filters and try again.' : 'No devices are available in the active tenant and workspace scope.'} /></div> : (
        <div className="table-card device-table-scroll" role="region" aria-label="Device inventory table" tabIndex={0}>
          <table className="device-inventory-table">
            <thead><tr>
              <th><span className="sr-only">Selection</span></th>
              <th>Device name</th><th className="device-lifecycle-column">Lifecycle</th><th className="device-optional optional-platform">Platform / model</th><th className="device-optional optional-assigned">Assigned user</th><th className="device-optional optional-workspace">Workspace</th><th className="device-optional optional-ownership">Ownership</th><th>Approval</th><th>Compliance</th><th className="device-optional optional-mdm">MDM sync age</th><th className="device-optional optional-activity">Last PWA activity</th><th className="device-optional optional-ip">Last observed IP</th><th className="device-actions-column">Actions</th>
            </tr></thead>
            <tbody>{filtered.map((device) => {
              const workspace = workspaces.find((item) => item.id === device.workspace_id)
              const assignedUser = users.find((person) => person.id === device.assigned_user_id)
              const assignedInitials = assignedUser?.name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase()
              const syncAt = device.last_used_mdm.observed_at
              const syncAge = syncAt ? `${Math.max(0, Math.floor((PAGE_REFERENCE_TIME - new Date(syncAt).getTime()) / 86_400_000))} days` : 'Not available'
              return (
                <Fragment key={device.device_id}>
                <tr
                  key={device.device_id}
                  className="device-inventory-row"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-expanded={activeDeviceId === device.device_id}
                  onClick={(event) => {
                    if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea')) return
                    openDevicePanel(device.device_id, event.currentTarget)
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
                    event.preventDefault()
                    openDevicePanel(device.device_id, event.currentTarget)
                  }}
                >
                  <td><input type="checkbox" checked={selected.includes(device.device_id)} onChange={() => toggleDevice(device.device_id)} aria-label={`Select ${device.name}`} /></td>
                  <td className="device-name-cell">
                    <span className="device-name-line">
                      <PlatformIcon platform={device.OS.platform} />
                      <span className="device-name-copy">
                        <span className="device-name-heading"><span className="device-link">{device.name}</span><DeviceStatusBadge device={device} /></span>
                        <small className="table-subtext">{device.device_id} · {device.OS.name} {device.OS.version}</small>
                      </span>
                    </span>
                    <button type="button" className="device-more-toggle" aria-expanded={expandedDeviceId === device.device_id} aria-controls={`more-${device.device_id}`} onClick={() => setExpandedDeviceId((current) => current === device.device_id ? null : device.device_id)}>{expandedDeviceId === device.device_id ? 'Hide details' : 'More details'}</button>
                  </td>
                  <td className={`device-lifecycle-column device-lifecycle-${device.lifecycle_state}`}><StateBadge value={device.lifecycle_state} /></td>
                  <td className="device-optional optional-platform">{device.OS.name} {device.OS.version}<small className="table-subtext">{device.OS.platform} · build {device.OS.build}</small></td>
                  <td className="device-optional optional-assigned">
                    {assignedUser ? <span className="device-assignee"><span className="device-assignee-avatar" aria-hidden="true">{assignedInitials}</span><span>{assignedUser.name}</span></span> : <span className="device-assignee-unassigned">Unassigned</span>}
                  </td>
                  <td className="device-optional optional-workspace">{workspace?.name ?? 'Unknown workspace'}</td>
                  <td className="device-optional optional-ownership">{device.ownership}</td>
                  <td><StateBadge value={device.approval_state} /></td>
                  <td><StateBadge value={device.compliance_state} /></td>
                  <td className="device-optional optional-mdm">{syncAge}<small className="table-subtext">Source: {device.last_used_mdm.source} · {device.last_used_mdm.freshness}</small></td>
                  <td className="device-optional optional-activity">{formatAdminTime(device.last_used_app_usage.last_used_at)}<small className="table-subtext">Source: {device.last_used_app_usage.source} · {device.last_used_app_usage.freshness}</small></td>
                  <td className="device-optional optional-ip" title="IP data is permission-controlled and not included in this mock inventory">Not available</td>
                  <td className="row-actions">
                    <div className="row-actions-inner">
                      <button className="device-action-button device-action-details" type="button" title="View device details" onClick={(event) => {
                        event.stopPropagation()
                        openDevicePanel(device.device_id, event.currentTarget)
                      }}>
                        <Eye className="device-action-icon" aria-hidden="true" />
                        Details
                      </button>
                      {useMockData && device.approval_state === 'pending' && (
                        <button className={`device-action-button device-action-approve${actionIsAllowed('Approve') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Approve') ? 'Approve this device' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Approve', device.device_id, device.name)}>
                          <Check className="device-action-icon" aria-hidden="true" />
                          Approve
                          {!actionIsAllowed('Approve') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {expandedDeviceId === device.device_id && <tr className="device-more-row" id={`more-${device.device_id}`} key={`more-${device.device_id}`}>
                  <td colSpan={13}><div className="device-more-grid">
                    <div><strong>Platform / model</strong><span>{device.OS.name} {device.OS.version} · {device.OS.platform} · build {device.OS.build}</span></div>
                    <div><strong>Assigned user</strong><span>{assignedName(device.assigned_user_id)}</span></div>
                    <div><strong>Workspace / ownership</strong><span>{workspace?.name ?? 'Unknown workspace'} · {device.ownership}</span></div>
                    <div><strong>MDM sync age</strong><span>{syncAge} · {device.last_used_mdm.source} · {device.last_used_mdm.freshness}</span></div>
                    <div><strong>Last PWA activity</strong><span>{formatAdminTime(device.last_used_app_usage.last_used_at)} · {device.last_used_app_usage.source} · {device.last_used_app_usage.freshness}</span></div>
                    <div><strong>Last observed IP</strong><span>Not available</span></div>
                    {useMockData && <Link to={detailPath(device.device_id)}>Open device details</Link>}
                  </div></td>
                </tr>}
                </Fragment>
              )
            })}</tbody>
          </table>
        </div>
      )}

      {registrationOpen && <>
        <div
          className="device-panel-backdrop"
          aria-hidden="true"
          onMouseDown={(event) => event.currentTarget === event.target && setRegistrationOpen(false)}
        />
        <aside
          ref={registrationPanelRef}
          className="device-side-panel device-registration-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="device-registration-title"
          tabIndex={-1}
        >
          <header className="device-side-panel-header">
            <div className="device-side-panel-heading">
              <span>Manual enrollment</span>
              <h2 id="device-registration-title">Register device</h2>
            </div>
            <button type="button" className="device-panel-close" aria-label="Close device registration" onClick={() => setRegistrationOpen(false)}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <form className="device-registration-form" noValidate onSubmit={submitRegistration}>
            <p className="device-registration-scope">Active scope: {tenantName} · {workspaceName}</p>
            <label className="device-registration-field" htmlFor="device-registration-name">
              <span>Device name</span>
              <input
                id="device-registration-name"
                value={registration.name}
                onChange={(event) => updateRegistrationField('name', event.currentTarget.value)}
                aria-invalid={Boolean(registrationErrors.name)}
                aria-describedby={registrationErrors.name ? 'device-registration-name-error' : undefined}
                required
              />
              {registrationErrors.name && <small id="device-registration-name-error" className="device-registration-field-error" role="alert">{registrationErrors.name}</small>}
            </label>
            <label className="device-registration-field" htmlFor="device-registration-platform">
              <span>Platform</span>
              <select
                id="device-registration-platform"
                value={registration.platform}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  if (value === '' || value === 'iOS' || value === 'Android' || value === 'Windows') {
                    updateRegistrationField('platform', value)
                  }
                }}
                aria-invalid={Boolean(registrationErrors.platform)}
                aria-describedby={registrationErrors.platform ? 'device-registration-platform-error' : undefined}
                required
              >
                <option value="">Choose a platform</option>
                <option value="iOS">iOS</option>
                <option value="Android">Android</option>
                <option value="Windows">Windows</option>
              </select>
              {registrationErrors.platform && <small id="device-registration-platform-error" className="device-registration-field-error" role="alert">{registrationErrors.platform}</small>}
            </label>
            <label className="device-registration-field" htmlFor="device-registration-osVersion">
              <span>OS version</span>
              <input
                id="device-registration-osVersion"
                value={registration.osVersion}
                onChange={(event) => updateRegistrationField('osVersion', event.currentTarget.value)}
                aria-invalid={Boolean(registrationErrors.osVersion)}
                aria-describedby={registrationErrors.osVersion ? 'device-registration-osVersion-error' : undefined}
                required
              />
              {registrationErrors.osVersion && <small id="device-registration-osVersion-error" className="device-registration-field-error" role="alert">{registrationErrors.osVersion}</small>}
            </label>
            <label className="device-registration-field" htmlFor="device-registration-serial">
              <span>Serial number</span>
              <input
                id="device-registration-serial"
                autoComplete="off"
                value={registration.serial}
                onChange={(event) => updateRegistrationField('serial', event.currentTarget.value)}
                aria-invalid={Boolean(registrationErrors.serial)}
                aria-describedby={registrationErrors.serial ? 'device-registration-serial-error' : undefined}
                required
              />
              {registrationErrors.serial && <small id="device-registration-serial-error" className="device-registration-field-error" role="alert">{registrationErrors.serial}</small>}
            </label>
            <label className="device-registration-field" htmlFor="device-registration-assignedUser">
              <span>Assigned user</span>
              <select
                id="device-registration-assignedUser"
                value={registration.assignedUserId}
                onChange={(event) => updateRegistrationField('assignedUserId', event.currentTarget.value)}
              >
                <option value="">Unassigned</option>
                {users.filter((person) => person.tenant_id === tenantId && person.status === 'active').map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
            </label>
            <label className="device-registration-field" htmlFor="device-registration-ownership">
              <span>Ownership</span>
              <select
                id="device-registration-ownership"
                value={registration.ownership}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  if (value === 'company' || value === 'personal' || value === 'shared') {
                    updateRegistrationField('ownership', value)
                  }
                }}
              >
                <option value="company">Corporate</option>
                <option value="personal">BYOD</option>
                <option value="shared">Shared</option>
              </select>
            </label>
            <label className="device-registration-field" htmlFor="device-registration-reason">
              <span>Reason</span>
              <textarea
                id="device-registration-reason"
                value={registration.reason}
                onChange={(event) => updateRegistrationField('reason', event.currentTarget.value)}
                aria-invalid={Boolean(registrationErrors.reason)}
                aria-describedby={registrationErrors.reason ? 'device-registration-reason-error' : undefined}
                required
              />
              {registrationErrors.reason && <small id="device-registration-reason-error" className="device-registration-field-error" role="alert">{registrationErrors.reason}</small>}
            </label>
            {registrationError && <p className="device-registration-field-error" role="alert">{registrationError}</p>}
            <p className="device-registration-demo-note">Demo only. Real enrollment needs the MDM connection.</p>
            <div className="device-registration-actions">
              <button type="button" onClick={() => setRegistrationOpen(false)}>Cancel</button>
              <button className="primary-button" type="submit" disabled={!canManageDevices}>Save</button>
            </div>
          </form>
        </aside>
      </>}

      {activeDevice && <>
        <div className="device-panel-backdrop" aria-hidden="true" onMouseDown={() => setActiveDeviceId(null)} />
        <aside
          ref={sidePanelRef}
          className="device-side-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="device-panel-title"
          tabIndex={-1}
        >
          <header className="device-side-panel-header">
            <div className="device-side-panel-heading">
              <span>Device details</span>
              <h2 id="device-panel-title">{activeDevice.name}</h2>
              <DeviceStatusBadge device={activeDevice} />
            </div>
            <button type="button" className="device-panel-close" aria-label="Close device details" onClick={() => setActiveDeviceId(null)}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <section className="device-panel-quick-info" aria-label="Quick information">
            <h3>Quick info</h3>
            <div className="device-quick-info-grid">
              <article>
                <UserRound size={17} aria-hidden="true" />
                <div><span>Owner</span><strong>{assignedName(activeDevice.assigned_user_id)}</strong></div>
              </article>
              <article>
                <MonitorSmartphone size={17} aria-hidden="true" />
                <div><span>Platform</span><strong>{activeDevice.OS.platform}</strong></div>
              </article>
              <article className="device-quick-info-last-seen">
                <Clock3 size={17} aria-hidden="true" />
                <div>
                  <span>Last seen</span>
                  <strong>{formatAdminTime(activeDevice.last_used_mdm.observed_at)}</strong>
                  <small>Source: {activeDevice.last_used_mdm.source} · {activeDevice.last_used_mdm.freshness}</small>
                </div>
              </article>
            </div>
          </section>

          {useMockData && <div className="device-panel-actions">
            {(activeDevice.approval_state === 'pending' || activeDeviceSupportsRemoteCommands) && <section className="device-panel-action-group">
              <h3>Safe</h3>
              {activeDevice.approval_state === 'pending' && <>
                <div className="device-panel-action">
                  <button className={`device-action-button device-action-approve${actionIsAllowed('Approve') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Approve') ? 'Approve this device' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Approve', activeDevice.device_id, activeDevice.name)}>
                    <Check size={15} aria-hidden="true" />Approve
                    {!actionIsAllowed('Approve') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                  </button>
                  <p>{panelActionDescriptions.approve}</p>
                </div>
                <div className="device-panel-action">
                  <button className={`device-action-button device-action-reject${actionIsAllowed('Reject') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Reject') ? 'Reject request' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Reject', activeDevice.device_id, activeDevice.name)}>
                    <X size={15} aria-hidden="true" />Reject
                    {!actionIsAllowed('Reject') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                  </button>
                  <p>{panelActionDescriptions.reject}</p>
                </div>
              </>}
              {activeDeviceSupportsRemoteCommands && <div className="device-panel-action">
                <button className={`device-action-button device-action-command${actionIsAllowed('Command') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Command') ? 'Send a remote command' : 'Your role cannot do this'} onClick={() => requestCommandAction(activeDevice.device_id, activeDevice.name)}>
                  <Terminal size={15} aria-hidden="true" />Send command
                  {!actionIsAllowed('Command') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                </button>
                <p>{panelActionDescriptions.command}</p>
              </div>}
            </section>}

            <section className="device-panel-action-group">
              <h3>Caution</h3>
              <div className="device-panel-action">
                <button className={`device-action-button device-action-suspend${actionIsAllowed('Suspend') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Suspend') ? 'Temporarily block access' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Suspend', activeDevice.device_id, activeDevice.name)}>
                  <Pause size={15} aria-hidden="true" />Suspend
                  {!actionIsAllowed('Suspend') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                </button>
                <p>{panelActionDescriptions.suspend}</p>
              </div>
            </section>

            <section className="device-panel-action-group device-panel-danger-zone">
              <h3>Danger zone</h3>
              <div className="device-panel-action">
                <button className={`device-action-button device-action-danger${actionIsAllowed('Revoke') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Revoke') ? 'Permanently remove access' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Revoke', activeDevice.device_id, activeDevice.name)}>
                  <ShieldOff size={15} aria-hidden="true" />Revoke
                  {!actionIsAllowed('Revoke') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                </button>
                <p>{panelActionDescriptions.revoke}</p>
              </div>
              {activeDevice.lifecycle_state !== 'retired' && <div className="device-panel-action">
                <button className={`device-action-button device-action-danger${actionIsAllowed('Retire') ? '' : ' device-action-locked'}`} type="button" title={actionIsAllowed('Retire') ? 'Retire device' : 'Your role cannot do this'} onClick={() => requestDeviceAction('Retire', activeDevice.device_id, activeDevice.name)}>
                  <Archive size={15} aria-hidden="true" />Retire
                  {!actionIsAllowed('Retire') && <LockKeyhole className="device-action-lock" aria-hidden="true" />}
                </button>
                <p>{panelActionDescriptions.retire}</p>
              </div>}
            </section>
          </div>}
        </aside>
      </>}

      {actionDialog && <div
        className="modal-backdrop device-feedback-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => event.target === event.currentTarget && setActionDialog(null)}
      >
        <div
          className="modal device-feedback-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="device-feedback-title"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setActionDialog(null)
            } else if (event.key === 'Tab') {
              const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
              const first = buttons[0]
              const last = buttons[buttons.length - 1]
              if (!first || !last) return
              if (first === last) {
                event.preventDefault()
              } else if (event.shiftKey && document.activeElement === first) {
                event.preventDefault()
                last.focus()
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault()
                first.focus()
              }
            }
          }}
        >
          {actionDialog.type === 'denied' ? <>
            <h2 id="device-feedback-title">Action not allowed</h2>
            <p>Your role ({user?.role.name ?? 'Unknown role'}) cannot {actionPermissionVerbs[actionDialog.action]} devices. Please contact your administrator.</p>
            <div className="modal-actions"><button type="button" autoFocus onClick={() => setActionDialog(null)}>OK</button></div>
          </> : <>
            <h2 id="device-feedback-title">Confirm {actionDialog.action.toLowerCase()}</h2>
            <p>{getDeviceActionConfirmation(actionDialog.action, actionDialog.deviceName)}</p>
            <div className="modal-actions">
              <button type="button" autoFocus onClick={() => setActionDialog(null)}>Cancel</button>
              <button
                className={`device-action-confirm-button device-action-confirm-${actionDialog.action.toLowerCase()}`}
                type="button"
                onClick={confirmRequestedAction}
              >
                Confirm
              </button>
            </div>
          </>}
        </div>
      </div>}

      {action && <div className="modal-backdrop device-action-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setAction('')}>
        <div className="modal device-action-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="device-action-title">
          <h2 id="device-action-title">{action}</h2>
          <p>{action === 'Export selected'
            ? `Export ${selected.length} selected devices.`
            : ['Reject', 'Suspend', 'Revoke', 'Retire'].includes(action) && selectedDeviceName
              ? `Are you sure you want to ${action.toLowerCase()} ${selectedDeviceName}?`
              : `${actionDescriptions[action]} This applies to ${selected.length} selected device${selected.length === 1 ? '' : 's'}.`}</p>
          <label><span>Reason</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} required /></label>
          <label className="confirm-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm this action.</label>
          <div className="modal-actions">
            <button type="button" onClick={() => { setAction(''); setReason(''); setConfirmed(false) }}>Cancel</button>
            <button className="primary-button" type="button" disabled={!canManageDevices || ((action === 'Revoke' || action === 'Retire') && !canManageDestructiveActions) || !reason.trim() || !confirmed || !selected.length || (action === 'Export selected' && !exportAllowed)} onClick={confirmAction}>Confirm</button>
          </div>
        </div>
      </div>}
      </>}
      {useMockData && activeTab === 'activity' && <ActivityTrackingTab loading={activityLoading} />}
      {useMockData && activeTab === 'commands' && <RemoteCommandsTab requestOpen={commandRequestOpen} onCloseRequest={() => setCommandRequestOpen(false)} />}
    </div>
  )
}
