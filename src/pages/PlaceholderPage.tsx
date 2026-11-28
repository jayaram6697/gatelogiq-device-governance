import { useParams } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'

type PlaceholderPageProps = {
  title: string
  actionLabel: string
  description: string
}

export function PlaceholderPage({ title, actionLabel, description }: PlaceholderPageProps) {
  const { id } = useParams()

  return (
    <>
      <PageHeader title={id ? `${title} ${id}` : title} actionLabel={actionLabel} />
      <section className="content-card">
        <EmptyState title="Nothing here yet" description={description} />
      </section>
    </>
  )
}
