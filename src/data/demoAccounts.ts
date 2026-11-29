import { adminUser } from './mockData'
import type { Role, User } from '../types'

export type DemoAccount = {
  email: string
  password: string
  user: User
}

export type DemoIdentity = {
  email: string
  user: User
}

const approverRole: Role = {
  id: 'role-demo-approver',
  name: 'Device Approver',
  responsibilities: 'Review and decide device approval requests.',
  scope_description: 'Tenant / assigned workspaces',
  permissions: ['devices.read', 'devices.manage', 'audit.read'],
}

const auditorRole: Role = {
  id: 'role-demo-auditor',
  name: 'Auditor (read-only)',
  responsibilities: 'Review device and audit records without making changes.',
  scope_description: 'Tenant / assigned workspaces',
  permissions: ['devices.read', 'audit.read', 'reports.create'],
}

const readOnlyDemoRole: Role = {
  id: 'role-demo-read-only',
  name: 'Read-only Demo User',
  responsibilities: 'View device and audit records.',
  scope_description: 'Tenant / assigned workspaces',
  permissions: ['devices.read', 'audit.read'],
}

export const demoAccounts: DemoAccount[] = [
  {
    email: 'admin@acme.com',
    password: 'Admin@123',
    user: { ...adminUser, email: 'admin@acme.com' },
  },
  {
    email: 'approver@acme.com',
    password: 'Approver@123',
    user: {
      id: 'demo-approver',
      name: 'Jordan Taylor',
      email: 'approver@acme.com',
      role_id: approverRole.id,
      role: approverRole,
      tenant_id: adminUser.tenant_id,
      workspace_id: adminUser.workspace_id,
      status: 'active',
    },
  },
  {
    email: 'auditor@acme.com',
    password: 'Auditor@123',
    user: {
      id: 'demo-auditor',
      name: 'Riley Chen',
      email: 'auditor@acme.com',
      role_id: auditorRole.id,
      role: auditorRole,
      tenant_id: adminUser.tenant_id,
      workspace_id: adminUser.workspace_id,
      status: 'active',
    },
  },
]

export function createDemoIdentity(email: string): DemoIdentity {
  const normalizedEmail = email.trim().toLowerCase()
  return {
    email: normalizedEmail,
    user: {
      id: `demo-user-${normalizedEmail}`,
      name: normalizedEmail,
      email: normalizedEmail,
      role_id: readOnlyDemoRole.id,
      role: readOnlyDemoRole,
      tenant_id: adminUser.tenant_id,
      workspace_id: adminUser.workspace_id,
      status: 'active',
    },
  }
}
