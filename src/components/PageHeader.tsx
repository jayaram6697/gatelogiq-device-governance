type PageHeaderProps = {
  title: string
  actionLabel: string
  onAction?: () => void
}

export function PageHeader({ title, actionLabel, onAction }: PageHeaderProps) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      <button className="primary-button" type="button" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  )
}
