import { useTranslation } from 'react-i18next'
import StatusDot, { type StatusTone } from '../../ui/StatusDot'

const tone: Record<string, StatusTone> = {
  draft: 'amber', submitted: 'amber', approved: 'accent', sent: 'accent', closed: 'accent', rejected: 'red',
}

/** A request's state as plain text with a dot in front. */
export default function RequestStatus({ status, testId }: { status: string; testId?: string }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-2 text-15 text-ink" data-testid={testId}>
      <StatusDot tone={tone[status] ?? 'amber'} />
      <span>{t(`procurement.status.${status}`)}</span>
    </span>
  )
}
