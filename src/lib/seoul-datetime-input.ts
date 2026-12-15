function normalizedText(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

export function seoulDateTimeInputToIso(value: string) {
  const normalized = normalizedText(value)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) return ""
  if (toSeoulDateTimeDraft(normalized) !== normalized) return ""
  const parsed = new Date(`${normalized}:00+09:00`)
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString()
}

// Editing other fields must not round a stored instant merely because the picker displays minutes.
export function preserveUnchangedSeoulDateTime(value: string, original: string | null | undefined) {
  return value && original && value === toSeoulDateTimeDraft(original) ? original : value
}

export function isoToSeoulDateTimeInput(value: string) {
  const normalized = normalizedText(value)
  if (!normalized) return ""
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) return ""
  return formatSeoulMinute(parsed)
}

const EXACT_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const SEOUL_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

export function toSeoulDateTimeDraft(value: string | null | undefined) {
  const raw = String(value || "").trim()
  if (EXACT_TIME.test(raw)) return raw
  // Only an explicit offset denotes an instant. In particular, parsing a bare
  // date as UTC midnight would manufacture a 09:00 time in Seoul.
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i)
  if (!match) return ""
  const [, day, time, offset] = match
  if (day.startsWith("0000-") || (time && !EXACT_TIME.test(time))) return ""
  const calendarDay = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== day) return ""
  if (!time) return day
  if (!offset) return `${day}T${time}`
  const zone = offset.length === 3 ? `${offset}:00` : offset
  const date = new Date(`${day}T${time}${zone}`)
  if (Number.isNaN(date.getTime())) return ""
  return formatSeoulMinute(date)
}

function formatSeoulMinute(date: Date) {
  const parts = SEOUL_DATETIME_FORMATTER.formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((item) => item.type === type)?.value || ""
  )
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`
}
