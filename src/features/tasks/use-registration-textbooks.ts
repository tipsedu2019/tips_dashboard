"use client"

import { useEffect, useMemo, useState } from "react"
import type { OpsTextbookOption } from "./ops-task-service"

export type RegistrationTextbookLoader = (ids: readonly string[], signal: AbortSignal) => Promise<OpsTextbookOption[]>
const EMPTY: OpsTextbookOption[] = []

export function useRegistrationTextbooks(
  viewerId: string,
  ids: readonly string[],
  load?: RegistrationTextbookLoader,
) {
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([...new Set(ids)].sort())
  // A → B → A is a new visit. Never display or save with another visit's labels.
  const request = useMemo(() => viewerId && load && key !== "[]"
    ? { viewerId, load, key, attempt }
    : null, [viewerId, load, key, attempt])
  const [result, setResult] = useState<{ request: NonNullable<typeof request>; books: OpsTextbookOption[] | null } | null>(null)

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const accept = (books: OpsTextbookOption[] | null) => {
      if (!controller.signal.aborted) setResult({ request, books })
    }
    void request.load(JSON.parse(request.key), controller.signal).then(accept, () => accept(null))
    return () => controller.abort()
  }, [request])

  const current = request && result?.request === request ? result : null
  return {
    books: current?.books ?? EMPTY,
    loading: !!request && !current,
    failed: current?.books === null,
    retry: () => setAttempt(n => n + 1),
  }
}
