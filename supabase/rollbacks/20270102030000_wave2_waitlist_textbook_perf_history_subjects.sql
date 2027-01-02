-- Rollback for 20270102030000_wave2_waitlist_textbook_perf_history_subjects.sql.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.list_management_numbered_page_v1(p_kind text, p_filters jsonb, p_page integer, p_page_size integer, p_sort jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_expected text[];
  v_keys text[];
  v_key text;
  v_sort jsonb;
  v_item jsonb;
  v_seen text[] := array[]::text[];
  v_sort_map jsonb;
  v_sort_fields text := '';
  v_order text := '';
  v_index integer := 0;
  v_expression text;
  v_direction text;
  v_source text;
  v_table text;
  v_row text;
  v_result jsonb;
  v_offset bigint;
begin
  if public.current_dashboard_role() in ('teacher','assistant') then raise exception 'management_read_forbidden' using errcode='42501';end if;
  if p_kind = 'students' then
    v_expected := array['grade','kind','school','schoolCategory','search','status'];
  elsif p_kind = 'classes' then
    v_expected := array['classroom','grade','kind','periodId','search','status','subject','teacher'];
  elsif p_kind = 'textbooks' then
    v_expected := array['kind','publisher','search','status','subject'];
  else
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(p_filters) is distinct from 'object' or p_filters ->> 'kind' is distinct from p_kind then
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  select pg_catalog.array_agg(key order by key) into v_keys from pg_catalog.jsonb_object_keys(p_filters) keys(key);
  if v_keys is distinct from v_expected or pg_catalog.jsonb_typeof(p_filters -> 'search') is distinct from 'string' then
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  foreach v_key in array v_expected loop
    if v_key not in ('kind','search') and pg_catalog.jsonb_typeof(p_filters -> v_key) not in ('string','null') then
      raise exception 'management_filters_invalid' using errcode = '22023';
    end if;
  end loop;
  if p_page is null or p_page < 1 then
    raise exception 'management_page_invalid' using errcode = '22023';
  end if;
  if p_page_size is null or p_page_size not in (10,15,20) then
    raise exception 'management_page_size_invalid' using errcode = '22023';
  end if;
  -- Cast before multiplication: max int page * 20 must not overflow integer.
  v_offset := (p_page::bigint - 1) * p_page_size::bigint;
  if pg_catalog.jsonb_typeof(p_sort) is distinct from 'array' then
    raise exception 'management_sort_invalid' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_sort) > 2 then
    raise exception 'management_sort_invalid' using errcode = '22023';
  end if;
  v_sort := p_sort;
  if v_sort = '[]'::jsonb then
    v_sort := case p_kind
      when 'students' then '[{"id":"status","desc":false},{"id":"title","desc":false}]'::jsonb
      when 'classes' then '[{"id":"title","desc":false}]'::jsonb
      else '[{"id":"subject","desc":false},{"id":"title","desc":false}]'::jsonb end;
  end if;

  -- Only expressions in these maps enter SQL. All user values stay bound parameters.
  if p_kind = 'students' then
    v_table := 'public.students';
    v_sort_map := pg_catalog.jsonb_build_object(
      'title', $e$coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(record.name),'[[:space:]]+',' ','g'),''),U&'\FFFF') collate dashboard_private.ko_numeric$e$,
      'status', $e$case enrollment.value ->> 'status' when '재원' then 0 when '대기' then 1 else 2 end$e$,
      'school', $e$nullif(pg_catalog.btrim(record.school),'') collate dashboard_private.ko_numeric$e$,
      'grade', $e$nullif(pg_catalog.btrim(record.grade),'') collate dashboard_private.ko_numeric$e$,
      'contact', $e$nullif(pg_catalog.btrim(record.contact),'') collate dashboard_private.ko_numeric$e$,
      'parentContact', $e$nullif(pg_catalog.btrim(record.parent_contact),'') collate dashboard_private.ko_numeric$e$
    );
    v_source := $sql$
      from public.students record
      join dashboard_private.management_student_enrollment_summaries_v1() enrollment on enrollment.student_id=record.id
      where ($1 ->> 'search' = '' or pg_catalog.concat_ws(' ',record.name,record.school,record.grade) ilike '%' || ($1 ->> 'search') || '%')
        and (($1 ->> 'status') is null or enrollment.value ->> 'status' = $1 ->> 'status')
        and (($1 ->> 'schoolCategory') is null or exists (
          select 1 from public.academic_schools school where school.name=record.school and school.category=$1 ->> 'schoolCategory'
        ))
        and (($1 ->> 'school') is null or record.school = $1 ->> 'school')
        and (($1 ->> 'grade') is null or record.grade = $1 ->> 'grade')
    $sql$;
    v_row := $sql$pg_catalog.jsonb_build_object(
      'kind','students','id',record.id,'name',coalesce(record.name,''),
      'grade',record.grade,'school',record.school,'contact',record.contact,'parentContact',record.parent_contact,
      'storedStatus',coalesce(record.status,''),
      'sortKey',coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(record.name),'[[:space:]]+',' ','g'),''),U&'\FFFF'),
      'updatedAt',coalesce(pg_catalog.to_jsonb(record.created_at) #>> '{}','')
    ) || dashboard_private.management_student_enrollment_summary_v1(record.id)$sql$;
  elsif p_kind = 'classes' then
    v_table := 'public.classes';
    v_sort_map := pg_catalog.jsonb_build_object(
      'title', $e$coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(record.name),'[[:space:]]+',' ','g'),''),U&'\FFFF') collate dashboard_private.ko_numeric$e$,
      'status', $e$nullif(pg_catalog.btrim(record.status),'') collate dashboard_private.ko_numeric$e$,
      'subject', $e$nullif(pg_catalog.btrim(record.subject),'') collate dashboard_private.ko_numeric$e$,
      'grade', $e$nullif(pg_catalog.btrim(record.grade),'') collate dashboard_private.ko_numeric$e$,
      'schedule', $e$nullif(pg_catalog.btrim(record.schedule),'') collate dashboard_private.ko_numeric$e$,
      'teacher', $e$nullif(pg_catalog.btrim(record.teacher),'') collate dashboard_private.ko_numeric$e$,
      'classroom', $e$nullif(pg_catalog.btrim(record.room),'') collate dashboard_private.ko_numeric$e$,
      'capacity', 'record.capacity', 'tuition', 'record.fee'
    );
    v_source := $sql$
      from public.classes record
      where ($1 ->> 'search' = '' or pg_catalog.concat_ws(' ',record.name,record.subject,record.teacher,record.room) ilike '%' || ($1 ->> 'search') || '%')
        and (($1 ->> 'status') is null or record.status = $1 ->> 'status')
        and (($1 ->> 'subject') is null or record.subject = $1 ->> 'subject')
        and (($1 ->> 'grade') is null or record.grade = $1 ->> 'grade')
        and (($1 ->> 'teacher') is null or record.teacher = $1 ->> 'teacher')
        and (($1 ->> 'classroom') is null or record.room = $1 ->> 'classroom')
        and (($1 ->> 'periodId') is null or exists (
          select 1 from public.class_schedule_sync_group_members member where member.class_id=record.id and member.group_id::text=$1 ->> 'periodId'
        ))
    $sql$;
    -- Matches the FINAL 20260825152044 roster patch, including enrolled + roster_active.
    v_row := $sql$pg_catalog.jsonb_build_object(
      'kind','classes','id',record.id,'name',coalesce(record.name,''),'subject',coalesce(record.subject,''),
      'grade',record.grade,'schedule',record.schedule,'teacherName',record.teacher,'classroom',record.room,
      'capacity',record.capacity,'weeklyMinutes',null,'fee',record.fee,'status',coalesce(record.status,''),
      'studentCount',(select pg_catalog.count(distinct roster.student_id) from (
        select direct.student_id from pg_catalog.jsonb_array_elements_text(coalesce(record.student_ids,'[]'::jsonb)) direct(student_id)
        union all select enrollment.student_id::text from public.ops_registration_enrollments enrollment
          where enrollment.class_id=record.id and enrollment.status='enrolled' and enrollment.roster_active
        union all select student.id::text from public.students student where coalesce(student.class_ids,'[]'::jsonb) ? record.id::text
      ) roster),
      'sortKey',coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(record.name),'[[:space:]]+',' ','g'),''),U&'\FFFF'),
      'updatedAt',coalesce(pg_catalog.to_jsonb(record.created_at) #>> '{}','')
    )$sql$;
  else
    v_table := 'public.textbooks';
    v_sort_map := pg_catalog.jsonb_build_object(
      'title', $e$coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(record.title,record.name)),'[[:space:]]+',' ','g'),''),U&'\FFFF') collate dashboard_private.ko_numeric$e$,
      'status', $e$nullif(pg_catalog.btrim(record.status),'') collate dashboard_private.ko_numeric$e$,
      'subject', $e$nullif(pg_catalog.btrim(record.subject),'') collate dashboard_private.ko_numeric$e$,
      'publisher', $e$nullif(pg_catalog.btrim(record.publisher),'') collate dashboard_private.ko_numeric$e$,
      'price','record.price','updatedAt','record.updated_at'
    );
    v_source := $sql$
      from public.textbooks record
      where ($1 ->> 'search' = '' or pg_catalog.concat_ws(' ',record.title,record.name,record.subject,record.publisher) ilike '%' || ($1 ->> 'search') || '%')
        and (($1 ->> 'status') is null or record.status = $1 ->> 'status')
        and (($1 ->> 'subject') is null or record.subject = $1 ->> 'subject')
        and (($1 ->> 'publisher') is null or record.publisher = $1 ->> 'publisher')
    $sql$;
    v_row := $sql$pg_catalog.jsonb_build_object(
      'kind','textbooks','id',record.id,'title',coalesce(record.title,record.name,''),'subject',coalesce(record.subject,''),
      'publisher',record.publisher,'status',coalesce(record.status,''),'price',record.price,
      'activeClassCount',(select pg_catalog.count(*) from public.classes class where coalesce(class.textbook_ids,'[]'::jsonb) ? record.id::text),
      'sortKey',coalesce(nullif(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(record.title,record.name)),'[[:space:]]+',' ','g'),''),U&'\FFFF'),
      'updatedAt',coalesce(pg_catalog.to_jsonb(record.updated_at) #>> '{}','')
    )$sql$;
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(v_sort) items(value) loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'management_sort_invalid' using errcode = '22023';
    end if;
    select pg_catalog.array_agg(key order by key) into v_keys from pg_catalog.jsonb_object_keys(v_item) keys(key);
    v_key := v_item ->> 'id';
    if v_keys is distinct from array['desc','id'] or pg_catalog.jsonb_typeof(v_item -> 'id') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item -> 'desc') is distinct from 'boolean'
      or not (v_sort_map ? v_key) or v_key = any(v_seen) then
      raise exception 'management_sort_invalid' using errcode = '22023';
    end if;
    v_seen := pg_catalog.array_append(v_seen,v_key);
    v_expression := v_sort_map ->> v_key;
    v_direction := case when (v_item ->> 'desc')::boolean then 'desc' else 'asc' end;
    v_sort_fields := v_sort_fields || pg_catalog.format(', %s as s%s',v_expression,v_index);
    v_order := v_order || pg_catalog.format('page.s%s %s nulls last, ',v_index,v_direction);
    v_index := v_index + 1;
  end loop;
  v_order := v_order || 'page.id asc';

  -- One MATERIALIZED predicate source is shared by count and page selection, under
  -- the invoker snapshot/RLS. It holds only parent ID plus at most two sort keys.
  -- The page fence prevents roster/class enrichment from running for skipped keys.
  execute pg_catalog.format($sql$
    with filtered as materialized (
      select record.id %s %s
    ), page as materialized (
      select page.* from filtered page order by %s offset $2 limit $3
    )
    select pg_catalog.jsonb_build_object(
      'rows',(select coalesce(pg_catalog.jsonb_agg(%s order by %s),'[]'::jsonb)
        from page join %s record on record.id=page.id),
      'page',$4,'pageSize',$3,'totalCount',(select pg_catalog.count(*) from filtered)
    )
  $sql$,v_sort_fields,v_source,v_order,v_row,v_order,v_table)
  into v_result using p_filters,v_offset,p_page_size,p_page;
  return v_result;
end
$function$;

CREATE OR REPLACE FUNCTION dashboard_private.textbook_workflow_purchase_source_v1(p_mode text)
 RETURNS TABLE(line_id uuid, book_id uuid, class_id uuid, location_id uuid, status text, scope text, base_key text, created_at timestamp with time zone, event_at text, event_time timestamp with time zone, recent_at timestamp with time zone, requested integer, ordered integer, received integer, search_values text[])
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ begin
  perform dashboard_private.textbook_workflow_guard_v1(p_mode);
  return query with source as (
    select l.id,l.class_id,l.location_id,l.copy_scope,l.created_at,l.requested_quantity,l.ordered_quantity,l.received_quantity,
      case when return_move.id is not null then 'returned' else coalesce(o.status,'requested') end effective_status,b.id book_id,
      dashboard_private.textbook_trim_v1(coalesce(nullif(b.title,''),b.name,nullif(l.requested_textbook_title,''),l.textbook_id::text,'-')) title,
      l.requested_textbook_title,o.requested_by,o.supplier_id,o.order_date,o.statement_number,
      coalesce(nullif(l.memo,''),o.memo,'') memo,coalesce(return_move.moved_at,o.received_at,o.updated_at,o.created_at) recent_at,
      case when return_move.id is not null then coalesce(to_jsonb(o.created_at)#>>'{}',to_jsonb(l.created_at)#>>'{}','')
       when o.status in ('received','partially_received') then coalesce(to_jsonb(o.received_at)#>>'{}',to_jsonb(o.updated_at)#>>'{}',to_jsonb(l.updated_at)#>>'{}','')
       when o.status='ordered' then coalesce(to_jsonb(o.ordered_at)#>>'{}',o.order_date::text,to_jsonb(o.updated_at)#>>'{}',to_jsonb(l.updated_at)#>>'{}','')
       else coalesce(to_jsonb(o.created_at)#>>'{}',to_jsonb(l.created_at)#>>'{}','') end event_at,
      dashboard_private.textbook_trim_v1(coalesce(nullif(c.name,''),c.id::text,'')) class_name,dashboard_private.textbook_trim_v1(coalesce(nullif(loc.name,''),nullif(loc.code,''),l.location_id::text,'')) location_name,
      dashboard_private.textbook_workflow_supplier_v1(b.id,o.supplier_id,p_mode) configured_supplier
    from public.textbook_purchase_order_lines l left join public.textbook_purchase_orders o on o.id=l.purchase_order_id
    left join public.textbook_stock_moves return_move on return_move.purchase_order_line_id=l.id and return_move.move_type='return_out'
    left join public.textbooks b on b.id=dashboard_private.textbook_workflow_book_id_v1(coalesce(l.textbook_id::text,nullif(dashboard_private.textbook_trim_v1(l.requested_textbook_title),'')))
    left join public.classes c on c.id=l.class_id left join public.textbook_inventory_locations loc on loc.id=l.location_id
    where (p_mode<>'request' or (coalesce(o.status,'requested')='requested' and return_move.id is null)) and (b.id is null or lower(dashboard_private.textbook_trim_v1(b.status)) not in ('inactive','미사용'))
  ) select s.id,s.book_id,s.class_id,s.location_id,s.effective_status,s.copy_scope,
    array_to_string(array[s.effective_status,coalesce(s.book_id::text,dashboard_private.textbook_workflow_normalize_v1(coalesce(nullif(s.requested_textbook_title,''),s.title))),coalesce(s.class_id::text,''),coalesce(s.location_id::text,''),dashboard_private.textbook_trim_v1(s.requested_by),coalesce(s.supplier_id::text,''),coalesce(s.order_date::text,''),dashboard_private.textbook_trim_v1(s.statement_number)],'||'),
    s.created_at,s.event_at,dashboard_private.textbook_workflow_event_time_v1(s.event_at),s.recent_at,s.requested_quantity,s.ordered_quantity,s.received_quantity,
    array[s.title,s.requested_textbook_title,s.requested_by,s.class_name,
      case when p_mode='order' then dashboard_private.textbook_trim_v1(coalesce(nullif((select p.name from public.textbook_suppliers p where p.id=s.configured_supplier),''),s.configured_supplier::text,'')) else coalesce(s.configured_supplier::text,'') end,
      s.location_name,case s.effective_status when 'requested' then '요청' when 'cancelled' then '취소' when 'returned' then '반품'
       else case when s.received_quantity<=0 then '주문' when s.received_quantity<s.ordered_quantity then '부분 입고' else '입고 완료' end end,s.statement_number,s.memo]
  from source s;
end $function$;

CREATE OR REPLACE FUNCTION public.get_textbook_purchase_summary_v1(p_filters jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ declare result jsonb; v_mode text; begin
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
    select s.line_id,s.base_key,s.scope,s.created_at,s.status,s.requested,s.ordered,s.received,
      jsonb_build_object('search_values',s.search_values,'status',s.status,
        'recent_at',s.recent_at,'book_id',s.book_id,'received',s.received) as r
    from read_rows s
  ), source as (select o.r from origin o),
  eligible as materialized (
    select o.line_id,o.base_key,o.scope,o.created_at,o.status,o.requested,o.ordered,o.received
    from origin o where dashboard_private.textbook_workflow_purchase_match_v1(o.r,p_filters)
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
  totals as(select count(*)total_count,coalesce(sum(cardinality(k.member_ids)),0)raw_count,
    dashboard_private.textbook_workflow_quantities_v1(coalesce(sum((k.quantities#>>'{student,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{student,received}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,requested}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,ordered}')::bigint),0)::bigint,coalesce(sum((k.quantities#>>'{teacher,received}')::bigint),0)::bigint)quantities from keys k)
  select jsonb_build_object('mode',p_filters->>'mode','totalCount',t.total_count,'rawLineCount',t.raw_count,'quantities',t.quantities,
    'groups',coalesce((select jsonb_agg(jsonb_build_object('status',g.status,'totalCount',g.total_count,'rawLineCount',g.raw_count,'quantities',g.quantities)order by array_position(array['requested','ordered','partially_received','received','returned','cancelled'],g.status))from groups g),'[]'),
    'requestCounts',(select jsonb_object_agg(v,(select count(*)from source s where dashboard_private.textbook_workflow_purchase_match_v1(s.r,p_filters||jsonb_build_object('requestFilter',v),false)))from unnest(array['all','unregistered','orderable'])v),
    'orderCounts',(select jsonb_object_agg(v,(select count(*)from source s where dashboard_private.textbook_workflow_purchase_match_v1(s.r,p_filters||jsonb_build_object('orderFilter',v),true)))from unnest(array['all','waiting','partial','returnable','returned'])v),
    'boardScopeCounts',(select jsonb_object_agg(v,(select count(*)from source s where dashboard_private.textbook_workflow_purchase_match_v1(s.r,p_filters||jsonb_build_object('boardScope',v),false)))from unnest(array['active','recent','all'])v)) into result from totals t;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.list_registration_case_customer_messages_v1(p_actor_profile_id uuid, p_task_id uuid, p_page integer, p_page_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
declare
  v_role text;
  v_count integer;
  v_history jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role'
    or dashboard_private.registration_actor_is_active_manager_v1(p_actor_profile_id) is not true
  then
    raise exception 'registration_customer_message_access_denied'
      using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000
    or p_page_size is null or p_page_size not in (10, 15, 20)
  then
    raise exception 'registration_customer_message_history_page_invalid'
      using errcode = '22023';
  end if;

  v_role := dashboard_private.registration_customer_message_assert_actor_v1(
    p_actor_profile_id, p_task_id, 'history'
  );
  if v_role not in ('admin', 'staff') then
    raise exception 'registration_customer_message_access_denied'
      using errcode = '42501';
  end if;

  select count(*)::integer into v_count
  from public.ops_registration_customer_messages message
  where message.task_id = p_task_id;

  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'messageId', message.id,
      'messageKind', message.message_kind,
      'currentStatus', message.status,
      'confirmedByName', case
        when message.delivery_origin = 'scheduled' then '자동 발송'
        else coalesce(nullif(pg_catalog.btrim(profile.name), ''), '담당자')
      end,
      'confirmedAt', message.confirmed_at,
      'updatedAt', message.updated_at,
      'recipientLast4', case
        when message.recipient_last4 ~ '^[0-9]{4}$' then message.recipient_last4
        else null
      end,
      'canCheck', coalesce(
        message.delivery_origin = 'manual'
        and message.provider_attempt_count = 1
        and message.provider_attempt_started_at <= pg_catalog.now() - interval '15 minutes'
        and message.status in ('pending', 'unknown'), false
      ),
      'canCheckDelivery', coalesce(
        message.status = 'accepted'
        and message.provider_attempt_count = 1
        and nullif(pg_catalog.btrim(message.provider_message_id), '') is not null,
        false
      )
    )) order by message.created_at desc, message.id desc
  ), '[]'::jsonb) into v_history
  from (
    select outbox.id, outbox.message_kind, outbox.status, outbox.delivery_origin,
      outbox.confirmed_by, outbox.confirmed_at, outbox.updated_at,
      outbox.recipient_last4, outbox.provider_attempt_count,
      outbox.provider_attempt_started_at, outbox.provider_message_id, outbox.created_at
    from public.ops_registration_customer_messages outbox
    where outbox.task_id = p_task_id
    order by outbox.created_at desc, outbox.id desc
    limit p_page_size offset ((p_page - 1) * p_page_size)
  ) message
  left join public.profiles profile on profile.id = message.confirmed_by;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'page', p_page,
    'pageSize', p_page_size,
    'totalCount', v_count,
    'history', v_history
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_management_page_v1(p_kind text, p_filters jsonb, p_cursor_sort_key text, p_cursor_id uuid, p_limit integer)
 RETURNS TABLE(row_data jsonb, sort_key text, id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_keys text[];
  v_expected text[];
  v_key text;
begin
  if public.current_dashboard_role() in ('teacher','assistant') then raise exception 'management_read_forbidden' using errcode='42501';end if;
  if p_kind = 'students' then
    v_expected := array['grade','kind','school','schoolCategory','search','status'];
  elsif p_kind = 'classes' then
    v_expected := array['classroom','grade','kind','periodId','search','status','subject','teacher'];
  elsif p_kind = 'textbooks' then
    v_expected := array['kind','publisher','search','status','subject'];
  else
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(p_filters) <> 'object' or p_filters ->> 'kind' is distinct from p_kind then
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  select pg_catalog.array_agg(object_key.key order by object_key.key) into v_keys
  from pg_catalog.jsonb_object_keys(p_filters) as object_key(key);
  if v_keys is distinct from v_expected or pg_catalog.jsonb_typeof(p_filters -> 'search') <> 'string' then
    raise exception 'management_filters_invalid' using errcode = '22023';
  end if;
  foreach v_key in array v_expected loop
    if v_key not in ('kind','search') and pg_catalog.jsonb_typeof(p_filters -> v_key) not in ('string','null') then
      raise exception 'management_filters_invalid' using errcode = '22023';
    end if;
  end loop;
  if p_limit is null or p_limit < 1 or p_limit > 30 then
    raise exception 'management_page_limit_invalid' using errcode = '22023';
  end if;
  if (p_cursor_sort_key is null) <> (p_cursor_id is null) then
    raise exception 'management_cursor_invalid' using errcode = '22023';
  end if;

  if p_kind = 'students' then
    return query
    with source as (
      select student.id,pg_catalog.jsonb_build_object(
        'name',student.name,'grade',student.grade,'school',student.school,
        'contact',student.contact,'parent_contact',student.parent_contact,'status',student.status,
        'school_category',school.category,'updated_at',student.created_at,'storedStatus',student.status
      ) || enrollment.value as raw
      from public.students student join dashboard_private.management_student_enrollment_summaries_v1() enrollment on enrollment.student_id=student.id
      left join public.academic_schools school on school.name = student.school
    ), filtered as (
      select source.*,
        coalesce(
          nullif(pg_catalog.regexp_replace(pg_catalog.btrim(source.raw ->> 'name'), '[[:space:]]+', ' ', 'g'), ''),
          U&'\FFFF'
        ) collate dashboard_private.ko_numeric as normalized_sort
      from source
      where (p_filters ->> 'search' = '' or pg_catalog.concat_ws(' ', source.raw ->> 'name', source.raw ->> 'school', source.raw ->> 'grade') ilike '%' || (p_filters ->> 'search') || '%')
        and ((p_filters ->> 'status') is null or source.raw ->> 'status' = p_filters ->> 'status')
        and ((p_filters ->> 'schoolCategory') is null or coalesce(source.raw ->> 'school_category', source.raw ->> 'schoolCategory') = p_filters ->> 'schoolCategory')
        and ((p_filters ->> 'school') is null or source.raw ->> 'school' = p_filters ->> 'school')
        and ((p_filters ->> 'grade') is null or source.raw ->> 'grade' = p_filters ->> 'grade')
    )
    select pg_catalog.jsonb_build_object(
        'kind','students','id',filtered.id,'name',coalesce(filtered.raw ->> 'name',''),
        'grade',filtered.raw -> 'grade','school',filtered.raw -> 'school',
        'contact',filtered.raw -> 'contact','parentContact',coalesce(filtered.raw -> 'parent_contact',filtered.raw -> 'parentContact'),
        'status',coalesce(filtered.raw ->> 'status',''),'storedStatus',coalesce(filtered.raw ->> 'storedStatus',''),
        'registeredCount',filtered.raw -> 'registeredCount','waitlistCount',filtered.raw -> 'waitlistCount',
        'sortKey',filtered.normalized_sort::text,
        'updatedAt',coalesce(filtered.raw ->> 'updated_at','')
      ), filtered.normalized_sort::text, filtered.id
    from filtered
    where p_cursor_sort_key is null
      or filtered.normalized_sort > p_cursor_sort_key collate dashboard_private.ko_numeric
      or (filtered.normalized_sort = p_cursor_sort_key collate dashboard_private.ko_numeric and filtered.id > p_cursor_id)
    order by filtered.normalized_sort asc, filtered.id asc
    limit p_limit + 1;
  elsif p_kind = 'classes' then
    return query
    with source as (
      select class.id, pg_catalog.jsonb_build_object(
        'name',class.name,'subject',class.subject,'grade',class.grade,'schedule',class.schedule,
        'teacher',class.teacher,'room',class.room,'capacity',class.capacity,'fee',class.fee,
        'status',class.status,'student_ids',class.student_ids,'updated_at',class.created_at
      ) as raw
      from public.classes class
    ), filtered as (
      select source.*,
        coalesce(
          nullif(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(source.raw ->> 'name',source.raw ->> 'class_name')), '[[:space:]]+', ' ', 'g'), ''),
          U&'\FFFF'
        ) collate dashboard_private.ko_numeric as normalized_sort
      from source
      where (p_filters ->> 'search' = '' or pg_catalog.concat_ws(' ', source.raw ->> 'name', source.raw ->> 'subject', coalesce(source.raw ->> 'teacher_name',source.raw ->> 'teacher'), coalesce(source.raw ->> 'classroom',source.raw ->> 'room')) ilike '%' || (p_filters ->> 'search') || '%')
        and ((p_filters ->> 'status') is null or source.raw ->> 'status' = p_filters ->> 'status')
        and ((p_filters ->> 'subject') is null or source.raw ->> 'subject' = p_filters ->> 'subject')
        and ((p_filters ->> 'grade') is null or source.raw ->> 'grade' = p_filters ->> 'grade')
        and ((p_filters ->> 'teacher') is null or coalesce(source.raw ->> 'teacher',source.raw ->> 'teacher_name') = p_filters ->> 'teacher')
        and ((p_filters ->> 'classroom') is null or coalesce(source.raw ->> 'classroom',source.raw ->> 'room') = p_filters ->> 'classroom')
        and ((p_filters ->> 'periodId') is null or exists (
          select 1 from public.class_schedule_sync_group_members member
          where member.class_id = source.id and member.group_id::text = p_filters ->> 'periodId'
        ))
    )
    select pg_catalog.jsonb_build_object(
        'kind','classes','id',filtered.id,'name',coalesce(filtered.raw ->> 'name',filtered.raw ->> 'class_name',''),
        'subject',coalesce(filtered.raw ->> 'subject',''),
        'grade',filtered.raw -> 'grade','schedule',filtered.raw -> 'schedule',
        'teacherName',coalesce(filtered.raw ->> 'teacher_name',filtered.raw ->> 'teacher'),
        'classroom',coalesce(filtered.raw -> 'classroom',filtered.raw -> 'room'),
        'capacity',filtered.raw -> 'capacity','weeklyMinutes',coalesce(filtered.raw -> 'weekly_minutes',filtered.raw -> 'weeklyMinutes'),
        'fee',coalesce(filtered.raw -> 'fee',filtered.raw -> 'tuition'),
        'status',coalesce(filtered.raw ->> 'status',''),
        'studentCount',(select pg_catalog.count(distinct roster.student_id) from (
          select roster_id.student_id from pg_catalog.jsonb_array_elements_text(coalesce(filtered.raw -> 'student_ids','[]'::jsonb)) as roster_id(student_id)
          union all select enrollment.student_id::text from public.ops_registration_enrollments enrollment
          where enrollment.class_id=filtered.id and enrollment.status='enrolled' and enrollment.roster_active
          union all select student.id::text from public.students student where coalesce(student.class_ids,'[]'::jsonb) ? filtered.id::text
        ) roster),
        'sortKey',filtered.normalized_sort::text,
        'updatedAt',coalesce(filtered.raw ->> 'updated_at','')
      ), filtered.normalized_sort::text, filtered.id
    from filtered
    where p_cursor_sort_key is null
      or filtered.normalized_sort > p_cursor_sort_key collate dashboard_private.ko_numeric
      or (filtered.normalized_sort = p_cursor_sort_key collate dashboard_private.ko_numeric and filtered.id > p_cursor_id)
    order by filtered.normalized_sort asc, filtered.id asc
    limit p_limit + 1;
  else
    return query
    with source as (
      select textbook.id, pg_catalog.jsonb_build_object(
        'title',textbook.title,'name',textbook.name,'subject',textbook.subject,'publisher',textbook.publisher,
        'status',textbook.status,'price',textbook.price,'sale_price',textbook.sale_price,
        'list_price',textbook.list_price,'updated_at',textbook.updated_at
      ) as raw
      from public.textbooks textbook
    ), filtered as (
      select source.*,
        coalesce(
          nullif(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(source.raw ->> 'title',source.raw ->> 'name')), '[[:space:]]+', ' ', 'g'), ''),
          U&'\FFFF'
        ) collate dashboard_private.ko_numeric as normalized_sort
      from source
      where (p_filters ->> 'search' = '' or pg_catalog.concat_ws(' ', source.raw ->> 'title', source.raw ->> 'name', source.raw ->> 'subject', source.raw ->> 'publisher') ilike '%' || (p_filters ->> 'search') || '%')
        and ((p_filters ->> 'status') is null or source.raw ->> 'status' = p_filters ->> 'status')
        and ((p_filters ->> 'subject') is null or source.raw ->> 'subject' = p_filters ->> 'subject')
        and ((p_filters ->> 'publisher') is null or source.raw ->> 'publisher' = p_filters ->> 'publisher')
    )
    select pg_catalog.jsonb_build_object(
        'kind','textbooks','id',filtered.id,'title',coalesce(filtered.raw ->> 'title',filtered.raw ->> 'name',''),
        'subject',coalesce(filtered.raw ->> 'subject',''),'publisher',filtered.raw -> 'publisher',
        'status',coalesce(filtered.raw ->> 'status',''),
        'price',coalesce(filtered.raw -> 'price',filtered.raw -> 'sale_price',filtered.raw -> 'list_price'),
        'activeClassCount',(select pg_catalog.count(*) from public.classes class where coalesce(class.textbook_ids,'[]'::jsonb) ? filtered.id::text),
        'sortKey',filtered.normalized_sort::text,
        'updatedAt',coalesce(filtered.raw ->> 'updated_at','')
      ), filtered.normalized_sort::text, filtered.id
    from filtered
    where p_cursor_sort_key is null
      or filtered.normalized_sort > p_cursor_sort_key collate dashboard_private.ko_numeric
      or (filtered.normalized_sort = p_cursor_sort_key collate dashboard_private.ko_numeric and filtered.id > p_cursor_id)
    order by filtered.normalized_sort asc, filtered.id asc
    limit p_limit + 1;
  end if;
end
$function$;

revoke all on function public.list_registration_case_customer_messages_v1(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.list_registration_case_customer_messages_v1(uuid, uuid, integer, integer) to service_role;
commit;
