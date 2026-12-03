-- #271: count range options in displayed purchase rows.
-- Preserve the existing SECURITY INVOKER, caller RLS, filters, and response contract.
-- This migration replaces only the aggregate RPC definition; it does not write purchase data.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='public.get_textbook_purchase_summary_v1(jsonb)'::regprocedure)
 is distinct from '3fe9579da3f53d8b91bae32a2a151dd1' then
   raise exception using errcode='55000',message='textbook_purchase_range_summary_definition_drift';
 end if;
end $guard$;
create or replace function public.get_textbook_purchase_summary_v1(p_filters jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$ declare result jsonb; v_mode text; begin
  if public.current_dashboard_role()='teacher' then
    raise exception 'operational_common_read_required' using errcode='42501';
  end if;
  perform dashboard_private.textbook_workflow_filters_v1(p_filters,'purchase');
  v_mode := p_filters->>'mode';
  perform dashboard_private.textbook_workflow_guard_v1(v_mode);
  with read_rows(line_id,book_id,class_id,location_id,status,scope,base_key,created_at,event_at,event_time,recent_at,requested,ordered,received,search_values) as (
    with source as (select l.id,l.class_id,l.location_id,l.copy_scope,l.created_at,l.requested_quantity,l.ordered_quantity,l.received_quantity,
      case when return_move.id is not null then 'returned' else coalesce(o.status,'requested') end effective_status,b.id book_id,
      dashboard_private.textbook_trim_v1(coalesce(nullif(b.title,''),b.name,nullif(l.requested_textbook_title,''),l.textbook_id::text,'-')) title,
      l.requested_textbook_title,o.requested_by,o.supplier_id,o.order_date,o.statement_number,
      coalesce(nullif(l.memo,''),o.memo,'') memo,coalesce(return_move.moved_at,o.received_at,o.updated_at,o.created_at) recent_at,
      case when return_move.id is not null then coalesce(to_jsonb(o.created_at)#>>'{}',to_jsonb(l.created_at)#>>'{}','')
       when o.status in ('received','partially_received') then coalesce(to_jsonb(o.received_at)#>>'{}',to_jsonb(o.updated_at)#>>'{}',to_jsonb(l.updated_at)#>>'{}','')
       when o.status='ordered' then coalesce(to_jsonb(o.ordered_at)#>>'{}',o.order_date::text,to_jsonb(o.updated_at)#>>'{}',to_jsonb(l.updated_at)#>>'{}','')
       else coalesce(to_jsonb(o.created_at)#>>'{}',to_jsonb(l.created_at)#>>'{}','') end event_at,
      dashboard_private.textbook_trim_v1(coalesce(nullif(c.name,''),c.id::text,'')) class_name,dashboard_private.textbook_trim_v1(coalesce(nullif(loc.name,''),nullif(loc.code,''),l.location_id::text,'')) location_name,
      dashboard_private.textbook_workflow_supplier_v1(b.id,o.supplier_id,v_mode) configured_supplier
    from public.textbook_purchase_order_lines l left join public.textbook_purchase_orders o on o.id=l.purchase_order_id
    left join public.textbook_stock_moves return_move on return_move.purchase_order_line_id=l.id and return_move.move_type='return_out'
    left join public.textbooks book_exact on book_exact.id=l.textbook_id
    left join public.textbooks book_alias on book_alias.id=case when book_exact.id is null then
      dashboard_private.textbook_workflow_book_id_v1(coalesce(l.textbook_id::text,nullif(dashboard_private.textbook_trim_v1(l.requested_textbook_title),'')))
    end
    cross join lateral (select coalesce(book_exact.id,book_alias.id) id,
      coalesce(book_exact.title,book_alias.title) title,coalesce(book_exact.name,book_alias.name) name,
      coalesce(book_exact.status,book_alias.status) status) b
    left join public.classes c on c.id=l.class_id left join public.textbook_inventory_locations loc on loc.id=l.location_id
    where (v_mode<>'request' or (coalesce(o.status,'requested')='requested' and return_move.id is null)) and (b.id is null or lower(dashboard_private.textbook_trim_v1(b.status)) not in ('inactive','미사용'))
  ) select s.id,s.book_id,s.class_id,s.location_id,s.effective_status,s.copy_scope,
    array_to_string(array[s.effective_status,coalesce(s.book_id::text,dashboard_private.textbook_workflow_normalize_v1(coalesce(nullif(s.requested_textbook_title,''),s.title))),coalesce(s.class_id::text,''),coalesce(s.location_id::text,''),dashboard_private.textbook_trim_v1(s.requested_by),coalesce(s.supplier_id::text,''),coalesce(s.order_date::text,''),dashboard_private.textbook_trim_v1(s.statement_number)],'||'),
    s.created_at,s.event_at,dashboard_private.textbook_workflow_event_time_v1(s.event_at),s.recent_at,s.requested_quantity,s.ordered_quantity,s.received_quantity,
    array[s.title,s.requested_textbook_title,s.requested_by,s.class_name,
      case when v_mode='order' then dashboard_private.textbook_trim_v1(coalesce(nullif((select p.name from public.textbook_suppliers p where p.id=s.configured_supplier),''),s.configured_supplier::text,'')) else coalesce(s.configured_supplier::text,'') end,
      s.location_name,case s.effective_status when 'requested' then '요청' when 'cancelled' then '취소' when 'returned' then '반품'
       else case when s.received_quantity<=0 then '주문' when s.received_quantity<s.ordered_quantity then '부분 입고' else '입고 완료' end end,s.statement_number,s.memo]
  from source s
  ), origin as materialized (
    select s.line_id,s.base_key,s.scope,s.created_at,s.status,s.recent_at,s.requested,s.ordered,s.received,
      jsonb_build_object('search_values',s.search_values,'status',s.status,
        'recent_at',s.recent_at,'book_id',s.book_id,'received',s.received) as r
    from read_rows s
  ), source as (select o.r from origin o),
  range_filter as materialized (
    select o.line_id,o.base_key,o.scope,o.created_at,o.status,o.requested,o.ordered,o.received,
      o.status not in ('received','returned','cancelled') is_active,
      case when o.status not in ('received','returned','cancelled')
        or o.recent_at is null or not isfinite(o.recent_at) then true
        else now()-o.recent_at<=interval '30 days' end is_recent
    from origin o where dashboard_private.textbook_workflow_purchase_match_v1(o.r,p_filters||'{"boardScope":"all"}')
  ),
  eligible as materialized (
    select o.line_id,o.base_key,o.scope,o.created_at,o.status,o.requested,o.ordered,o.received
    from range_filter o where case p_filters->>'boardScope'
      when 'active' then o.is_active when 'recent' then o.is_recent else true end
  ), ranked as(select e.*,row_number()over(partition by e.base_key,e.scope order by e.created_at asc nulls last,e.line_id) scope_rank from eligible e),
  keyed as(select r.*,case when scope_rank=1 then r.base_key else r.base_key||'||'||r.line_id::text end parent_key from ranked r),
  grouped as(select k.parent_key,array_agg(k.line_id order by k.created_at asc nulls last,k.line_id) members,
    (array_agg(k.line_id order by (k.scope='student')desc,k.created_at asc nulls last,k.line_id))[1] primary_id,
    dashboard_private.textbook_workflow_quantities_v1(coalesce(sum(k.requested)filter(where k.scope='student'),0),coalesce(sum(k.ordered)filter(where k.scope='student'),0),coalesce(sum(k.received)filter(where k.scope='student'),0),coalesce(sum(k.requested)filter(where k.scope='teacher'),0),coalesce(sum(k.ordered)filter(where k.scope='teacher'),0),coalesce(sum(k.received)filter(where k.scope='teacher'),0)) quantities
    from keyed k group by k.parent_key),
  keys as materialized (
    select g.members member_ids,p.status,g.quantities from grouped g join eligible p on p.line_id=g.primary_id
  ),
  groups as(select k.status,count(*) total_count,sum(cardinality(k.member_ids)) raw_count,
    dashboard_private.textbook_workflow_quantities_v1(coalesce(sum((k.quantities#>>'{student,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,received}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,received}')::bigint),0)::bigint) quantities from keys k group by k.status),
  alternate_ranges as (
    select v.scope option_scope,q.base_key,q.line_id,
      row_number() over(partition by v.scope,q.base_key,q.scope order by q.created_at asc nulls last,q.line_id) scope_rank
    from unnest(array['active','recent','all']) v(scope) cross join range_filter q
    where v.scope<>p_filters->>'boardScope' and case v.scope
      when 'active' then q.is_active when 'recent' then q.is_recent else true end
  ), alternate_counts as (
    select a.option_scope,count(distinct case when a.scope_rank=1 then a.base_key else a.base_key||'||'||a.line_id::text end) total_count
    from alternate_ranges a group by a.option_scope
  ), totals as(select count(*)total_count,coalesce(sum(cardinality(k.member_ids)),0)raw_count,
    dashboard_private.textbook_workflow_quantities_v1(coalesce(sum((k.quantities#>>'{student,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,received}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,received}')::bigint),0)::bigint)quantities from keys k)
  select jsonb_build_object('mode',p_filters->>'mode','totalCount',t.total_count,'rawLineCount',t.raw_count,'quantities',t.quantities,
    'groups',coalesce((select jsonb_agg(jsonb_build_object('status',g.status,'totalCount',g.total_count,'rawLineCount',g.raw_count,'quantities',g.quantities)order by array_position(array['requested','ordered','partially_received','received','returned','cancelled'],g.status))from groups g),'[]'),
    'requestCounts',(select jsonb_object_agg(v,(select count(*)from source s where dashboard_private.textbook_workflow_purchase_match_v1(s.r,p_filters||jsonb_build_object('requestFilter',v),false)))from unnest(array['all','unregistered','orderable'])v),
    'orderCounts',(select jsonb_object_agg(v,(select count(*)from source s where dashboard_private.textbook_workflow_purchase_match_v1(s.r,p_filters||jsonb_build_object('orderFilter',v),true)))from unnest(array['all','waiting','partial','returnable','returned'])v),
    'boardScopeCounts',(select jsonb_object_agg(v.scope,case when v.scope=p_filters->>'boardScope' then t.total_count else coalesce(a.total_count,0) end)
      from unnest(array['active','recent','all']) v(scope) left join alternate_counts a on a.option_scope=v.scope)) into result from totals t;
  return result;
end $$;
commit;
