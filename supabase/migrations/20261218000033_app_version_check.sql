-- T39 app version check
-- The app sends its version with each push: sync_push(mutations, app_version).
-- Below the minimum in app_setting 'min_app_version' (a string such as
-- "1.2.0"), the answer says update_required, and the app shows a blocking
-- screen. The mutations are still applied, so the blocked app can send what
-- it holds: nothing entered offline is lost to an update.
--
-- The one-argument sync_push(mutations) stays as it was, for app versions
-- from before this check (architecture section 1: database functions stay
-- backward compatible for at least one earlier app version). Two overloads
-- with no defaults: the API picks one by the arguments named, never both.
--
-- No setting, or no version sent: no minimum applies.

-- True when version a is below version b. Versions are dot-separated whole
-- numbers; a missing part counts as 0 and anything after the digits of a part
-- (1.2.0-beta) is ignored, so "1.2" equals "1.2.0".
create function public.version_below(a text, b text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  with pa as (
    select n, coalesce(substring(p from '^\d+')::bigint, 0) v
    from unnest(string_to_array(a, '.')) with ordinality x(p, n)
  ), pb as (
    select n, coalesce(substring(p from '^\d+')::bigint, 0) v
    from unnest(string_to_array(b, '.')) with ordinality x(p, n)
  ), d as (
    select coalesce(pa.n, pb.n) n, coalesce(pa.v, 0) va, coalesce(pb.v, 0) vb
    from pa full join pb on pa.n = pb.n
  )
  select coalesce((select va < vb from d where va <> vb order by n limit 1), false)
$$;

revoke all on function public.version_below(text, text) from public, anon;
grant execute on function public.version_below(text, text) to authenticated;

-- The version-aware push. Runs as the caller: the inner sync_push does its
-- own checks, and app_setting is readable by anyone with an assignment.
create function public.sync_push(p_mutations jsonb, p_app_version text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_min text;
begin
  select value #>> '{}' into v_min from public.app_setting where key = 'min_app_version';
  return jsonb_build_object(
    'results', public.sync_push(p_mutations),
    'update_required', coalesce(v_min is not null and p_app_version is not null
                                and public.version_below(p_app_version, v_min), false),
    'min_version', v_min);
end;
$$;

revoke all on function public.sync_push(jsonb, text) from public, anon;
grant execute on function public.sync_push(jsonb, text) to authenticated;
