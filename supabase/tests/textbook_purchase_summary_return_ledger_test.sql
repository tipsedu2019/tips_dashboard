begin;
select plan(6);
set local timezone='UTC';
set local statement_timeout='30s';
create function pg_temp.wid(n integer) returns uuid language sql immutable as $$ select ('3b000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.pf(p jsonb default '{}') returns jsonb language sql immutable as $$ select '{"mode":"order","search":"fixture265returned","boardScope":"all","requestFilter":"all","orderFilter":"all"}'::jsonb||p $$;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select pg_temp.wid(n),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','task3b-'||n||'@example.invalid',crypt('local-only',gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now() from (values (901)) as ids(n);
-- The auth.users insert creates this profile via the normal signup trigger.
do $fixture_profile$
begin
  update public.profiles set role='admin',name='합성 관리자',email='task3b-901@example.invalid'
    where id=pg_temp.wid(901);
  if not found then
    raise exception 'synthetic_signup_profile_missing';
  end if;
end $fixture_profile$;
insert into public.textbooks(id,title,name,subject,price,sale_price,school_level,grade_level,school_levels,grade_levels,sub_subject,status)
values(pg_temp.wid(201),'fixture265returned','fixture265returned','english',100,100,'middle','m2',array['middle'],array['m2'],'독해','active');
insert into public.textbook_purchase_orders(id,requested_by,order_date,status,created_at,updated_at,received_at)
values(pg_temp.wid(12004),'합성 직원','2000-01-01','received','2000-01-01','2000-01-01','2000-01-01'),
(pg_temp.wid(12005),'합성 직원','2000-01-01','returned','2000-01-01','2000-01-01','2000-01-01');
insert into public.textbook_purchase_order_lines(id,purchase_order_id,textbook_id,requested_quantity,ordered_quantity,received_quantity,copy_scope,created_at,updated_at)
values(pg_temp.wid(13004),pg_temp.wid(12004),pg_temp.wid(201),5,5,5,'student','2000-01-01','2000-01-01'),
(pg_temp.wid(13005),pg_temp.wid(12005),pg_temp.wid(201),6,6,6,'student','2000-01-01','2000-01-01');
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.wid(901)::text,true);
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"orderFilter":"returned"}'))->>'totalCount','1','only the returned header initially matches');
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"orderFilter":"returnable"}'))->>'totalCount','1','old received group can be returned before the ledger move');
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"boardScope":"recent"}'))->>'totalCount','0','neither old terminal group is recent initially');
reset role;
insert into public.textbook_stock_moves(textbook_id,purchase_order_line_id,move_type,quantity,moved_at)
values(pg_temp.wid(201),pg_temp.wid(13004),'return_out',-5,now());
set local role authenticated;
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"orderFilter":"returned"}'))->>'totalCount','2','ledger move reclassifies the received group');
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"orderFilter":"returnable"}'))->>'totalCount','0','ledger return is no longer returnable');
select is(public.get_textbook_purchase_summary_v1(pg_temp.pf('{"boardScope":"recent"}'))->>'totalCount','1','recent return uses ledger time, not old order timestamps');
reset role;
select * from finish();
rollback;
