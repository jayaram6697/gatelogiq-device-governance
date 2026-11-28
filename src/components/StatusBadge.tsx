import type { ReactNode } from 'react'

type StatusBadgeProps = {
  status: 'good' | 'pending' | 'blocked'
  children: ReactNode
}

export function StatusBadge({ status, children }: StatusBadgeProps) {
  return <span className={`status-badge status-${status}`}>{children}</span>
}
