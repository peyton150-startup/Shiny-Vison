import test from "node:test";
import assert from "node:assert/strict";
import http from "../convex/http.js";
import { save } from "../convex/inventory.js";
import { getFunctionName } from "convex/server";

test("saved tools require existing token, validate input, persist and deduplicate", async t => {
  const old = process.env.SHORTCUT_TOKEN;
  process.env.SHORTCUT_TOKEN = "test-token";
  t.after(()=>{if(old===undefined) delete process.env.SHORTCUT_TOKEN; else process.env.SHORTCUT_TOKEN=old;});
  let row, writes=0, calls=0;
  const db = {query:name=>{assert.equal(name,"inventory");return {unique:async()=>row};},
    insert:async(name,value)=>{writes++;row={_id:"inventory-id",...value};},
    patch:async(id,value)=>{writes++;assert.equal(id,row._id);row={...row,...value};}};
  const handler = http.lookup("/tools","POST")[0]._handler;
  const ctx = {runMutation:async(ref,args)=>{calls++;assert.equal(getFunctionName(ref),"inventory:save");return save._handler({db},args);}};
  const call = (names,token="test-token")=>handler(ctx,new Request("https://example.invalid/tools",{method:"POST",
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({names})}));
  assert.equal(save.isInternal,true);
  assert.equal((await call(["Drill"],"wrong")).status,401);
  assert.equal((await call([""])).status,400);
  assert.equal((await call(["a".repeat(81)])).status,400);
  assert.equal((await call(Array(51).fill("Drill"))).status,400);
  assert.equal((await call(["x".repeat(9000)])).status,413);
  assert.equal(calls,0);
  assert.deepEqual(await (await call([])).json(),[]);
  assert.equal(writes,0);
  assert.deepEqual(await (await call([" Drill ","gloves","drill"])).json(),["Drill","gloves"]);
  assert.equal(writes,1);
  assert.deepEqual(await (await call(["GLOVES"])).json(),["Drill","gloves"]);
  assert.equal(writes,1);
  assert.deepEqual(await (await call(["Wrench"])).json(),["Drill","gloves","Wrench"]);
  assert.deepEqual(await (await call([])).json(),["Drill","gloves","Wrench"]);
  assert.equal(writes,2);
  row.names = Array.from({length:200},(_,i)=>"tool"+i);
  assert.equal((await call(["extra"])).status,409);
  assert.equal(writes,2);
});
