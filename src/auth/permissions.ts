import type { User } from '../types'

export function canManageDestructiveDeviceActions(user: User | null | undefined) {
  if (!user) return false
  return user.role.permissions.includes('devices.destructive') ||
    (!user.admin_access_level && user.role.permissions.includes('devices.manage'))
}
