import { seoulDateTimeInputToIso, toSeoulDateTimeDraft } from "../../lib/seoul-datetime-input.ts"
import { isExactOffsetTimestamp } from "./registration-appointment-calendar-model.ts"
import { normalizeRegistrationLevelTestPlace } from "./registration-level-test-place.ts"
import type { OpsRegistrationAppointment, OpsRegistrationConsultation } from "./registration-track-service"

export type RegistrationVisitAppointment = {
  scheduledAt: string // Seoul wall clock, YYYY-MM-DDTHH:mm, including explicit midnight
  place: string
  appointmentId: string | null
  notificationRevision: number | null
}

export function normalizeRegistrationVisitAppointment(input: unknown): RegistrationVisitAppointment | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null
  const { scheduledAt, place, appointmentId, notificationRevision } = input as RegistrationVisitAppointment
  if (typeof scheduledAt !== "string" || scheduledAt.trim() !== scheduledAt || !seoulDateTimeInputToIso(scheduledAt)
    || typeof place !== "string" || !place.trim()) return null

  // A historical venue can only be echoed alongside its locked parent. New bookings
  // always use the same two branches as a level test.
  if (appointmentId === null) {
    if (notificationRevision !== null || !normalizeRegistrationLevelTestPlace(place)) return null
  } else if (typeof appointmentId !== "string" || !appointmentId.trim()
    || !Number.isSafeInteger(notificationRevision) || !notificationRevision || notificationRevision < 1) return null
  return { scheduledAt, place: place.trim(), appointmentId, notificationRevision }
}

export function readRegistrationVisitAppointment(
  taskId: string,
  trackId: string,
  consultation: OpsRegistrationConsultation | null,
  appointment: OpsRegistrationAppointment | null,
) {
  if (!appointment || !consultation || appointment.taskId !== taskId || consultation.trackId !== trackId
    || consultation.mode !== "visit" || consultation.status !== "scheduled" || consultation.appointmentId !== appointment.id
    || appointment.kind !== "visit_consultation" || appointment.status !== "scheduled"
    || !isExactOffsetTimestamp(appointment.scheduledAt)) return null
  const scheduledAt = toSeoulDateTimeDraft(appointment.scheduledAt)
  if (Date.parse(appointment.scheduledAt) !== Date.parse(seoulDateTimeInputToIso(scheduledAt))) return null
  return normalizeRegistrationVisitAppointment({
    scheduledAt,
    place: appointment.place,
    appointmentId: appointment.id,
    notificationRevision: appointment.notificationRevision,
  })
}
