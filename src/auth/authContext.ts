import { createContext, useContext } from 'react'
import type { User } from '../types'
import type { DemoAccount } from '../data/demoAccounts'

export type AuthContextValue = {
  user: User | null
  signIn: (account: DemoAccount) => void
  signInWithSso: () => Promise<void>
  signOut: () => void
  accessToken: string | null
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider.')
  return context
}
