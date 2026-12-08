function normalizedText(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

export function seoulDateTimeInputToIso(value: string) {
  const normalized = normalizedText(value)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) return ""
  const parsed = new Date(`${normalized}:00+09:00`)
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString()
}

export function isoToSeoulDateTimeInput(value: string) {
  const normalized = normalizedText(value)
  if (!normalized) return ""
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) return ""
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(parsed)
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  )
  if (!values.year || !values.month || !values.day || !values.hour || !values.minute) return ""
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}
