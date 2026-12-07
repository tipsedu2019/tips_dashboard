import { dependencies } from "@/features/independent-app-session/dashboard"
import { bridgeConfig, issueBridge } from "@/features/independent-app-session/protocol.mjs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export async function POST(request: Request) {
  return issueBridge(bridgeConfig(process.env), dependencies)(request)
}
