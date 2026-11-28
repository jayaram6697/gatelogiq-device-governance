import type { AdminUser, Tenant, Workspace } from '../types'

export const tenants: Tenant[] = [
  { id: 'acme', name: 'Acme Group' },
  { id: 'northstar', name: 'Northstar Ltd' },
]

export const workspaces: Workspace[] = [
  { id: 'hq', tenantId: 'acme', name: 'Head office' },
  { id: 'ops', tenantId: 'acme', name: 'Operations' },
  { id: 'uk', tenantId: 'northstar', name: 'UK office' },
]

export const adminUser: AdminUser = {
  name: 'Alex Morgan',
  role: 'Administrator',
}

export const unreadAlertCount = 3
