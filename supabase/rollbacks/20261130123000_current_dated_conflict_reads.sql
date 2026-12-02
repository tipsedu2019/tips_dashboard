-- Roll back the app and the current schedule warning projection first.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
drop function public.get_current_dated_conflict_rows_v1(date[],date,boolean);
drop function public.get_current_dated_conflict_dates_v1(date);
drop function dashboard_private.current_warning_effective_day_v1(jsonb,date,timestamptz,boolean);
drop function dashboard_private.current_warning_reference_v1(date[]);
drop function dashboard_private.current_warning_legacy_context_v1(public.classes,jsonb,date[]);
notify pgrst,'reload schema';
commit;
