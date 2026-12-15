"use client"

import { useEffect, useMemo, useState } from "react"
import type { OpsClassOption, OpsTextbookOption } from "./ops-task-service"

type LinkedLoader<T> = (ids: readonly string[], signal: AbortSignal) => Promise<T[]>
export type RegistrationTextbookLoader = LinkedLoader<OpsTextbookOption>
export type RegistrationClassLabelLoader = LinkedLoader<Pick<OpsClassOption, "id" | "label">>
const EMPTY: never[] = []

export function useRegistrationLinkedOptions<T>(
  viewerId: string,
  ids: readonly string[],
  load?: LinkedLoader<T>,
  revision = 0,
) {
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([...new Set(ids)].sort())
  // A → B → A is a new visit. Never display or save with another visit's labels.
  const request = useMemo(() => viewerId && load && key !== "[]"
    ? { viewerId, load, key, revision, attempt }
    : null, [viewerId, load, key, revision, attempt])
  const [result, setResult] = useState<{ request: NonNullable<typeof request>; items: T[] | null } | null>(null)

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const accept = (items: T[] | null) => {
      if (!controller.signal.aborted) setResult({ request, items })
    }
    void request.load(JSON.parse(request.key), controller.signal).then(accept, () => accept(null))
    return () => controller.abort()
  }, [request])

  const current = request && result?.request === request ? result : null
  return {
    items: current?.items ?? EMPTY,
    loading: !!request && !current,
    failed: current?.items === null,
    retry: () => setAttempt(n => n + 1),
  }
}

export function useRegistrationTextbooks(
  viewerId: string,
  ids: readonly string[],
  load?: RegistrationTextbookLoader,
  revision = 0,
) {
  const { items: books, ...state } = useRegistrationLinkedOptions(viewerId, ids, load, revision)
  return { books, ...state }
}
