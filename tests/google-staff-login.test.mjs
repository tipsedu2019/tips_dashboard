import assert from "node:assert/strict"
import test from "node:test"
import { isGoogleStaff, storeGoogleReturn, takeGoogleReturn, completeGoogleStaffLogin } from "../src/lib/google-staff-login.ts"

const id = 'fixture-profile'
const email = 'fixture@gmail.com'
const user = { id, email, email_confirmed_at: 'fixture-date', identities: [{
  provider: 'google', user_id: id, identity_data: { email, email_verified: true },
}] }
const profile = { id, email, role: 'teacher' }

test("a Google employee must match the exact pre-existing profile, verified identity and staff role", () => {
  for (const role of ['admin','staff','teacher','assistant']) {
    assert.equal(isGoogleStaff(user, { ...profile, role }), true)
  }
  assert.equal(isGoogleStaff(user, { ...profile, role: 'viewer' }), false)
  assert.equal(isGoogleStaff(user, null), false)
  const external = "fixture@outside.example"
  assert.equal(isGoogleStaff({ ...user, email: external, identities: [{ ...user.identities[0],
    identity_data: { email: external, email_verified: true } }] }, { ...profile, email: external }), false)
  assert.equal(isGoogleStaff(user, { ...profile, id: 'other' }), false)
  assert.equal(isGoogleStaff(user, { ...profile, email: 'fixture@example.com' }), false)
  assert.equal(isGoogleStaff({ ...user, email_confirmed_at: null }, profile), false)
  assert.equal(isGoogleStaff({ ...user, identities: [{ ...user.identities[0], provider: 'email' }] }, profile), false)
  assert.equal(isGoogleStaff({ ...user, identities: [{ ...user.identities[0],
    identity_data: { email, email_verified: false } }] }, profile), false)
})

test("return path is tab-local and consumed once, expired or malformed state is not used", () => {
  const map = new Map()
  const storage = { setItem: (k,v) => map.set(k,v), getItem: k => map.get(k), removeItem: k => map.delete(k) }
  storeGoogleReturn(storage, '/admin/registration')
  assert.equal(takeGoogleReturn(storage), '/admin/registration')
  assert.equal(takeGoogleReturn(storage), null)
  map.set('tips-dashboard-google-return', JSON.stringify({path:'/admin',expires:1}))
  assert.equal(takeGoogleReturn(storage), null)
  map.set('tips-dashboard-google-return','invalid')
  assert.equal(takeGoogleReturn(storage), null)
})

function workflow({staff = profile, authError = null, profileError = null, setError = null} = {}) {
  const seen = []
  const query = { select(columns) { seen.push(columns); return this },
    eq(field,value) { seen.push([field,value]); return this },
    abortSignal() { return this },
    async maybeSingle() { return {data:staff,error:profileError} } }
  return {seen, oauth: {auth: {async exchangeCodeForSession(code) {
    seen.push(code)
    return {error:authError,data:{user,session:{access_token:'fixture-access',refresh_token:'fixture-refresh'}}}
  }},from(name) { seen.push(name); return query }},
  dashboard:{auth:{async setSession(tokens){
    seen.push(tokens)
    return {error:setError,data:{session:setError?null:{}}}
  }}}}
}

test("only a successful exact employee lookup permits adopting the scoped session", async () => {
  const ok = workflow()
  assert.equal(await completeGoogleStaffLogin(ok.oauth,ok.dashboard,'fixture-code'),null)
  assert.deepEqual(ok.seen, ['fixture-code','profiles','id,email,role',['id',id],
    {access_token:'fixture-access',refresh_token:'fixture-refresh'}])
  for (const config of [{staff:null},{staff:{...profile,role:'viewer'}},{profileError:{}}]) {
    const blocked = workflow(config)
    assert.equal(await completeGoogleStaffLogin(blocked.oauth,blocked.dashboard,'fixture-code'),'staff')
    assert.equal(blocked.seen.length,4)
  }
  const invalid = workflow({authError:{}})
  assert.equal(await completeGoogleStaffLogin(invalid.oauth,invalid.dashboard,'fixture-code'),'oauth')
  assert.equal(invalid.seen.length,1)
  const adopt = workflow({setError:{}})
  assert.equal(await completeGoogleStaffLogin(adopt.oauth,adopt.dashboard,'fixture-code'),'oauth')
})
