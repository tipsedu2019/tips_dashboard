"use client";
import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { maxLookupBatch, parseLinkRequest, type Identifier } from "@/features/textbook-reconciliation/contract";

export default function TextbookReconciliationIdentifiers() {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function prepare(file?: File) {
    if (!file || busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      if (!file.name.toLowerCase().endsWith(".json") || file.size > 64_000) throw Error("교재 앱에서 내려받은 요청 파일(.json)을 선택해 주세요.");
      let input;
      try { input = parseLinkRequest(JSON.parse(await file.text())); } catch { input = null; }
      if (!input) throw Error("교재 앱에서 내려받은 원본 요청 파일을 선택해 주세요.");
      const token = (await supabase?.auth.getSession())?.data.session?.access_token;
      if (!token) throw Error("팁스 대시보드에 관리자로 로그인해 주세요.");
      const items: Identifier[] = [];
      for (let i=0; i<input.studentIds.length; i+=maxLookupBatch) {
        const studentIds = input.studentIds.slice(i,i+maxLookupBatch);
        const response = await fetch("/api/admin/textbook-reconciliation/identifiers", {
          method:"POST", headers:{"content-type":"application/json", authorization:`Bearer ${token}`},
          cache:"no-store", redirect:"error", signal:AbortSignal.timeout(15000), body:JSON.stringify({studentIds}),
        });
        if (response.status === 401 || response.status === 403) throw Error("팁스 대시보드 관리자 계정으로 로그인해 주세요.");
        if (!response.ok) throw Error("번호 대조를 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        const body = await response.json() as {items: Identifier[]};
        if (!Array.isArray(body.items) || body.items.length !== studentIds.length ||
            !body.items.every((item,i) => item.studentId === studentIds[i])) throw Error("번호 대조 응답이 요청과 일치하지 않습니다.");
        items.push(...body.items);
      }
      const uri = URL.createObjectURL(new Blob([JSON.stringify({version:1,chargeMonth:input.chargeMonth,items})],{type:"application/json"}));
      const link = document.createElement("a");
      link.href = uri;
      link.download = `교재-학생번호-${input.chargeMonth}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(uri), 30000);
      setMessage(`${items.length}건 확인했습니다. 내려받은 파일을 교재 앱의 월별 청구 대조 화면에 올려 주세요.`);
    } catch (error) {
      setMessage(error instanceof Error && error.message.includes("주세요") ? error.message : "파일 준비에 실패했습니다. 다시 시도해 주세요.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <section className="mx-auto max-w-xl space-y-5 px-4 py-8">
    <h1 className="text-xl font-semibold">교재 청구 대조용 학생번호</h1>
    <p className="text-sm text-muted-foreground">교재 앱에서 내려받은 대조 요청 파일을 선택하면 해당 학생의 원생고유번호 연결 파일만 내려받습니다. 이름·연락처·청구 내용은 조회하거나 저장하지 않습니다.</p>
    <label className="block space-y-2"><span className="block text-sm font-medium">학생번호 대조 요청 파일</span>
      <input type="file" accept=".json,application/json" disabled={pending} className="block w-full text-sm" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void prepare(file);
      }} /></label>
    <p role="status" className="text-sm">{pending ? "요청한 학생번호 확인 중…" : message}</p>
    <p className="text-xs text-muted-foreground">원생고유번호가 없거나 둘 이상에 등록된 경우 교재 앱에서 확인 필요로 표시됩니다. 대조를 마치면 내려받은 파일은 삭제해 주세요.</p>
  </section>;
}
