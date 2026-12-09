const b64 = /^[A-Za-z0-9_-]{43}$/
const jwt = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/
const secret = /^Bearer ([A-Za-z0-9_-]{43,86})$/
const staff = new Set(['admin', 'staff', 'assistant', 'teacher'])
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
const productionRouter = 'https://tipsedu.co.kr'
const productionUpstream = 'https://tipsdashboard.vercel.app'
const legacyRetestCallback = 'https://tips-word-retest.vercel.app/auth/dashboard/callback'
const mountedRetestCallback = productionRouter + '/word-retest/auth/dashboard/callback'
const fail = status => Response.json({ error: 'independent_app_session_unavailable' }, { status, headers })
const ok = value => Response.json(value, { headers })
function https(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.href !== value) return null
    return url
  } catch { return null }
}
export function bridgeConfig(env) {
  const configured = https(env.INDEPENDENT_APPS_DASHBOARD_ORIGIN + '/')
  const endpoint = https(env.INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL)
  const callbacks = endpoint && endpoint.pathname === '/auth/dashboard/callback' && endpoint.origin !== configured?.origin
    ? { vocab: endpoint.href }
    : {}
  const mountedCallback = configured?.origin === productionRouter && callbacks.vocab === legacyRetestCallback
    ? mountedRetestCallback : undefined
  return configured && configured.pathname === '/' ? { dashboardOrigin: configured.origin, callbacks, mountedCallback } : null
}
// The academy's public Vercel router rewrites to this exact origin.
 // A forwarding header is never authority. Issue still requires the canonical
 // browser Origin; redeem/inspect still require an origin-less machine request.
const acceptedServerOrigin = (url, canonical) => {
 const requestOrigin = new URL(url).origin
 return requestOrigin === canonical || (canonical === productionRouter && requestOrigin === productionUpstream)
}
const own = (o, k) => Object.hasOwn(o, k)
async function json(request, keys, optional=[]) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return null
  const stream = request.body?.getReader()
  if (!stream) return null
  let len = 0, body = ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (;;) {
      const { value, done } = await stream.read()
      if (done) break
      len += value.byteLength
      if (len > 1024) { await stream.cancel(); return null }
      body += decoder.decode(value, { stream: true })
    }
    const parsed = JSON.parse(body + decoder.decode())
    return parsed && !Array.isArray(parsed) &&
      Object.keys(parsed).every(k => [...keys,...optional].includes(k) && typeof parsed[k] === 'string') &&
      keys.every(k => own(parsed, k)) ? parsed : null
  } catch { return null }
}
const parseAuth = (request, pattern) => {
  const value = request.headers.get('authorization') ?? ''
  return value.length <= 8192 ? pattern.exec(value)?.[1] : undefined
}
export function issueBridge(config, deps) {
  return async request => {
    if (!config) return fail(503)
    if (request.method !== 'POST' || request.headers.get('origin') !== config.dashboardOrigin ||
      !acceptedServerOrigin(request.url, config.dashboardOrigin)) return fail(403)
    const bearer = parseAuth(request, jwt)
    if (!bearer) return fail(401)
    const p = await json(request, ['app', 'challenge'], ['callbackMode'])
    if (!p || !own(config.callbacks, p.app) || !b64.test(p.challenge)) return fail(400)
    const callback = p.callbackMode === undefined ? config.callbacks[p.app] :
      p.app === 'vocab' && p.callbackMode === 'mounted' && config.mountedCallback === mountedRetestCallback ? mountedRetestCallback : null
    if (!callback) return fail(400)
    try {
      // getUser (not getSession) validates the bearer against canonical Dashboard Auth.
      const id = await deps.authenticate(bearer, request.signal)
      if (!id) return fail(401)
      const code = await deps.issue({ bearer, verifiedId: id, app: p.app, challenge: p.challenge }, request.signal)
      if (!b64.test(code ?? '')) return fail(403)
      return ok({ code, callback, expiresIn: 60 })
    } catch { return fail(503) }
  }
}
export function parseBridgeMessage(data, origin, callbacks) {
  if (!data || typeof data !== 'object' || Object.keys(data).length !== 4 ||
      !['type','app','state','challenge'].every(k => own(data,k) && typeof data[k] === 'string') ||
      data.type !== 'tips-independent-session-request-v1' || !own(callbacks,data.app) ||
      new URL(callbacks[data.app]).origin !== origin || !b64.test(data.challenge) || !b64.test(data.state)) return null
  return { app: data.app, challenge: data.challenge, state: data.state }
}
// For a top-level mobile handoff only. Fragments are never sent to the
// server; values still require the app's one-time PKCE verifier and cookie.
export function parseTopLevelBridgeFragment(hash, callbacks, mountedCallback) {
  if (typeof hash !== "string" || hash.length > 160 || !own(callbacks ?? {}, "vocab")) return null
  if (hash.startsWith("#retest-mounted-v1=")) {
    const mounted = /^#retest-mounted-v1=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(hash)
    return mounted && mountedCallback === mountedRetestCallback
      ? { app: "vocab", state: mounted[1], challenge: mounted[2], callbackMode: /** @type {"mounted"} */ ("mounted") } : null
  }
  const match = /^#retest-v1=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(hash)
  if (!match) return null
  return parseBridgeMessage({ type: "tips-independent-session-request-v1", app: "vocab",
    state: match[1], challenge: match[2] }, new URL(callbacks.vocab).origin, callbacks)
}
export function redeemBridge(config, deps, inspect = false) {
  return async request => {
    if (!config) return fail(503)
    // This is never a browser callback. Only an independent-app backend may call it.
    if (request.method !== 'POST' || request.headers.has('origin') ||
       !acceptedServerOrigin(request.url, config.dashboardOrigin)) return fail(403)
    const key = parseAuth(request, secret)
    if (!key) return fail(401)
    const p = await json(request, inspect ? ['app','grant'] : ['app','code','verifier'])
    if (!p || !own(config.callbacks, p.app) || (inspect ? !uuid.test(p.grant) : !b64.test(p.code) || !b64.test(p.verifier))) return fail(400)
    try {
      const claim = inspect
        ? await deps.inspect({ key, app: p.app, grant: p.grant }, request.signal)
        : await deps.redeem({ key, app: p.app, code: p.code, verifier: p.verifier }, request.signal)
      if (!claim || !uuid.test(claim.id ?? '') || !uuid.test(claim.sessionId ?? '') || !staff.has(claim.role) ||
        !/^[0-9a-f]{64}$/.test(claim.roleVersion ?? '') || !Array.isArray(claim.teacherCatalogIds) ||
        claim.teacherCatalogIds.length > 32 || (claim.role !== 'teacher' && claim.teacherCatalogIds.length !== 0) ||
        claim.teacherCatalogIds.some((id, i, ids) => typeof id !== 'string' || !uuid.test(id) || (i > 0 && ids[i - 1] >= id))) return fail(401)
      return ok({ id: claim.id, role: claim.role, sessionId: claim.sessionId, teacherCatalogIds: claim.teacherCatalogIds, roleVersion: claim.roleVersion })
    } catch { return fail(503) }
  }
}
