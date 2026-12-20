import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import * as api from './watchApi'
import { placesAtOrBeneath } from './watchData'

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

  return (
    <section className="py-4">
      <h1 className="text-xl font-semibold">{t('alerts.title')}</h1>
      <div className="mt-3 flex flex-wrap gap-3 text-sm">
        <label className="flex flex-col">
          <span>{t('alerts.kind')}</span>
          <select className="rounded border border-slate-300 px-2 py-2" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('alerts.all')}</option>
            {ALERT_KINDS.map((k) => <option key={k} value={k}>{t(`alert.${k}`)}</option>)}
          </select>
        </label>
        <label className="flex flex-col">
          <span>{t('alerts.place')}</span>
          <select className="rounded border border-slate-300 px-2 py-2" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{t('alerts.all')}</option>
            {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

      {alerts.isError ? <p role="alert" className="mt-3 text-red-700">{t('alerts.failed')}</p> : null}
      {alerts.data && alerts.data.length === 0 ? <p className="mt-3 text-slate-600">{t('alerts.empty')}</p> : null}

      <ul className="mt-3 divide-y divide-slate-200">
        {(alerts.data ?? []).map((a) => (
          <li key={a.id} data-testid={`alert-${a.id}`} data-status={a.status}
            className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div>
              <div className="font-semibold">{t(`alert.${a.kind}`)}</div>
              <div className="text-slate-600">
                {placeName(a.place_id)}{a.day ? ` · ${t('notify.day', { day: a.day })}` : ''}
                {' · '}{new Date(a.created_at).toLocaleString(i18n.language)}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-700">{t(`alerts.status.${a.status}`)}</span>
              {a.status === 'open' ? (
                <button type="button" className="rounded border border-slate-300 px-3 py-2"
                  disabled={ack.isPending} onClick={() => ack.mutate(a.id)}>
                  {t('alerts.acknowledge')}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
