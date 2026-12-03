-- Remove only the two exactly-reviewed fast paths. Leaves the original
-- transfer/withdrawal, all other task types, role metadata and grants untouched.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $undo$
declare
  def text := pg_get_functiondef('dashboard_private.ops_task_list_stats_legacy_v1(text,jsonb)'::regprocedure);
  role_key text; expected text; start_text text; end_text text; old text;
begin
  for role_key,expected in values ('teacher','7764427266775b3a2f0ee876eca1865c'),('staff','1e018636fb9ab572687938dd76d25334') loop
    start_text:='    -- ops-stats reuse '||role_key||E' begin\n';
    end_text:='    -- ops-stats reuse '||role_key||E' end\n';
    if cardinality(string_to_array(def,start_text))<>2 or cardinality(string_to_array(def,end_text))<>2 then
      raise exception 'ops_stats_rollback_anchor_drift' using errcode='55000';
    end if;
    old:=substr(def,strpos(def,start_text),strpos(def,end_text)+length(end_text)-strpos(def,start_text));
    if md5(old)<>expected then raise exception 'ops_stats_rollback_definition_drift' using errcode='55000'; end if;
    def:=replace(def,old,'');
  end loop;
  execute def;
end
$undo$;
commit;
