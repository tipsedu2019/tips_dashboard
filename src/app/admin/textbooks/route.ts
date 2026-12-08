import { legacyTextbookRedirect } from "@/lib/independent-app-links"

export function GET(request: Request) {
  return new Response(null, {
    status: 307,
    headers: {
      Location: legacyTextbookRedirect(new URL(request.url).searchParams),
      "Cache-Control": "no-store",
    },
  })
}
