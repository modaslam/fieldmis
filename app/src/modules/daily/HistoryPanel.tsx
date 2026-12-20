import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../core/supabase'
import { formatDateTime } from '../../core/placeSettings'
import { useOnline } from '../../sync/useSyncStatus'
import { toHistory, type AuditRow, type Change, type HistoryEntry } from './dailyHistory'

interface Props {
  reportId: string
  places: { id: string; name: string }[]
  options: { id: string; name: string }[]
  /** Changes when something was sent, so the list is read again. */
  refreshKey: string
}

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; entries: HistoryEntry[] }

/** The day's changes from the server's audit log. Online only. */
export default function HistoryPanel({ reportId, places, options, refreshKey }: Props) {
  const { t, i18n } = useTranslation()
  const online = useOnline()
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    if (!online) return
    let live = true
    void (async () => {
      try {
        const { data, error } = await supabase.from('audit_log')
          .select('id, table_name, row_id, action, old_row, new_row, reason, actor_id, at')
          .in('table_name', ['daily_report', 'count_line'])
          .or(`row_id.eq.${reportId},new_row->>report_id.eq.${reportId},old_row->>report_id.eq.${reportId}`)
          .order('at', { ascending: true })
        if (error) throw error
        const rows = (data ?? []) as AuditRow[]
        const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))]
        const people = new Map<string, string>()
        if (actorIds.length > 0) {
          const { data: profiles } = await supabase.from('profile').select('id, full_name').in('id', actorIds)
          for (const p of profiles ?? []) if (p.full_name) people.set(p.id as string, p.full_name as string)
        }
        const entries = toHistory(rows, {
          actor: (id) => (id ? people.get(id) ?? t('daily.history.someone') : null),
          place: (id) => places.find((p) => p.id === id)?.name ?? '',
          menuOption: (id) => options.find((o) => o.id === id)?.name ?? '',
        })
        if (live) setState({ kind: 'done', entries })
      } catch (e) {
        console.warn('history', e)
        if (live) setState({ kind: 'failed' })
      }
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, reportId, refreshKey])

  const none = t('daily.history.none')
  const show = (kind: Change['kind'], v: string | null) => (v === null ? none : kind === 'status' ? t(`daily.status.${v}`) : v)
  const label = (c: Change) => c.kind === 'count' ? c.place : t(`daily.history.field.${c.kind}`)

  const quiet = 'py-3 text-15 text-ink-2'
  return (
    <section aria-label={t('daily.history.title')} className="border-t border-ink">
      {!online ? <p className={quiet}>{t('daily.history.offline')}</p>
        : state.kind === 'loading' ? <p className={quiet}>{t('layout.loading')}</p>
        : state.kind === 'failed' ? <p role="alert" className="py-3 text-15 text-red">{t('daily.history.failed')}</p>
        : state.entries.length === 0 ? <p className={quiet}>{t('daily.history.empty')}</p>
        : (
          <ul>
            {state.entries.map((e) => (
              <li key={e.key} data-testid="history-entry" className="border-b border-rule py-3">
                <p className="text-14 text-ink-2">
                  {t('daily.history.by', { who: e.actor ?? t('daily.history.someone') })} · {formatDateTime(new Date(e.at), i18n.language)}
                </p>
                {e.changes.map((c, i) => (
                  <p key={i} className="text-16 text-ink">
                    {t('daily.history.change', { what: label(c), from: show(c.kind, c.from), to: show(c.kind, c.to) })}
                  </p>
                ))}
                {e.reason && <p className="pt-1 text-14 text-ink-2">{t('daily.history.reason', { reason: e.reason })}</p>}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
