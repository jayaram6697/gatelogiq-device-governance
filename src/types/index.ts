export type Tenant = {
  id: string
  name: string
}

export type Workspace = {
  id: string
  tenantId: string
  name: string
}

export type AdminUser = {
  name: string
  role: string
}
