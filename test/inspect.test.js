import test from "node:test";
import assert from "node:assert/strict";
import http from "../convex/http.js";

const handler = http.lookup("/inspect", "POST")[0]._handler;
const token = "test-shortcut-token";
const mp4 = Buffer.from([0,0,0,24, ...Buffer.from("ftypisom"), 0,0,0,0]).toString("base64");
const jpeg = Buffer.from([255,216,255,224,0,0,0,0,0,0,0,0]).toString("base64");
const call = (body = {object:"pencil", media:mp4}, auth = token) =>
  handler({}, new Request("https://example.invalid/inspect", {
    method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer " + auth},
    body:JSON.stringify(body)
  }));

test("inspect route: fail closed and forward only valid input", async t => {
  const original = globalThis.fetch;
  const oldToken = process.env.SHORTCUT_TOKEN, oldKey = process.env.NVIDIA_API_KEY;
  process.env.SHORTCUT_TOKEN = token;
  process.env.NVIDIA_API_KEY = "test-nvidia-key";
  let calls = 0, sent, mode = "ok", upstream;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "https://integrate.api.nvidia.com/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer test-nvidia-key");
    sent = JSON.parse(options.body);
    assert.equal(options.headers.Accept, sent.stream ? "text/event-stream" : "application/json");
    if (mode === "stream") return new Response(new ReadableStream({start(c){upstream=c;}}), {headers:{"Content-Type":"text/event-stream"}});
    if (mode === "rate") return new Response("", {status:429});
    if (mode === "reject") return new Response("private upstream detail", {status:400});
    if (mode === "auth") return new Response("private upstream detail", {status:401});
    if (mode === "server") return new Response("private upstream detail", {status:503});
    if (mode === "screening") return Response.json({error:{message:"content safety screening is temporarily unavailable"}}, {status:503});
    if (mode === "malformed") return new Response("not JSON");
    if (mode === "error") throw Error("test-nvidia-key");
    return Response.json({choices:[{finish_reason:mode === "truncated" ? "length" : "stop", message:{content:"pencil: DETECTED"}}]});
  };
  t.after(() => {
    globalThis.fetch = original;
    if (oldToken === undefined) delete process.env.SHORTCUT_TOKEN; else process.env.SHORTCUT_TOKEN = oldToken;
    if (oldKey === undefined) delete process.env.NVIDIA_API_KEY; else process.env.NVIDIA_API_KEY = oldKey;
  });

  await t.test("unauthorized never invokes NVIDIA", async () => {
    assert.equal((await call(undefined,"wrong")).status,401);
    assert.equal(calls,0);
  });
  await t.test("rejects missing configuration", async () => {
    delete process.env.NVIDIA_API_KEY;
    assert.equal((await call()).status,503);
    process.env.NVIDIA_API_KEY = "test-nvidia-key";
    assert.equal(calls,0);
  });
  await t.test("rejects invalid JSON, missing object, invalid media and MOV", async () => {
    const malformed = new Request("https://example.invalid/inspect", {method:"POST", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{"});
    assert.equal((await handler({},malformed)).status,400);
    assert.equal((await call({object:"",media:mp4})).status,400);
    assert.equal((await call({object:"pencil",media:"invalid base64!!"})).status,400);
    const mov = Buffer.from([0,0,0,24,...Buffer.from("ftypqt  "),0,0,0,0]).toString("base64");
    assert.equal((await call({object:"pencil",media:mov})).status,415);
    assert.equal(calls,0);
  });
  await t.test("rejects oversize body without trusting Content-Length", async () => {
    assert.equal((await call({object:"pencil",media:"A".repeat(4_300_001)})).status,413);
    assert.equal(calls,0);
  });
  await t.test("sends native video exactly once", async () => {
    const response = await call();
    assert.equal(response.status,200);
    assert.match(await response.text(), /pencil: DETECTED/);
    assert.equal(sent.model,"nvidia/nemotron-3.5-super-vl-120b-a12b");
    assert.equal(sent.reasoning_budget,undefined);
    assert.equal(sent.stream,false);
    assert.deepEqual(sent.chat_template_kwargs,{enable_thinking:false});
    assert.equal(sent.messages[1].content[1].video_url.url,"data:video/mp4;base64,"+mp4);
    assert.equal(calls,1);
  });
  await t.test("JPEG fallback", async () => {
    assert.equal((await call({object:"pencil",media:jpeg,mime:"image/jpeg"})).status,200);
    assert.equal(sent.messages[1].content[1].image_url.url,"data:image/jpeg;base64,"+jpeg);
  });
  await t.test("upstream failure, rate limit, and truncation do not claim detection", async () => {
    mode = "rate"; assert.equal((await call()).status,429);
    mode = "reject"; const rejected = await call(); assert.equal(rejected.status,424);
    const error = await rejected.text();
    assert.match(error,/NVIDIA rejected the request \(HTTP 400\)/);
    assert.doesNotMatch(error,/private upstream detail/);
    mode = "auth"; const auth = await call(); assert.equal(auth.status,424);
    assert.match(await auth.text(),/HTTP 401.*API key and model access/);
    mode = "server"; const server = await call(); assert.equal(server.status,424);
    assert.match(await server.text(),/HTTP 503.*server error/);
    mode = "screening"; const screening = await call(); assert.equal(screening.status,424);
    assert.match(await screening.text(),/screening service temporarily unavailable/);
    mode = "malformed"; const malformed = await call(); assert.equal(malformed.status,424);
    assert.match(await malformed.text(),/NVIDIA response failed/);
    mode = "error"; const failed = await call(); assert.equal(failed.status,424);
    assert.doesNotMatch(await failed.text(),/test-nvidia-key/);
    mode = "truncated"; assert.equal((await call()).status,424);
  });
  await t.test("stream relays answer chunks before completion, not reasoning", {timeout:3000}, async () => {
    mode = "stream";
    const res = await call({object:"pencil", media:jpeg, mime:"image/jpeg", stream:true});
    assert.match(res.headers.get("Content-Type"), /application\/x-ndjson/);
    assert.equal(sent.stream,true);
    const reader = res.body.getReader(), encoder = new TextEncoder(), decoder = new TextDecoder();
    const packet = 'data: {"choices":[{"delta":{"reasoning_content":"private trace"},"finish_reason":null}]}\r\n\r\n' +
      'data: {"choices":[{"delta":{"content":"pencil: "},"finish_reason":null}]}\n\n';
    upstream.enqueue(encoder.encode(packet.slice(0,25)));
    upstream.enqueue(encoder.encode(packet.slice(25)));
    assert.deepEqual(JSON.parse(decoder.decode((await reader.read()).value)),{text:"pencil: "});
    upstream.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"DETECTED"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
    assert.deepEqual(JSON.parse(decoder.decode((await reader.read()).value)),{text:"DETECTED"});
    assert.deepEqual(JSON.parse(decoder.decode((await reader.read()).value)),{done:true});
    assert.equal((await reader.read()).done,true);
  });
  await t.test("stream without successful termination returns incomplete, not success", async () => {
    mode = "stream";
    const res = await call({object:"pencil", media:mp4,stream:true});
    upstream.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n'));
    upstream.close();
    const body = await res.text();
    assert.match(body,/Incomplete model response/);
    assert.doesNotMatch(body,/"done":true|partial/);
  });
});
