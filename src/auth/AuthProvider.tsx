import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { adminUser } from '../data/mockData'
import { demoAccounts, type DemoAccount } from '../data/demoAccounts'
import { setAuditActor, writeAuditEvent } from '../data/deviceStore'
import type { User } from '../types'
import { AuthContext } from './authContext'

const AUTH_STORAGE_KEY = 'gatelogiq.demo.user'

function restoreUser(): User | null {
  const savedUser = sessionStorage.getItem(AUTH_STORAGE_KEY)
  if (!savedUser) return null

  try {
    const stored = JSON.parse(savedUser) as { id?: unknown }
    if (typeof stored.id !== 'string') {
      sessionStorage.removeItem(AUTH_STORAGE_KEY)
      return null
    }
    return demoAccounts.find((account) => account.user.id === stored.id)?.user ?? null
  } catch {
    sessionStorage.removeItem(AUTH_STORAGE_KEY)
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(restoreUser)

  useEffect(() => {
    setAuditActor(user ?? adminUser)
  }, [user])

  const signIn = (account: DemoAccount) => {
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

  return <AuthContext.Provider value={{ user, signIn, signOut }}>{children}</AuthContext.Provider>
}
