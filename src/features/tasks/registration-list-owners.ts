import type { RegistrationSubject } from "./registration-track-service"

// Route keys describe the six filter choices. They never identify a profile
// for a read or assignment. Only a verified catalog link can do that.
export const REGISTRATION_LIST_OWNERS = [
  { key: "english-1", subject: "영어", label: "강부희" },
  { key: "english-2", subject: "영어", label: "김민경" },
  { key: "english-3", subject: "영어", label: "정보영" },
  { key: "math-1", subject: "수학", label: "강정은" },
  { key: "math-2", subject: "수학", label: "양소윤" },
  { key: "science-1", subject: "과학", label: "김법균" },
] as const

export const EXCLUDED_REGISTRATION_DIRECTOR_NAMES = new Set<string>(["임현준"])

export function isSelectableRegistrationDirectorName(name: string | null | undefined): boolean {
  const normalized = String(name ?? "").trim()
  return Boolean(normalized) && !EXCLUDED_REGISTRATION_DIRECTOR_NAMES.has(normalized)
}

export type RegistrationNamedOwner = typeof REGISTRATION_LIST_OWNERS[number]
export type RegistrationOwnerScope = "mine" | "all" | RegistrationNamedOwner["key"]
export type RegistrationSubjectScope = "all" | RegistrationSubject

export function registrationListSubject(value: string | null): RegistrationSubjectScope {
  return value === "영어" || value === "수학" || value === "과학" ? value : "all"
}

export function registrationNamedOwner(value: string | null) {
  return REGISTRATION_LIST_OWNERS.find(owner => owner.key === value)
}

export function registrationOwnerForSubject(value: RegistrationOwnerScope, subject: RegistrationSubjectScope) {
  const owner = registrationNamedOwner(value)
  return owner && subject !== "all" && subject !== owner.subject ? "all" : value
}

export type RegistrationListScope = { subject: RegistrationSubjectScope; owner: RegistrationOwnerScope }

export function isRegistrationListScope(value: unknown): value is RegistrationListScope {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== 2 || !Object.prototype.hasOwnProperty.call(value, "owner")
    || !Object.prototype.hasOwnProperty.call(value, "subject")) return false
  const { subject, owner } = value as Record<string, unknown>
  if (typeof subject !== "string" || registrationListSubject(subject) !== subject || typeof owner !== "string") return false
  if (owner === "all" || owner === "mine") return true
  const named = registrationNamedOwner(owner)
  return Boolean(named && (subject === "all" || named.subject === subject))
}
