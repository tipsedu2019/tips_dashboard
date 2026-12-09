export const independentAppUrls = {
  todo: "https://tipsedu.co.kr/todo",
  textbooks: "https://tipsedu.co.kr/textbooks",
  bookcover: "https://tipsedu.co.kr/bookcovermaker",
  academicCalendar: "https://tipsedu.co.kr/academic-calendar",
  wordRetest: "https://tipsedu.co.kr/word-retest",
  englishStudio: "https://tipsedu.co.kr/test-gen",
} as const

const textbookTabs = ["master", "requests", "purchase", "sales", "inventory"] as const
type TextbookTab = (typeof textbookTabs)[number]

export function textbookAppUrl(tab?: TextbookTab) {
  return tab ? `${independentAppUrls.textbooks}/${tab}` : independentAppUrls.textbooks
}

type LegacyQuery = Record<string, string | string[] | undefined>

export function resolveLegacyTextbookPage(query: LegacyQuery) {
  const tab = textbookTabs.find((value) => value === query.textbookTab) ?? "master"
  const href = textbookAppUrl(tab)
  const kind = query.textbookDetailKind
  const id = query.textbookDetail
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { href }
  if (kind === "master" && tab === "master") return { href, detail: { kind, id } as const }
  if (kind === "sale" && tab === "sales") return { href, detail: { kind, id } as const }
  if (kind === "purchase" && (tab === "requests" || tab === "purchase")) {
    return { href, detail: { kind, id, mode: tab === "requests" ? "request" : "order" } as const }
  }
  return { href }
}

export type LegacyTextbookDetail = NonNullable<ReturnType<typeof resolveLegacyTextbookPage>["detail"]>

export function legacyTextbookRedirect(params: URLSearchParams, forcedTab?: TextbookTab) {
  const one = (key: string) => {
    const values = params.getAll(key)
    return values.length === 1 ? values[0] : undefined
  }
  const textbookTab = forcedTab ?? one("textbookTab") ?? "master"
  const { href, detail } = resolveLegacyTextbookPage({
    textbookTab,
    textbookDetailKind: one("textbookDetailKind"),
    textbookDetail: one("textbookDetail"),
  })
  if (!detail) return href
  const history = new URLSearchParams({ textbookTab, textbookDetailKind: detail.kind, textbookDetail: detail.id })
  return `/admin/textbooks/history?${history}`
}
