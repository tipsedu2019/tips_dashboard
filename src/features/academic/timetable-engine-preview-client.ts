import { supabase } from "@/lib/supabase";
import type { EngineResult } from "./server/timetable-engine-transport.ts";
import type { PresetPush } from "./timetable-engine-push.ts";

export const timetableEnginePreviewEnabled = process.env.NEXT_PUBLIC_TIMETABLE_VALIDATION_PREVIEW === "true";

/** This preview never writes, refreshes the whole board or participates in saving. */
export async function requestPresetEnginePreview(payload: PresetPush): Promise<EngineResult> {
  if (!timetableEnginePreviewEnabled || !supabase) throw Error("timetable_engine_unavailable");
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session?.access_token) throw Error("timetable_engine_unavailable");
  const response = await fetch("/api/admin/timetable/engine-preview", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { authorization: `Bearer ${session.access_token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(3500),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw Error("timetable_engine_unavailable");
  return await response.json() as EngineResult;
}
