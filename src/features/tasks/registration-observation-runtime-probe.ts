import {
  normalizeRegistrationObservationRuntimeState,
  type RegistrationObservationRuntimeState,
} from "./registration-observation-model.ts"

export type RegistrationObservationRpcResult = Readonly<{
  data: unknown
  error: unknown
}>

export type RegistrationObservationRpcRequest = PromiseLike<RegistrationObservationRpcResult> & {
  abortSignal: (signal: AbortSignal) => RegistrationObservationRpcRequest
  retry: (enabled: boolean) => RegistrationObservationRpcRequest
}

export type RegistrationObservationRuntimeProbeClient = {
  rpc: (name: string) => RegistrationObservationRpcRequest
}

const REGISTRATION_OBSERVATION_RUNTIME_VERSION_RPC = "registration_observation_runtime_version"
const REGISTRATION_OBSERVATION_REQUEST_TIMEOUT_MS = 12_000
const REGISTRATION_OBSERVATION_CACHE_TTL_MS = 5 * 60_000

export type RegistrationObservationRuntimeProbe = {
  probe: () => Promise<RegistrationObservationRuntimeState>
  reset: () => void
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return ""
  return String(error.code || "").trim().toUpperCase()
}

function errorMessage(error: unknown) {
  if (!error || typeof error !== "object" || !("message" in error)) return ""
  return String(error.message || "").trim().toLowerCase()
}

export function isRegistrationObservationFunctionMissing(
  error: unknown,
  functionName: string,
) {
  const code = errorCode(error)
  if (code !== "PGRST202" && code !== "42883") return false
  const escapedName = functionName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(^|[^a-z0-9_])${escapedName}(?=$|[^a-z0-9_])`, "i")
    .test(errorMessage(error))
}

function executeProbeRequest(request: RegistrationObservationRpcRequest) {
  return request
    .abortSignal(AbortSignal.timeout(REGISTRATION_OBSERVATION_REQUEST_TIMEOUT_MS))
    .retry(false)
}

export async function probeRegistrationObservationRuntime(
  client: RegistrationObservationRuntimeProbeClient,
): Promise<RegistrationObservationRuntimeState> {
  const { data, error } = await executeProbeRequest(
    client.rpc(REGISTRATION_OBSERVATION_RUNTIME_VERSION_RPC),
  )
  if (error) {
    if (isRegistrationObservationFunctionMissing(error, REGISTRATION_OBSERVATION_RUNTIME_VERSION_RPC)) {
      return { runtimeVersion: 0, available: false }
    }
    throw error
  }
  return normalizeRegistrationObservationRuntimeState(data)
}

export function createRegistrationObservationRuntimeProbe(
  client: RegistrationObservationRuntimeProbeClient,
  options: { maxAgeMs?: number; now?: () => number } = {},
): RegistrationObservationRuntimeProbe {
  let cachedState: RegistrationObservationRuntimeState | null = null
  let cachedAt = 0
  let inFlight: Promise<RegistrationObservationRuntimeState> | null = null
  let generation = 0
  const maxAgeMs = options.maxAgeMs ?? REGISTRATION_OBSERVATION_CACHE_TTL_MS
  const now = options.now ?? Date.now

  function reset() {
    generation += 1
    cachedState = null
    cachedAt = 0
    inFlight = null
  }

  function probe() {
    if (cachedState && now() - cachedAt < maxAgeMs) {
      return Promise.resolve(cachedState)
    }
    if (inFlight) return inFlight

    const requestGeneration = generation
    const request = probeRegistrationObservationRuntime(client)
      .then((state) => {
        if (requestGeneration === generation) {
          cachedState = state
          cachedAt = now()
        }
        return state
      })
      .finally(() => {
        if (inFlight === request) inFlight = null
      })
    inFlight = request
    return request
  }

  return { probe, reset }
}
