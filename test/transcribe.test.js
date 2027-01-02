import test from "node:test";
import assert from "node:assert/strict";
import http from "../convex/http.js";

function wave() {
  const b=Buffer.alloc(48);
  b.write("RIFF");b.writeUInt32LE(40,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(4,40);
  return b;
}
test("Omni audio-only route is protected, validates WAV and returns only a complete transcript",async t=>{
  const original=globalThis.fetch, oldToken=process.env.SHORTCUT_TOKEN, oldKey=process.env.NVIDIA_API_KEY;
  process.env.SHORTCUT_TOKEN="audio-test-token";process.env.NVIDIA_API_KEY="audio-test-key";
  t.after(()=>{globalThis.fetch=original;for(const [name,value] of [["SHORTCUT_TOKEN",oldToken],["NVIDIA_API_KEY",oldKey]])if(value===undefined)delete process.env[name];else process.env[name]=value;});
  const handler=http.lookup("/transcribe","POST")[0]._handler, audio=wave().toString("base64");
  const call=(body={audio},token="audio-test-token")=>handler({},new Request("https://example.invalid/transcribe",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)}));
  let calls=0, mode="ok";
  globalThis.fetch=async (url,options)=>{
    calls++;
    assert.equal(url,"https://integrate.api.nvidia.com/v1/chat/completions");
    assert.equal(options.headers.Authorization,"Bearer audio-test-key");
    const body=JSON.parse(options.body);
    assert.equal(body.model,"nvidia/nemotron-3-nano-omni-30b-a3b-reasoning");
    assert.equal(body.stream,false);
    assert.deepEqual(body.chat_template_kwargs,{enable_thinking:false});
    assert.deepEqual(body.messages[0].content[0],{type:"audio_url",audio_url:{url:"data:audio/wav;base64,"+audio}});
    assert.match(body.messages[0].content[1].text,/Transcribe only intelligible English speech verbatim/);
    if(mode==="rate")return new Response("private error",{status:429});
    if(mode==="error")return new Response("private error",{status:503});
    if(mode==="network")throw Error("audio-test-key");
    return Response.json({choices:[{finish_reason:mode==="cut"?"length":"stop",message:{reasoning_content:"private trace",content:mode==="silent"?"[NO SPEECH]":mode==="empty"?"":"I gave my screwdriver away."}}]});
  };
  assert.equal((await call(undefined,"wrong")).status,401);
  assert.equal((await call({audio:"not base64"})).status,400);
  const invalid=wave();invalid.writeUInt32LE(8000,24);
  assert.equal((await call({audio:invalid.toString("base64")})).status,415);
  assert.equal((await call({audio:"A".repeat(2_561_000)})).status,413);
  assert.equal(calls,0);
  const ok=await call();
  assert.equal(ok.status,200);
  assert.equal(await ok.text(),"I gave my screwdriver away.");
  mode="silent";assert.equal(await (await call()).text(),"[NO SPEECH]");
  for(mode of ["error","network","cut","empty"]){const res=await call();assert.equal(res.status,424);assert.doesNotMatch(await res.text(),/private error|audio-test-key|private trace|I gave/);}
  mode="rate";assert.equal((await call()).status,429);
});
