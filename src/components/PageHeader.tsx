type PageHeaderProps = {
  title: string
  actionLabel?: string
  onAction?: () => void
  actionDisabled?: boolean
  actionTitle?: string
}

export function PageHeader({ title, actionLabel, onAction, actionDisabled = false, actionTitle }: PageHeaderProps) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      {actionLabel && <button className="primary-button" type="button" onClick={onAction} disabled={actionDisabled} title={actionTitle}>{actionLabel}</button>}
    </div>
  )
}
