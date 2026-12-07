-- Candidate only. Install and connect hooks only after isolated GoTrue verification
-- and review of existing project hooks. Do not enable Google first.
begin;

create function public.dashboard_reject_new_google_user_v1(event jsonb)
returns jsonb
language sql stable
set search_path = ''
as $$
  select case
    when event #>> '{user,app_metadata,provider}' = 'google'
      or coalesce(event #> '{user,app_metadata,providers}', '[]'::jsonb) ? 'google'
    then '{"error":{"http_code":403,"message":"Google sign-in requires an existing staff account."}}'::jsonb
    else '{}'::jsonb end;
$$;

-- GoTrue creates the Google identity before it can auto-confirm an existing
-- account. Check that account here, while its original confirmation still exists.
create function public.dashboard_guard_google_identity_link_v1()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.id = new.user_id
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
      and lower(u.email) like '%@gmail.com'
      and lower(u.email) = lower(p.email)
      and lower(u.email) = lower(new.identity_data->>'email')
      and new.identity_data->'email_verified' = 'true'::jsonb
      and p.role in ('admin', 'staff', 'teacher', 'assistant')
  ) then
    raise exception using errcode='42501', message='dashboard_google_link_not_eligible';
  end if;
  return new;
end;
$$;

revoke all on function public.dashboard_guard_google_identity_link_v1() from public, anon, authenticated;
create trigger dashboard_guard_google_identity_link_v1
  before insert or update of provider,user_id on auth.identities
  for each row when (new.provider = 'google')
  execute function public.dashboard_guard_google_identity_link_v1();

create function public.dashboard_google_staff_token_v1(event jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  method text := event->>'authentication_method';
  claims jsonb := event->'claims';
  is_oauth boolean := method = 'oauth';
begin
  if method = 'token_refresh' then
    is_oauth := coalesce(claims->'amr', '[]'::jsonb) @> '[{"method":"oauth"}]'::jsonb;
  end if;

  -- Google must be the sole external OAuth provider when configuring this hook.
  -- Preserve existing password, email, recovery and other non-OAuth claims as-is.
  if not coalesce(is_oauth, false) then return event; end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles p on p.id = u.id
    join auth.identities i on i.user_id = u.id and i.provider = 'google'
    where u.id = (event->>'user_id')::uuid
      and u.id = (claims->>'sub')::uuid
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
      and lower(u.email) like '%@gmail.com'
      and lower(u.email) = lower(p.email)
      and lower(u.email) = lower(i.identity_data->>'email')
      and i.identity_data->'email_verified' = 'true'::jsonb
      and p.role in ('admin', 'staff', 'teacher', 'assistant')
  ) then
    return '{"error":{"http_code":403,"message":"Google sign-in requires an existing staff account."}}'::jsonb;
  end if;
  return event;
end;
$$;

revoke all on function public.dashboard_reject_new_google_user_v1(jsonb) from public, anon, authenticated;
revoke all on function public.dashboard_google_staff_token_v1(jsonb) from public, anon, authenticated;
grant execute on function public.dashboard_reject_new_google_user_v1(jsonb) to supabase_auth_admin;
grant execute on function public.dashboard_google_staff_token_v1(jsonb) to supabase_auth_admin;
commit;
