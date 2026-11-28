import { useOutletContext } from 'react-router-dom'
import { mdmProviders } from '../data/mockData'
import type { Device, RemoteCommand } from '../types'

export type ScopeContext = {
  tenantId: string
  workspaceId: string
  tenantName: string
  workspaceName: string
}

export const ADMIN_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const PAGE_REFERENCE_TIME = Date.now()

export function useScope() {
  return useOutletContext<ScopeContext>()
}

export function formatAdminTime(value: string | null | undefined, options?: Intl.DateTimeFormatOptions) {
  if (!value) return 'Not available'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: ADMIN_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
    ...options,
  }).format(date)
}

export function scopedDevices(devices: Device[], tenantId: string, workspaceId: string) {
  return devices.filter((device) => device.tenant_id === tenantId && device.workspace_id === workspaceId)
}

export function supportedCommandsForDevice(device: Device | undefined | null): RemoteCommand['command'][] {
  if (!device || !device.provider_device_id || device.lifecycle_state === 'retired') return []
  const provider = mdmProviders.find((item) => item.name === device.provider)
  if (!provider || provider.status !== 'connected' || !provider.capabilities.remote_commands) return []
  const enrollmentCommands = provider.capabilities.supported_commands_by_enrollment_mode?.[device.enrollment_mode] ?? []
  return (provider.capabilities.supported_commands ?? []).filter((command) => enrollmentCommands.includes(command))
}

export function statusTone(status: string): 'good' | 'pending' | 'blocked' {
  if (['approved', 'compliant', 'active', 'connected', 'success', 'completed', 'fresh'].includes(status.toLowerCase())) return 'good'
  if (['pending', 'warning', 'unknown', 'stale', 'acknowledged'].includes(status.toLowerCase())) return 'pending'
  return 'blocked'
}
