import { textbookAppUrl } from "@/lib/independent-app-links"

export function GET() {
  return new Response(null, {
    status: 307,
    headers: { Location: textbookAppUrl("requests"), "Cache-Control": "no-store" },
  })
}
