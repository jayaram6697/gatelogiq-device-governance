import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { UserManager, WebStorageStateStore } from 'oidc-client-ts'
import { setApiAccessToken } from '../api/client'
import { adminUser } from '../data/mockData'
import { createDemoIdentity, demoAccounts, type DemoIdentity } from '../data/demoAccounts'
import { setAuditActor, writeAuditEvent } from '../data/deviceStore'
import type { User } from '../types'
import { AuthContext } from './authContext'

const AUTH_STORAGE_KEY = 'gatelogiq.demo.user'
export const demoAuthEnabled = import.meta.env.VITE_DEMO_AUTH !== 'false'
const oidcAuthority = import.meta.env.VITE_OIDC_AUTHORITY as string | undefined
const oidcClientId = import.meta.env.VITE_OIDC_CLIENT_ID as string | undefined
const oidcAudience = import.meta.env.VITE_OIDC_AUDIENCE as string | undefined

const oidcManager = oidcAuthority && oidcClientId
  ? new UserManager({
      authority: oidcAuthority,
      client_id: oidcClientId,
      redirect_uri: `${window.location.origin}/login`,
      post_logout_redirect_uri: `${window.location.origin}/login`,
      response_type: 'code',
      scope: `openid profile email ${oidcAudience ? `api://${oidcAudience}` : 'api://gatelogiq/access'}`,
      automaticSilentRenew: true,
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    })
  : null

function oidcUserToUser(profile: {
  sub?: string
  oid?: string
  name?: string
  preferred_username?: string
  email?: string
  gatelogiq_tenant_id?: string
  gatelogiq_workspace_id?: string | string[]
  roles?: string | string[]
  permissions?: string | string[]
}): User {
  const roles = Array.isArray(profile.roles) ? profile.roles : profile.roles ? [profile.roles] : []
  const permissions = Array.isArray(profile.permissions)
    ? profile.permissions
    : profile.permissions ? [profile.permissions] : []
  const workspaceClaim = Array.isArray(profile.gatelogiq_workspace_id)
    ? profile.gatelogiq_workspace_id[0]
    : profile.gatelogiq_workspace_id
  return {
    id: profile.oid ?? profile.sub ?? '',
    name: profile.name ?? profile.preferred_username ?? profile.email ?? 'User',
    email: profile.email ?? profile.preferred_username ?? '',
    role_id: roles[0] ?? 'authenticated',
    role: {
      id: roles[0] ?? 'authenticated',
      name: roles[0] ?? 'Authenticated',
      permissions,
      responsibilities: 'OIDC-provisioned role',
      scope_description: 'Claims-based tenant and workspace scope',
    },
    tenant_id: profile.gatelogiq_tenant_id ?? '',
    workspace_id: workspaceClaim ?? '',
    status: 'active',
  }
}

function restoreUser(): User | null {
  if (!demoAuthEnabled) return null
  const savedUser = sessionStorage.getItem(AUTH_STORAGE_KEY)
  if (!savedUser) return null

  try {
    const stored = JSON.parse(savedUser) as { id?: unknown; email?: unknown }
    if (typeof stored.id !== 'string') {
      sessionStorage.removeItem(AUTH_STORAGE_KEY)
      return null
    }
    const savedAccount = demoAccounts.find((account) => account.user.id === stored.id)
    if (savedAccount) return savedAccount.user

    if (typeof stored.email === 'string') {
      const demoIdentity = createDemoIdentity(stored.email)
      if (demoIdentity.user.id === stored.id) return demoIdentity.user
    }

    sessionStorage.removeItem(AUTH_STORAGE_KEY)
    return null
  } catch {
    sessionStorage.removeItem(AUTH_STORAGE_KEY)
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(restoreUser)
  const [accessToken, setAccessToken] = useState<string | null>(null)

  useEffect(() => {
    setAuditActor(user ?? adminUser)
  }, [user])

  useEffect(() => {
    setApiAccessToken(accessToken)
  }, [accessToken])

  useEffect(() => {
    if (!oidcManager) return
    const completeOidcCallback = async () => {
      if (!window.location.search.includes('code=')) return
      const oidcUser = await oidcManager.signinRedirectCallback()
      const mappedUser = oidcUserToUser(oidcUser.profile)
      setUser(mappedUser)
      setAccessToken(oidcUser.access_token)
      window.history.replaceState({}, document.title, '/')
    }
    const restoreOidcUser = async () => {
      const oidcUser = await oidcManager.getUser()
      if (!oidcUser || oidcUser.expired) return
      setUser(oidcUserToUser(oidcUser.profile))
      setAccessToken(oidcUser.access_token)
    }
    void completeOidcCallback().catch(() => restoreOidcUser())
  }, [])

  const signIn = (account: DemoIdentity) => {
    sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(account.user))
    setAuditActor(account.user)
    writeAuditEvent({
      tenant_id: account.user.tenant_id,
      workspace_id: account.user.workspace_id,
      actor_id: account.user.id,
      actor_name: account.user.name,
      action: 'auth.sign_in',
      target_type: 'user',
      target_id: account.user.id,
      reason: 'Demo sign-in',
      after: { role: account.user.role.name },
      metadata: { email: account.email, demo_only: true },
    })
    setUser(account.user)
  }

  const signOut = () => {
    if (!user) return
    setApiAccessToken(null)
    setAccessToken(null)
    if (oidcManager) {
      void oidcManager.signoutRedirect()
      return
    }
    writeAuditEvent({
      tenant_id: user.tenant_id,
      workspace_id: user.workspace_id,
      actor_id: user.id,
      actor_name: user.name,
      action: 'auth.sign_out',
      target_type: 'user',
      target_id: user.id,
      reason: 'Demo sign-out',
      before: { role: user.role.name },
      after: null,
      metadata: { email: user.email, demo_only: true },
    })
    sessionStorage.removeItem(AUTH_STORAGE_KEY)
    setUser(null)
  }

  const signInWithSso = async () => {
    if (!oidcManager) {
      throw new Error(demoAuthEnabled
        ? 'OIDC is not configured. Demo mode is enabled only for local UI development.'
        : 'OIDC is not configured.')
    }
    await oidcManager.signinRedirect()
  }

  return <AuthContext.Provider value={{ user, signIn, signInWithSso, signOut, accessToken }}>{children}</AuthContext.Provider>
}
