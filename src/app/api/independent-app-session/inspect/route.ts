import { dependencies } from "@/features/independent-app-session/dashboard"
import { bridgeConfig, redeemBridge } from "@/features/independent-app-session/protocol.mjs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export async function POST(request: Request) {
  return redeemBridge(bridgeConfig(process.env), dependencies, true)(request)
}
