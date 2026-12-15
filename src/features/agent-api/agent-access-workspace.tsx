"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { WorkspaceTabs, WorkspaceTabsList, WorkspaceTabsTrigger, WorkspaceTabsPanel } from "@/components/ui/workspace-tabs";
import { ApiSupportWorkspace, ApiUsageGuide } from "./api-support-workspace";
import { requestAppNavigation } from "@/lib/guarded-navigation";
import { Copy, Plus, RefreshCw, X } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { supabase } from "@/lib/supabase";
import { useDataTablePageSize } from "@/hooks/use-data-table-page-size";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { DATA_TABLE_PAGER_CLASS_NAME } from "@/components/data-table/data-table-surface";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmationDialogContent, DetailDialogContent, FormDialogContent } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SettingsMasterHeader, SettingsTableFrame, SettingsWorkspaceShell, settingsTableCellClass, settingsTableHeadClass, settingsTableActionCellClass, settingsTableActionHeadClass } from "@/features/management/settings-master-layout";

type Credential = { id: string; label: string; scopes: string[]; classIds: string[]; classAccess?: { mode: string; includesFutureClasses: boolean }; expiresAt: string | null; revokedAt: string | null; lastUsedAt: string | null };
type ClassOption = { id: string; name: string; teacher: string | null; schedule: string | null };
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(value)) : "—";

export function AgentAccessWorkspace({ apiEnabled, previewSettings = false }: { apiEnabled: boolean; previewSettings?: boolean }) {
  const { role, loading, user } = useAuth();
  const [tab, setTab] = useState("support");
  const allowed = !loading && role === "admin" && user?.isFallbackRole === false;
  if (loading) return <SettingsWorkspaceShell><div role="status" aria-busy="true" className="space-y-3"><span className="sr-only">권한 확인 중…</span><Skeleton className="h-10 w-60 rounded-[var(--radius-surface)]" /><Skeleton className="h-64 w-full rounded-[var(--radius-surface)]" /></div></SettingsWorkspaceShell>;
  if (!allowed) return <SettingsWorkspaceShell><Alert variant="destructive"><AlertDescription>관리자 계정에서만 API 설정을 이용할 수 있습니다.</AlertDescription></Alert></SettingsWorkspaceShell>;
  return <WorkspaceTabs value={tab} onValueChange={(value) => requestAppNavigation(() => setTab(value))} className="space-y-4">
    <div className="mx-auto w-full max-w-[1560px] px-4 sm:px-5 lg:px-6"><WorkspaceTabsList aria-label="API 설정"><WorkspaceTabsTrigger value="support">지원 기능</WorkspaceTabsTrigger><WorkspaceTabsTrigger value="connections">연결 키</WorkspaceTabsTrigger><WorkspaceTabsTrigger value="guide">사용 안내</WorkspaceTabsTrigger></WorkspaceTabsList></div>
    <WorkspaceTabsPanel>{tab === "connections" ? <AgentConnectionWorkspace key={user.id} apiEnabled={apiEnabled} previewSettings={previewSettings} /> : tab === "guide" ? <ApiUsageGuide /> : <ApiSupportWorkspace apiEnabled={apiEnabled} />}</WorkspaceTabsPanel>
  </WorkspaceTabs>;
}

function AgentConnectionWorkspace({ apiEnabled, previewSettings }: { apiEnabled: boolean; previewSettings: boolean }) {
  const { role, loading: authLoading, user } = useAuth();
  const allowed = !authLoading && role === "admin" && user?.isFallbackRole === false;
  const [rows, setRows] = useState<Credential[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { pageSize, ready, setPreference } = useDataTablePageSize("settings:agent-access");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<Credential | null>(null);
  const [secret, setSecret] = useState("");
  const [label, setLabel] = useState("뮤즈AI");
  const [mode, setMode] = useState("read");
  const [edits, setEdits] = useState<string[]>([]);
  const [includeRoster, setIncludeRoster] = useState(false);
  const [confirmAllRoster, setConfirmAllRoster] = useState(false);
  const [days, setDays] = useState("1");
  const [calendar, setCalendar] = useState("none");
  const [classAccess, setClassAccess] = useState("all");
  const needsAllRosterConfirmation = includeRoster && classAccess === "all";
  const [selected, setSelected] = useState<ClassOption[]>([]);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<ClassOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const createRef = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const actorIdentity = `${user?.id ?? ""}:${allowed}`;
  const currentActor = useRef(actorIdentity);

  useEffect(() => {
    if (!allowed || !ready || !supabase) return;
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setLoadError(""); } });
    void (async () => {
      try {
        const { data, error: failure } = await supabase!.rpc("list_agent_credentials_v1", { p_page: page, p_page_size: pageSize }).abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])).retry(false);
        if (!active) return;
        if (failure || !Array.isArray(data?.items) || !Number.isInteger(data?.total)) throw new Error("load");
        setRows(data.items); setTotal(data.total);
      } catch { if (active) { setRows([]); setLoadError("연결 목록을 불러오지 못했습니다. 다시 시도해 주세요."); } }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [allowed, user?.id, ready, page, pageSize, revision]);

  useEffect(() => {
    if (!allowed || !apiEnabled || !createOpen || classAccess !== "selected" || !supabase) return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      setSearching(true); setSearchError("");
      try {
        const escaped = query.trim().replace(/[\\%_]/g, "\\$&");
        let request = supabase!.from("classes").select("id,name,teacher,schedule").eq("status", "수강").is("closed_at", null).order("name").order("id").limit(20);
        if (escaped) request = request.ilike("name", `%${escaped}%`);
        const { data, error: failure } = await request.abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)])).retry(false);
        if (!active) return;
        if (failure) throw failure;
        setOptions(data ?? []);
      } catch { if (active) { setOptions([]); setSearchError("수업 검색에 실패했습니다. 검색어를 다시 입력해 주세요."); } }
      finally { if (active) setSearching(false); }
    }, 250);
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [allowed, apiEnabled, user?.id, createOpen, query, classAccess]);

  // Commit the actor reset before passive reads can resolve. The keyed parent
  // also hides the previous account's inventory and one-time secret immediately.
  useLayoutEffect(() => {
    generation.current += 1;
    currentActor.current = actorIdentity;
    queueMicrotask(() => { setSecret(""); setCreateOpen(false); setRevokeTarget(null); setRows([]); });
  }, [actorIdentity]);

  const closeCreate = useCallback(() => { if (!busyRef.current) { setCreateOpen(false); setError(""); } }, []);
  const beginCreate = () => {
    setLabel("뮤즈AI"); setMode("read"); setEdits([]); setIncludeRoster(false); setConfirmAllRoster(false); setDays("1"); setCalendar("none"); setClassAccess("all"); setSelected([]); setQuery(""); setOptions([]); setError(""); setMutationError(""); setCreateOpen(true);
  };
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current || actorIdentity !== currentActor.current || !allowed || !apiEnabled || !supabase || (classAccess === "selected" && !selected.length) || (needsAllRosterConfirmation && !confirmAllRoster) || !label.trim() || (mode === "write" && !edits.length && calendar !== "write")) return;
    busyRef.current = true; setBusy(true); setError("");
    const current = generation.current;
    try {
      const scopes = ["classes:read", "class-details:read", ...(includeRoster ? ["students:read"] : []), ...(calendar !== "none" ? ["calendar:read"] : []), ...(calendar === "write" ? ["calendar:write"] : []), ...(mode === "write" ? edits : []), ...(mode === "write" && edits.includes("weekly-plan:write") ? ["schedule:preview", "schedule:write"] : [])];
      // Only the explicit unlimited option is non-expiring. Finite dates retain the server's 30-day limit.
      const expiresAt = days === "never" ? "infinity" : new Date(Date.now() + Number(days) * 86400000 - 60_000).toISOString();
      const issueArgs = { p_label: label.trim(), p_scopes: scopes, p_class_ids: classAccess === "all" ? [] : selected.map((item) => item.id), p_expires_at: expiresAt, p_all_classes: classAccess === "all" };
      const { data, error: failure } = await (needsAllRosterConfirmation
        ? supabase.rpc("create_agent_credential_v3", { ...issueArgs, p_confirm_all_student_roster: confirmAllRoster })
        : supabase.rpc("create_agent_credential_v2", issueArgs)).abortSignal(AbortSignal.timeout(15_000)).retry(false);
      if (current !== generation.current) return;
      if (failure || typeof data?.token !== "string") throw new Error("create");
      setCreateOpen(false); setSecret(data.token); setPage(1); setRevision((value) => value + 1);
    } catch { if (current === generation.current) { setCreateOpen(false); setMutationError("키 발급 결과를 확인하지 못했습니다. 목록을 새로고침하고 새 연결이 있으면 폐기한 뒤 다시 발급해 주세요."); setRevision((value) => value + 1); } }
    finally { busyRef.current = false; setBusy(false); }
  };
  const revoke = async () => {
    if (busyRef.current || actorIdentity !== currentActor.current || !allowed || !supabase || !revokeTarget) return;
    busyRef.current = true; setBusy(true); setError("");
    const current = generation.current;
    try {
      const { error: failure } = await supabase.rpc("revoke_agent_credential_v1", { p_id: revokeTarget.id }).abortSignal(AbortSignal.timeout(15_000)).retry(false);
      if (current !== generation.current) return;
      if (failure) throw failure;
      setRevokeTarget(null); setMessage("연결 키를 폐기했습니다."); setRevision((value) => value + 1);
    } catch { if (current === generation.current) setError("폐기 결과를 확인하지 못했습니다. 목록을 새로고침해 상태를 확인해 주세요."); }
    finally { busyRef.current = false; setBusy(false); }
  };

  if (authLoading) return <SettingsWorkspaceShell><div role="status" aria-busy="true" className="space-y-3"><span className="sr-only">권한 확인 중…</span><Skeleton className="h-12 w-full rounded-[var(--radius-surface)]" /><Skeleton className="h-64 w-full rounded-[var(--radius-surface)]" /></div></SettingsWorkspaceShell>;
  if (!allowed) return <SettingsWorkspaceShell><Alert variant="destructive"><AlertDescription>관리자 계정에서만 API 연결을 관리할 수 있습니다.</AlertDescription></Alert></SettingsWorkspaceShell>;
  return <SettingsWorkspaceShell>
    <SettingsMasterHeader filters={<span className="text-sm font-medium text-muted-foreground">내가 발급한 연결</span>} actions={<>
      <Button variant="outline" size="form" onClick={() => setRevision((value) => value + 1)} disabled={loading} aria-label="연결 목록 새로고침"><RefreshCw />새로고침</Button>
      <Button ref={createRef} size="form" onClick={beginCreate} disabled={(!apiEnabled && !previewSettings) || busy || loading || Boolean(loadError || mutationError)}><Plus />{apiEnabled ? "연결 키 발급" : previewSettings ? "발급 설정 미리보기" : "연결 키 발급"}</Button>
    </>} />
    {!apiEnabled ? <Alert><AlertDescription>업무 API가 아직 활성화되지 않았습니다.</AlertDescription></Alert> : null}
    {loadError ? <Alert variant="destructive"><AlertDescription>{loadError}</AlertDescription></Alert> : null}
    <SettingsTableFrame><Table className="min-w-[860px]"><TableHeader><TableRow>
      {["연결 이름", "권한", "대상 수업", "만료", "마지막 사용", "작업"].map((title) => <TableHead className={title === "작업" ? settingsTableActionHeadClass : settingsTableHeadClass} key={title}>{title}</TableHead>)}
    </TableRow></TableHeader><TableBody>
      {loading && !rows.length ? Array.from({ length: 3 }).map((_, index) => <TableRow key={`cred-skeleton-${index}`}><TableCell colSpan={6} className="px-3 py-2.5"><Skeleton className="h-8 w-full" /></TableCell></TableRow>) : rows.map((row) => {
        const status = row.revokedAt ? "폐기됨" : row.expiresAt !== null && Date.parse(row.expiresAt) <= Date.now() ? "만료됨" : "사용 가능";
        return <TableRow key={row.id}>
          <TableCell className={settingsTableCellClass}><div className="flex flex-wrap items-center gap-2"><span className="font-medium text-foreground">{row.label}</span><Badge variant={status === "사용 가능" ? "default" : status === "폐기됨" ? "destructive" : "secondary"} className="rounded-md">{status}</Badge></div></TableCell>
          <TableCell className={settingsTableCellClass}>{["조회", ...(row.scopes.includes("students:read") ? ["학생 명단"] : []), ...(row.scopes.includes("class-info:write") ? ["기본 정보"] : []), ...(row.scopes.includes("weekly-plan:write") ? ["주간 일정"] : row.scopes.includes("schedule:write") ? ["주간 시간 변경"] : []), ...(row.scopes.includes("lesson-plan:write") ? ["날짜별 일정·휴보강"] : [])].join(" · ")}{row.scopes.includes("calendar:write") ? " · 학사일정 수정" : row.scopes.includes("calendar:read") ? " · 학사일정 조회" : ""}</TableCell>
          <TableCell className={`${settingsTableCellClass} tabular-nums`}>{row.classAccess?.mode === "all" ? "전체 수업 (신규 포함)" : row.classIds.length ? `${row.classIds.length}개 수업` : "전체 조회"}</TableCell>
          <TableCell className={`${settingsTableCellClass} tabular-nums`}>{row.expiresAt === null ? "무제한" : dateLabel(row.expiresAt)}</TableCell><TableCell className={`${settingsTableCellClass} tabular-nums`}>{dateLabel(row.lastUsedAt)}</TableCell>
          <TableCell className={settingsTableActionCellClass}><Button variant="destructive-outline" size="sm" disabled={status !== "사용 가능" || busy} aria-label={`${row.label} 연결 키 폐기`} onClick={() => { setError(""); setRevokeTarget(row); }}>폐기</Button></TableCell>
        </TableRow>;
      })}
      {!loading && !rows.length ? <TableRow><TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">{loadError ? "목록을 확인할 수 없습니다." : "발급한 연결 키가 없습니다."}</TableCell></TableRow> : null}
    </TableBody></Table>
    <div className={DATA_TABLE_PAGER_CLASS_NAME}>
      <DataTablePagination page={page} pageSize={pageSize} totalCount={loadError ? null : total} loading={loading} onPageChange={setPage} onPageSizeChange={(size) => { setPreference(size); setPage(1); }} ariaLabel="API 연결 페이지" />
    </div>
    </SettingsTableFrame>
    {message || mutationError ? <ActionFeedback message={mutationError || message} error={Boolean(mutationError)} onDismiss={() => { setMessage(""); setMutationError(""); }} /> : null}
    <Dialog open={createOpen} onOpenChange={(open) => { if (!open) closeCreate(); }}><FormDialogContent title={apiEnabled ? "연결 키 발급" : "발급 설정 미리보기"} description={apiEnabled ? "수업 범위와 허용 작업을 지정해 연결 키를 발급합니다." : "선택할 수 있는 권한만 확인합니다. 업무 API가 꺼져 있어 키는 발급되지 않습니다."} onSubmit={create} onCancel={closeCreate} cancelLabel="키 발급 취소" submitLabel="키 발급" busy={busy} submitDisabled={!apiEnabled || (classAccess === "selected" && (!selected.length || selected.length > 50)) || (needsAllRosterConfirmation && !confirmAllRoster) || !label.trim() || (mode === "write" && !edits.length && calendar !== "write")} error={error} returnFocusRef={createRef}>
      <div className="grid gap-2"><Label htmlFor="agent-label">연결 이름</Label><Input id="agent-label" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} required disabled={busy} /></div>
      <div className="grid grid-cols-2 gap-3"><div className="grid gap-2"><Label htmlFor="agent-mode">허용 작업</Label><NativeSelect id="agent-mode" value={mode} onChange={(event) => { setMode(event.target.value); if (event.target.value === "read" && calendar === "write") setCalendar("read"); }} disabled={busy}><option value="read">조회만</option><option value="write">조회 + 수정</option></NativeSelect></div><div className="grid gap-2"><Label htmlFor="agent-days">유효 기간</Label><NativeSelect id="agent-days" value={days} onChange={(event) => setDays(event.target.value)} disabled={busy}>{[1,7,30].map((day) => <option key={day} value={day}>{day}일</option>)}<option value="never">무제한</option></NativeSelect></div></div>
      {mode === "write" ? <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">수정 허용 범위</legend>{[
        ["class-info:write", "기본 정보 (이름·정원·수강료 등)"],
        ["weekly-plan:write", "주간 요일·시간·선생님·강의실"],
        ["lesson-plan:write", "날짜별 일정·휴강·보강"],
      ].map(([scope, title]) => <div className="flex items-center gap-2" key={scope}><Checkbox id={`agent-${scope}`} checked={edits.includes(scope)} onCheckedChange={(checked) => setEdits((values) => checked ? [...values.filter(value => value !== scope), scope] : values.filter(value => value !== scope))} disabled={busy} /><Label htmlFor={`agent-${scope}`}>{title}</Label></div>)}</fieldset> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="grid gap-2"><Label htmlFor="agent-class-access">수업 범위</Label><NativeSelect id="agent-class-access" value={classAccess} onChange={(event) => { setClassAccess(event.target.value); setIncludeRoster(false); setConfirmAllRoster(false); }} disabled={busy}><option value="all">전체 수업 (앞으로 생길 수업 포함)</option><option value="selected">선택한 수업</option></NativeSelect></div>
        <div className="grid gap-2"><Label htmlFor="agent-calendar">학사일정</Label><NativeSelect id="agent-calendar" value={calendar} onChange={(event) => setCalendar(event.target.value)} disabled={busy}><option value="none">허용 안 함</option><option value="read">조회</option>{mode === "write" ? <option value="write">조회 + 추가·수정</option> : null}</NativeSelect></div>
      </div>
      <div className="flex items-center gap-2"><Checkbox id="agent-student-roster" checked={includeRoster} onCheckedChange={(checked) => { setIncludeRoster(checked === true); setConfirmAllRoster(false); }} disabled={busy} /><Label htmlFor="agent-student-roster">학생 명단 조회</Label></div>
      {needsAllRosterConfirmation ? (
        <div className="grid gap-2 rounded-md border p-3">
          <p className="text-sm text-muted-foreground">이 키는 전체 수업과 앞으로 생길 수업의 학생 명단을 조회할 수 있습니다. 키를 받는 에이전트가 발급 화면에서 선택한 모든 수정 권한도 사용할 수 있습니다. 보안 연결 페이지에만 보관하세요.</p>
          <div className="flex items-center gap-2"><Checkbox id="agent-student-roster-confirm-all" checked={confirmAllRoster} onCheckedChange={(checked) => setConfirmAllRoster(checked === true)} disabled={busy} /><Label htmlFor="agent-student-roster-confirm-all">전체 수업 학생 명단 조회를 승인합니다</Label></div>
        </div>
      ) : null}
      {classAccess === "selected" && !apiEnabled ? <p className="text-sm text-muted-foreground">수업 검색은 업무 API가 켜진 환경에서만 사용할 수 있습니다.</p> : null}
      {classAccess === "selected" && apiEnabled ? <>
      <div className="grid gap-2"><Label htmlFor="agent-classes">대상 수업 ({selected.length}/50)</Label><Input id="agent-classes" placeholder="수업 이름 검색" value={query} onChange={(event) => setQuery(event.target.value)} disabled={busy} maxLength={100} />
        <ul className="flex flex-wrap gap-2" aria-label="선택한 수업">{selected.map((item) => <li key={item.id}><Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setSelected((items) => items.filter((entry) => entry.id !== item.id))} aria-label={`${item.name} 선택 해제`}>{item.name}<X /></Button></li>)}</ul>
        <p className="text-xs text-muted-foreground">수강 중인 수업 최대 20개 표시 · 찾는 수업이 없으면 이름을 입력하세요.</p>
        {searchError ? <p role="alert" className="text-sm text-destructive">{searchError}</p> : null}
        <ul className="max-h-44 overflow-y-auto divide-y divide-border" aria-label="수업 검색 결과" aria-busy={searching}>{options.map((item) => <li key={item.id} className="flex items-center gap-2 py-2"><Checkbox id={`agent-class-${item.id}`} checked={selected.some((entry) => entry.id === item.id)} disabled={busy || (selected.length >= 50 && !selected.some((entry) => entry.id === item.id))} onCheckedChange={(checked) => setSelected((items) => checked ? [...items.filter((entry) => entry.id !== item.id), item] : items.filter((entry) => entry.id !== item.id))} /><Label htmlFor={`agent-class-${item.id}`} className="flex flex-col items-start gap-1">{item.name}<span className="font-normal text-xs text-muted-foreground">{item.teacher} · {item.schedule}</span></Label></li>)}</ul>
      </div>
      </> : null}
    </FormDialogContent></Dialog>
    <Dialog open={Boolean(secret)} onOpenChange={(open) => { if (!open) { setSecret(""); setError(""); } }}><DetailDialogContent title="연결 키가 발급되었습니다" description="이 키는 다시 표시되지 않습니다. 뮤즈의 보안 연결 페이지에 직접 입력하세요." onClose={() => { setSecret(""); setError(""); }}>
      <div className="grid gap-3"><p className="text-sm">키를 복사해 뮤즈의 보안 연결 페이지에 입력하세요. 닫으면 다시 볼 수 없습니다.</p><Label htmlFor="agent-secret">연결 키</Label><Input id="agent-secret" type="password" autoComplete="off" value={secret} readOnly />
        <Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(secret); setMessage("연결 키를 복사했습니다."); } catch { setError("키 입력란을 선택해 직접 복사해 주세요."); } }}><Copy />키 복사</Button>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}<p className="text-sm text-muted-foreground">대화나 문서에 붙여 넣지 마세요. 연결 후에는 클립보드도 비워 주세요.</p>
      </div>
    </DetailDialogContent></Dialog>
    <Dialog open={Boolean(revokeTarget)} onOpenChange={(open) => { if (!open && !busyRef.current) setRevokeTarget(null); }}><ConfirmationDialogContent title="연결 키 폐기" description={`${revokeTarget?.label ?? ""}의 API 접근을 즉시 중단합니다. 기존 작업 이력은 남습니다.`} confirmLabel="폐기" onConfirm={revoke} onCancel={() => { if (!busyRef.current) setRevokeTarget(null); }} busy={busy} error={error} /></Dialog>
  </SettingsWorkspaceShell>;
}
