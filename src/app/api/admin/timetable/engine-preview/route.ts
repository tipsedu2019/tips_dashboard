import { createTimetableDashboardEngineRelay } from "@/features/academic/server/timetable-dashboard-engine-relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = createTimetableDashboardEngineRelay();
