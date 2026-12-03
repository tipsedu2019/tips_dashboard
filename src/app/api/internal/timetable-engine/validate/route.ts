import { evaluateSchedulePush } from "@/features/academic/timetable-validation-engine";
import { createTimetableEngineHandler } from "@/features/academic/server/timetable-engine-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// No DB clients, dashboard authentication, student data or persistence here.
// Deploy with an engine-only token; unset configuration is explicitly unavailable.
export const POST = createTimetableEngineHandler({
  token: process.env.TIMETABLE_VALIDATION_RECEIVER_TOKEN,
  evaluate: evaluateSchedulePush,
});
