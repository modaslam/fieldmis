-- Audit history needs the same permission as the table it records.
-- Before, anyone reaching the row's place read every audited table's rows
-- there, whatever permission that table's own read policy asks for.

-- The permission a table's read policy asks for at the row's place: null when
-- any assignment reaching the place will do. Add a line when a task adds an
-- audited table (stock tables: 'stock.view', and so on). A table not listed
-- gets 'unlisted', which no role can hold, so its history stays closed until
-- someone decides who may read it.
create or replace function public.audit_read_permission(p_table text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_table in ('place', 'place_link', 'place_target', 'calendar_exception', 'assignment', 'profile') then null
    else 'unlisted' end;
$$;

revoke all on function public.audit_read_permission(text) from public, anon;
grant execute on function public.audit_read_permission(text) to authenticated;

alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then public.can(public.audit_read_permission(table_name), place_id)
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              else public.can_everywhere('admin.users') end);
