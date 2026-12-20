import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import * as api from './watchApi'
import { placesAtOrBeneath } from './watchData'
import { formatDateTime, formatDayTitle } from '../../core/placeSettings'
import { timeAgo } from '../../core/timeAgo'
import Button from '../../ui/Button'
import EmptyState from '../../ui/EmptyState'
import PageHeader from '../../ui/PageHeader'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'

// Alerts for watch.view users: filter by kind and place, acknowledge an open one.
// Online only: the server holds the alerts (alert is not a synced table).

const ALERT_KINDS = ['missing_entry', 'low_stock', 'high_usage', 'invoice_flag', 'over_target'] as const

export default function AlertsPage() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const { access } = useAccess()
  const [kind, setKind] = useState('')
  const [placeId, setPlaceId] = useState('')
  const places = access.places.filter((p) => canAt(access, 'watch.view', p.id))
  const placeName = (id: string) => places.find((p) => p.id === id)?.name ?? ''

  // Alerts sit at the place they are about: a higher place covers all beneath it.
  const placeIds = useMemo(
    () => (placeId ? placesAtOrBeneath(access.places, placeId) : null),
    [access.places, placeId],
  )

  const alerts = useQuery({
    queryKey: ['alerts', kind, placeId],
    staleTime: 30_000,
    queryFn: () => api.listAlerts(supabase, { kind: kind || null, placeIds }),
  })

  const ack = useMutation({
    mutationFn: (id: string) => api.acknowledgeAlert(supabase, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alerts'] }),
  })

  const now = new Date()
  const tone = (a: { kind: string; status: string }) => (a.status !== 'open' ? 'accent' : a.kind === 'missing_entry' ? 'red' : 'amber')

  return (
    <div>
      <PageHeader title={t('alerts.title')} actions={
        <>
          <Select label={t('alerts.kind')} hideLabel dense className="max-md:w-full" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('alerts.kind')}: {t('alerts.all')}</option>
            {ALERT_KINDS.map((k) => <option key={k} value={k}>{t(`alert.${k}`)}</option>)}
          </Select>
          <Select label={t('alerts.place')} hideLabel dense className="max-md:w-full" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{t('alerts.place')}: {t('alerts.all')}</option>
            {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </>
      } />

      {alerts.isError ? <p role="alert" className="py-4 text-15 text-red">{t('alerts.failed')}</p> : null}
      {alerts.data && alerts.data.length === 0 ? <EmptyState>{t('alerts.empty')}</EmptyState> : null}

      <ul className="border-t border-ink">
        {(alerts.data ?? []).map((a) => (
          <li key={a.id} data-testid={`alert-${a.id}`} data-status={a.status}
            className="grid min-h-14 grid-cols-[8px_1fr_auto] items-center gap-3 border-b border-rule py-2">
            <StatusDot tone={tone(a)} label={t(`alerts.status.${a.status}`)} />
            <div className="min-w-0">
              <p className="text-17 text-ink">{t(`alert.${a.kind}`)}</p>
              <p className="text-14 text-ink-2">
                {[placeName(a.place_id), a.day ? formatDayTitle(a.day, i18n.language) : ''].filter(Boolean).join(', ')}
              </p>
              <time dateTime={a.created_at} title={formatDateTime(new Date(a.created_at), i18n.language)} className="text-13 text-ink-3">
                {timeAgo(a.created_at, now, i18n.language)}
              </time>
            </div>
            <div className="flex items-center">
              {a.status === 'open' ? (
                <Button variant="quiet" size="small" disabled={ack.isPending} onClick={() => ack.mutate(a.id)}>
                  {t('alerts.acknowledge')}
                </Button>
              ) : <span className="text-14 text-ink-2">{t(`alerts.status.${a.status}`)}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
