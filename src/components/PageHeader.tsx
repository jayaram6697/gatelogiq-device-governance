import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: string
  subtitle?: string
  actionLabel?: string
  actionIcon?: ReactNode
  onAction?: () => void
  actionDisabled?: boolean
  actionTitle?: string
}

export function PageHeader({ title, subtitle, actionLabel, actionIcon, onAction, actionDisabled = false, actionTitle }: PageHeaderProps) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actionLabel && <button className="primary-button" type="button" onClick={onAction} disabled={actionDisabled} title={actionTitle}>{actionLabel}{actionIcon}</button>}
    </div>
  )
}
