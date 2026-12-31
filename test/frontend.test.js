import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import http from "../convex/http.js";

test("browser form serves HTML and calls the existing protected API", async () => {
  const handler = http.lookup("/", "GET")[0]._handler;
  const response = await handler({}, new Request("https://example.invalid/"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(response.headers.get("Content-Security-Policy"),/media-src blob:/);
  const html = await response.text();
  assert.match(html, /Ministral 3 14B \(may incur charges\)/);
  assert.match(html, /Cohere Command A\+ 218B/);
  assert.match(html, /Nemotron 3\.5 Super VL 120B/);
  assert.doesNotMatch(html, /NVIDIA_API_KEY|COHERE_API_KEY|MISTRAL_API_KEY|test-nvidia-key|test-cohere-key/);
  const button = {disabled:false}, result = {textContent:""};
  const fields = {
    file:{files:[{name:"desk.mp4",type:"video/mp4",size:12}]},
    object:{value:" pencil "}, token:{value:" test-token "}, provider:{value:"nvidia"}, result, analyze:button, tools:{value:"",replaceChildren(...options){this.options=options;}}, "load-tools":{}, "save-tools":{}, "tools-status":{}
  };
  let submit, sent, calls = 0, mode = "stream", draws = 0, revoked = 0, decodeError = false;
  const video = {duration:8,videoWidth:1280,videoHeight:720,removeAttribute(){},load(){},
    set src(value){queueMicrotask(()=>decodeError?this.onerror():this.onloadedmetadata());},
    set currentTime(value){this.time=value;queueMicrotask(()=>this.onseeked());},get currentTime(){return this.time;}};
  const canvas = {getContext:()=>({drawImage(){draws++;},fillRect(){},fillText(){}}),toDataURL:()=>"data:image/jpeg;base64,AAAA"};
  let stored = [];
  const form = {querySelector:()=>button,addEventListener:(_,fn)=>{submit=fn;}};
  vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1], {
    document:{getElementById:id=>fields[id],querySelector:()=>form,createElement:tag=>tag==="video"?video:canvas}, TextDecoder,
    Option:class {constructor(text,value){this.text=text;this.value=value;}}, URL:{createObjectURL:()=>"blob:test",revokeObjectURL(){revoked++;}},setTimeout,clearTimeout,
    FileReader:class {readAsDataURL(){this.result="data:"+fields.file.files[0].type+";base64,AAAA";this.onload();}},
    fetch:async (url,options)=>{if(url==="/tools"){assert.equal(options.headers.Authorization,"Bearer test-token");stored=[...new Set([...stored,...JSON.parse(options.body).names])];return Response.json(stored);}calls++;sent={url,options};return mode === "photo" ? new Response("AI observation (not verified):\npencil: DETECTED",{headers:{"Content-Type":"text/plain; charset=utf-8"}}) : mode === "gateway" ? new Response("<html>Bad gateway</html>", {status:502, headers:{"Content-Type":"text/html"}}) : new Response(JSON.stringify({text:"pencil: DETECTED"})+"\n"+(mode === "cut" ? "" : JSON.stringify({done:true})+"\n"),{headers:{"Content-Type":"application/x-ndjson"}});}
  });
  await submit({preventDefault(){}});
  assert.equal(sent.url,"/inspect");
  assert.equal(sent.options.headers.Authorization,"Bearer test-token");
  assert.deepEqual(JSON.parse(sent.options.body),{object:"pencil",media:"AAAA",mime:"video/mp4",provider:"nvidia",stream:true});
  assert.match(result.textContent,/AI observation/);
  assert.equal(button.disabled,false);
  mode = "cut";
  await submit({preventDefault(){}});
  assert.equal(result.textContent,"Incomplete model response. Try again.");
  mode = "gateway";
  await submit({preventDefault(){}});
  assert.equal(result.textContent,"HTTP 502: Unexpected server response. Check Convex logs.");
  assert.equal(button.disabled,false);
  fields.file.files[0].size = 3*1024*1024+1;
  await submit({preventDefault(){}});
  assert.equal(calls,3);
  assert.match(result.textContent,/3 MiB/);
  fields.file.files[0] = {name:"desk.jpg",type:"image/jpeg",size:12};
  mode = "photo";
  fields.provider.value = "cohere";
  await submit({preventDefault(){}});
  assert.deepEqual(JSON.parse(sent.options.body),{object:"pencil",media:"AAAA",mime:"image/jpeg",provider:"cohere",stream:true});
  assert.match(result.textContent,/pencil: DETECTED/);
  assert.equal(button.disabled,false);
  fields.provider.value = "mistral";
  await submit({preventDefault(){}});
  assert.equal(JSON.parse(sent.options.body).provider,"mistral");
  const before = calls;
  fields.file.files[0] = {name:"desk.mp4",type:"video/mp4",size:4*1024*1024};
  await submit({preventDefault(){}});
  assert.equal(calls,before+1);
  assert.deepEqual(JSON.parse(sent.options.body),{object:"pencil",media:"AAAA",mime:"image/jpeg",provider:"mistral",stream:true,frameTimes:[1,3,5,7]});
  assert.equal(draws,4);
  assert.equal(revoked,1);
  assert.equal(canvas.width,1280);
  assert.equal(canvas.height,780);
  assert.match(result.textContent,/Sampled frames: 1, 3, 5, 7 seconds/);
  fields.provider.value="auto";
  await submit({preventDefault(){}});
  assert.equal(JSON.parse(sent.options.body).provider,"auto");
  assert.equal(JSON.parse(sent.options.body).mime,"image/jpeg");
  decodeError=true;
  await submit({preventDefault(){}});
  assert.equal(calls,before+2);
  assert.equal(button.disabled,false);
  assert.match(result.textContent,/Could not sample video/);
  assert.equal(revoked,3);
  fields.object.value="Drill, gloves";
  await fields["save-tools"].onclick();
  assert.deepEqual(stored,["Drill","gloves"]);
  assert.deepEqual(Array.from(fields.tools.options,o=>o.value),["","Drill","gloves"]);
  fields.object.value="";
  await fields["load-tools"].onclick();
  fields.tools.value="Drill"; fields.tools.onchange();
  fields.tools.value="gloves"; fields.tools.onchange();
  fields.tools.value="Drill"; fields.tools.onchange();
  assert.equal(fields.object.value,"Drill, gloves");
});
