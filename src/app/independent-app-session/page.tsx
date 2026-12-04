import { bridgeConfig } from "@/features/independent-app-session/protocol.mjs"
import { BridgeClient } from "./bridge-client"

export const dynamic = "force-dynamic"
export default function IndependentAppSessionPage() {
  const config = bridgeConfig(process.env)
  if (!config || !Object.keys(config.callbacks).length) return <main>연결할 수 있는 앱이 없습니다.</main>
  return <BridgeClient callbacks={config.callbacks} />
}
