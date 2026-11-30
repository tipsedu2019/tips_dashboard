import { createHmac, timingSafeEqual } from "node:crypto"

const ROLES = new Set(["admin", "staff", "teacher"])
const MAX_PAGE_DATES = 7
const MAX_ROWS = 350
const MAX_TODAY_CLASSES = 1000
const CURSOR_TTL = 15 * 60_000
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const DATE = /^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/u
const HASH = /^[a-f0-9]{64}$/u
const BASE64URL = /^[A-Za-z0-9_-]+$/u
const ERROR = {
  400: "current_conflicts_invalid_cursor",
  401: "current_conflicts_unauthorized",
  403: "current_conflicts_forbidden",
  503: "current_conflicts_unavailable",
}
const KST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" })

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
}
const fail = status => json({ ok: false, error: ERROR[status] }, status)
const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value))
const uuid = value => typeof value === "string" && UUID.test(value)
function day(value) {
  if (typeof value !== "string" || !DATE.test(value) || value.startsWith("0000")) return false
  const t = new Date(value + "T00:00:00.000Z")
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === value
}
function localDay(t) {
  const fields = Object.fromEntries(KST.formatToParts(t).map(({ type, value }) => [type, value]))
  return `${fields.year}-${fields.month}-${fields.day}`
}
const b64 = value => Buffer.from(value, "utf8").toString("base64url")
const mac = (value, secret) => createHmac("sha256", secret).update("tips-current-dated-conflicts-v1\0").update(value).digest()
function signCursor(ctx, scopeDate, after, now, secret) {
  const payload = b64(JSON.stringify([1, ctx.actorId, ctx.role, scopeDate, after, now]))
  return payload + "." + mac(payload, secret).toString("base64url")
}
function readCursor(value, ctx, now, secret) {
  if (!value || value.length > 512) return null
  const pieces = value.split(".")
  if (pieces.length !== 2 || pieces.some(piece => !BASE64URL.test(piece))) return null
  const [payload, tag] = pieces
  const actual = Buffer.from(tag, "base64url")
  const expected = mac(payload, secret)
  if (actual.length !== expected.length || actual.toString("base64url") !== tag || !timingSafeEqual(actual, expected)) return null
  let data
  try {
    if (Buffer.from(payload, "base64url").toString("base64url") !== payload) return null
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch { return null }
  if (!Array.isArray(data) || data.length !== 6) return null
  const [version, actorId, role, scopeDate, after, issued] = data
  return version === 1 && actorId === ctx.actorId && role === ctx.role && day(scopeDate) && day(after)
    && scopeDate === localDay(now) && scopeDate <= after && Number.isSafeInteger(issued) && issued <= now && now - issued <= CURSOR_TTL
    ? { after, scopeDate } : null
}
const classIds = value => Array.isArray(value) && value.length <= MAX_TODAY_CLASSES
  && value.every(uuid) && new Set(value).size === value.length

function discovery(raw, from, after) {
  if (!object(raw) || !["checked", "incomplete", "restricted"].includes(raw.status)
    || !Array.isArray(raw.dates) || raw.dates.length > MAX_PAGE_DATES || raw.asOfDate !== from
    || typeof raw.hasMore !== "boolean"
    || raw.dates.some((d, i) => !day(d) || d < from || (after && d <= after) || (i && d <= raw.dates[i - 1]))
    || (raw.hasMore ? (raw.dates.length !== MAX_PAGE_DATES || raw.nextAfter !== raw.dates.at(-1)) : raw.nextAfter !== null)
    || (!after && (!classIds(raw.visibleClassIds) || typeof raw.visibleClassOverflow !== "boolean" || typeof raw.needsToday !== "boolean"))
    || (raw.status === "restricted" && (raw.dates.length || raw.hasMore
      || (!after && (raw.visibleClassIds.length || raw.visibleClassOverflow || raw.needsToday))))) throw new Error("invalid discovery")
  return raw
}
function validatedRows(raw, dates, includeToday) {
  if (!object(raw) || !Array.isArray(raw.warnings) || raw.warnings.length > MAX_ROWS
    || !Array.isArray(raw.unknownClassIds) || raw.unknownClassIds.length > MAX_ROWS
    || raw.unknownClassIds.some(x => x !== null && !uuid(x))
    || typeof raw.overflow !== "boolean"
    || typeof raw.asOf !== "string" || !Number.isFinite(new Date(raw.asOf).getTime())) throw new Error("invalid rows")
  const today = raw.today
  if (includeToday ? !object(today) || !classIds(today.classIds) || !classIds(today.unknownClassIds)
    || typeof today.overflow !== "boolean" : today !== null) throw new Error("invalid today projection")
  const unique = new Set()
  const rows = raw.warnings.map(row => {
    if (!object(row) || typeof row.key !== "string" || !HASH.test(row.key) || unique.has(row.key)
      || !dates.includes(row.date) || !["teacher", "classroom"].includes(row.type) || !uuid(row.resourceId)
      || !Array.isArray(row.classIds) || row.classIds.length !== 2 || !row.classIds.every(uuid)
      || !Number.isInteger(row.startMinute) || !Number.isInteger(row.endMinute)
      || row.startMinute < 0 || row.endMinute > 1440 || row.startMinute >= row.endMinute)
      throw new Error("invalid warning")
    unique.add(row.key)
    return { key: row.key, date: row.date, type: row.type, resourceId: row.resourceId,
      classIds: [...row.classIds], startMinute: row.startMinute, endMinute: row.endMinute }
  })
  return { rows, today, unknown: raw.unknownClassIds, overflow: raw.overflow, asOf: new Date(raw.asOf).toISOString() }
}
function visibleMap(items, expected) {
  if (!Array.isArray(items) || items.length > expected.length) throw new Error("invalid scope")
  const result = new Map()
  for (const item of items) {
    if (!object(item) || !expected.includes(item.id) || result.has(item.id)
      || typeof item.name !== "string" || item.name.length > 500) throw new Error("invalid label")
    result.set(item.id, item.name)
  }
  return result
}
const ids = values => [...new Set(values)]
function scheduleDisplayRows(rows, type) {
  return rows.map(row => {
    if (!object(row) || row.type !== type || !object(row.source)
      || typeof row.key !== "string" || !row.key
      || !["nextOccurrenceAt", "problem", "ownerLabel", "resolution"].every(name => typeof row[name] === "string")
      || !["overlapStart", "examDate"].every(name => typeof row.source[name] === "string")
      || (type !== "exam" && typeof row.recurrenceDay !== "string")) throw new Error("invalid schedule warning")
    const { key, nextOccurrenceAt, problem, ownerLabel, resolution } = row
    const { overlapStart, examDate } = row.source
    return { key, type, nextOccurrenceAt, recurrenceDay: row.recurrenceDay ?? "", problem, ownerLabel,
      resolution, source: { overlapStart, examDate } }
  })
}
function page(asOf, dated, warnings, nextCursor, schedule) {
  return json({ ok: true, status: "partial", asOf, coverage: {
    dated, weekly: schedule ? "complete" : "not_checked", exam: schedule?.examCoverage ?? "not_checked",
  }, warnings, nextCursor, schedule })
}

export function createCurrentConflictsRouteHandler({ authenticate, discover, load, visibility, loadSchedule, cursorSecret, now = Date.now }) {
  async function scheduleFor(ctx, selection, from, today, signal) {
    // Already filtered by the actor's discovery RLS, then checked again
    // inside the INVOKER projection. Neither this list nor raw worker data
    // is serialized into the client response.
    const visible = new Set(selection.visibleClassIds)
    const partial = selection.status === "restricted" || selection.visibleClassOverflow
      || Boolean(selection.needsToday && !today) || Boolean(today?.overflow)
    try {
      const result = await loadSchedule(ctx, {
        day: from, partial, classIds: today?.classIds.filter(id => visible.has(id)) ?? [],
        unknownClassIds: today?.unknownClassIds.filter(id => visible.has(id)) ?? [],
      }, signal)
      if (!object(result) || typeof result.asOf !== "string" || !Number.isFinite(Date.parse(result.asOf))
        || localDay(new Date(result.asOf)) !== from || !["complete","partial"].includes(result.examCoverage)
        || (partial && result.examCoverage !== "partial") || !Array.isArray(result.teacherConflicts)
        || !Array.isArray(result.classroomConflicts) || !Array.isArray(result.examConflicts)) return null
      const { asOf, teacherConflicts, classroomConflicts, examConflicts, examCoverage } = result
      return { asOf, examCoverage,
        teacherConflicts: scheduleDisplayRows(teacherConflicts, "teacher"),
        classroomConflicts: scheduleDisplayRows(classroomConflicts, "classroom"),
        examConflicts: scheduleDisplayRows(examConflicts, "exam"),
      }
    } catch { return null }
  }
  return async function get(request) {
    const u = new URL(request.url)
    if (u.searchParams.size > 1 || (u.searchParams.size && !u.searchParams.has("cursor"))) return fail(400)
    const token = /^Bearer ([^\s]+)$/iu.exec(request.headers.get("authorization") ?? "")?.[1]
    if (!token) return fail(401)
    try {
      const ctx = await authenticate(token)
      if (!ctx || !uuid(ctx.actorId)) return fail(401)
      if (!ROLES.has(ctx.role)) return fail(403)
      if (typeof cursorSecret !== "string" || cursorSecret.length < 32) return fail(503)
      const start = now(), from = localDay(start)
      const cursor = u.searchParams.has("cursor") ? readCursor(u.searchParams.get("cursor"), ctx, start, cursorSecret) : null
      if (u.searchParams.has("cursor") && !cursor) return fail(400)
      const signal = AbortSignal.timeout(8_000)
      const select = discovery(await discover(ctx, cursor?.after ?? null, signal), from, cursor?.after)
      if (signal.aborted || localDay(now()) !== from) return fail(503)
      const nextCursor = select.hasMore ? signCursor(ctx, from, select.nextAfter, start, cursorSecret) : null
      const includeToday = !cursor && select.needsToday
      if (!select.dates.length && !includeToday) {
        const schedule = !cursor ? await scheduleFor(ctx, select, from, null, signal) : null
        if (signal.aborted || localDay(now()) !== from) return fail(503)
        return page(new Date(start).toISOString(), select.status === "restricted" ? "restricted" :
          select.status === "checked" && !cursor ? "complete" : "partial", [], nextCursor, schedule)
      }
      const found = validatedRows(await load(select.dates, from, signal, includeToday), select.dates, includeToday)
      if (localDay(new Date(found.asOf).getTime()) !== from) return fail(503)
      const classes = ids([...found.rows.flatMap(r => r.classIds), ...found.unknown.filter(Boolean)])
      const teachers = ids(found.rows.filter(r => r.type === "teacher").map(r => r.resourceId))
      const rooms = ids(found.rows.filter(r => r.type === "classroom").map(r => r.resourceId))
      const [allowed, schedule] = await Promise.all([
        visibility(ctx, { classes, teachers, rooms }, signal),
        !cursor ? scheduleFor(ctx, select, from, found.today, signal) : null,
      ])
      const visibleClasses = visibleMap(allowed.classes, classes)
      const visibleTeachers = visibleMap(allowed.teachers, teachers)
      const visibleRooms = visibleMap(allowed.rooms, rooms)
      const warnings = found.rows.flatMap(row => {
        const labels = row.type === "teacher" ? visibleTeachers : visibleRooms
        if (!labels.has(row.resourceId) || row.classIds.some(id => !visibleClasses.has(id))) return []
        return [{ ...row, resourceLabel: labels.get(row.resourceId), classNames: row.classIds.map(id => visibleClasses.get(id)) }]
      })
      const incomplete = Boolean(cursor) || select.status !== "checked" || select.hasMore || found.overflow
        || found.unknown.some(id => id === null || visibleClasses.has(id))
      if (signal.aborted || localDay(now()) !== from) return fail(503)
      return page(found.asOf, incomplete ? "partial" : "complete", warnings, nextCursor, schedule)
    } catch {
      return fail(503)
    }
  }
}
