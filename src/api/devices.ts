import { apiRequest } from './client'

export type ApiLastUsedSignal = {
  type: string
  lastUsedAt: string | null
  observedAt: string | null
  source: string
  freshness: string
}

export type ApiDeviceIdentifier = {
  id: string
  type: string
  maskedValue: string
  source: string
  confidence: string
  isCurrent: boolean
  firstSeenAt: string
  lastSeenAt: string
}

export type ApiDevice = {
  id: string
  workspaceId: string | null
  provider: string
  providerDeviceId: string
  name: string
  platform: string
  manufacturer: string | null
  model: string | null
  lifecycleState: string
  approvalState: string
  complianceState: string
  lastMdmSyncAt: string | null
  lastUsedSignals: ApiLastUsedSignal[]
  identifiers: ApiDeviceIdentifier[]
}

export type ApiDevicePage = {
  total: number
  page: number
  pageSize: number
  items: ApiDevice[]
}

export type GetDevicesParams = {
  search?: string
  page?: number
  pageSize?: number
  sortBy?: 'name' | 'platform' | 'updatedAt' | 'approvalState'
  descending?: boolean
}

export async function getDevices(params: GetDevicesParams = {}): Promise<ApiDevicePage> {
  const searchParams = new URLSearchParams()
  if (params.search) searchParams.set('search', params.search)
  if (params.page !== undefined) searchParams.set('page', String(params.page))
  if (params.pageSize !== undefined) searchParams.set('pageSize', String(params.pageSize))
  if (params.sortBy) searchParams.set('sortBy', params.sortBy)
  if (params.descending !== undefined) searchParams.set('descending', String(params.descending))

  const query = searchParams.toString()
  return apiRequest<ApiDevicePage>(`/api/v1/admin/devices${query ? `?${query}` : ''}`)
}
