import assert from "node:assert/strict";
import test from "node:test";
import { createAgentApiHandler } from "../src/features/agent-api/server/http.ts";
import { agentOpenApi } from "../src/features/agent-api/server/openapi.ts";

const after = "12345678-1234-4000-8000-123456789012";
const header = { authorization: "Bearer tips_agent_" + "1".repeat(64) };
function setup(dataOverride) {
  const calls = [];
  const handler = createAgentApiHandler({ enabled: () => true, rpc: async (name, args) => {
    calls.push({name, args});
    return { data: {data: dataOverride ?? {items: [], page: args.p_input.page, pageSize: 20, nextCursor: null, pageLimitReached: false}}, error: null };
  }});
  return {calls, get: (query, headers = header) => handler(new Request("https://fixture.invalid/api/v1/classes?" + query, {headers}), ["classes"]) };
}

test("compact list uses the existing authenticated, rate-limited classes action", async () => {
  const {calls, get} = setup();
  assert.equal((await get("view=compact")).status,200);
  assert.deepEqual(calls[0].args.p_input, {view:"compact", page:1});
  assert.equal((await get("view=compact&page=2&after=" + after)).status,200);
  assert.equal(calls[1].name,"agent_api_v1"); assert.equal(calls[1].args.p_action,"classes");
  assert.deepEqual(calls[1].args.p_input, {view:"compact",page:2,after});
  assert.equal((await get("view=compact",{})).status,401); assert.equal(calls.length,2);
});

test("compact paging cannot request offsets, broad filters, or alter size", async () => {
  const {calls, get} = setup();
  for (const q of ["search=x","status=수강","pageSize=21","offset=100","page=0","page=2","page=01","after="+after,"after=x&page=2","page=101&after="+after,"page=2&page=3&after="+after]) {
    assert.equal((await get("view=compact&"+q)).status,400,q);
  }
  assert.equal(calls.length,0);
});

test("legacy clients keep their previous query and OpenAPI documents both response contracts", async () => {
  const {calls, get} = setup(); assert.equal((await get("search=A&page=2")).status,200);
  assert.deepEqual(calls[0].args.p_input,{search:"A",page:2});
  const spec = agentOpenApi.paths["/classes"].get;
  assert.ok(spec.parameters.some(p => p.name === "view"));
  assert.ok(spec.parameters.some(p => p.name === "after"));
  assert.ok(agentOpenApi.components.schemas.ClassPage.required.includes("total"));
  assert.deepEqual(agentOpenApi.components.schemas.CompactClassPage.properties.items.items.required,["id","name"]);
  assert.deepEqual(agentOpenApi.components.schemas.ClassifiedCompactClassPage.properties.items.items.required,["id","name","subject","grade"]);
  assert.ok(agentOpenApi.components.schemas.ClassListResult.anyOf.some(variant => variant.$ref.endsWith("/ClassifiedCompactClassPage")));
});

test("compact response fails closed on a legacy or unrecognized database response", async () => {
  const {get} = setup({items:[{id:after,name:"Example",weeklySlots:[]}],total:1,page:1,pageSize:20});
  const response=await get("view=compact");
  assert.equal(response.status,503);
  assert.deepEqual((await response.json()).data,null);
});
