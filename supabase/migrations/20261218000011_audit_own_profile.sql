-- People can read the history of their own profile (who changed their name,
-- phone or active flag, and when). Everything else as in 20261218000010.
alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then public.can(null, place_id)
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              else public.can_everywhere('admin.users') end);
