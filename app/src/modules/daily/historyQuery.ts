import type { AuditRow } from './dailyHistory'

/** The two calls the history read makes on the Supabase client; the rest of the client is not needed. */
type Rows = { data: unknown[] | null; error: unknown }
export interface HistoryClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<Rows>
      in(column: string, values: string[]): {
        in(column: string, values: string[]): { order(column: string, o: { ascending: boolean }): PromiseLike<Rows> }
      }
    }
  }
}

/**
 * The audit rows of one day's report: its own and its lines', oldest first.
 * Read by row id only. The lines come first (soft-deleted ones too, which the read rule allows),
 * because a jsonb filter on audit_log (`new_row->>report_id`) makes the server check the read
 * rule on every report and line audit row ever written before it can filter.
 */
export async function readHistoryRows(db: HistoryClient, reportId: string): Promise<AuditRow[]> {
  const lines = await db.from('count_line').select('id').eq('report_id', reportId)
  if (lines.error) throw lines.error
  const ids = [reportId, ...(lines.data ?? []).map((l) => (l as { id: string }).id)]
  const audit = await db.from('audit_log')
    .select('id, table_name, row_id, action, old_row, new_row, reason, actor_id, at')
    .in('table_name', ['daily_report', 'count_line'])
    .in('row_id', ids)
    .order('at', { ascending: true })
  if (audit.error) throw audit.error
  return (audit.data ?? []) as AuditRow[]
}
