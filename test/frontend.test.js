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
  const html = await response.text();
  assert.doesNotMatch(html, /NVIDIA_API_KEY|test-nvidia-key/);
  const button = {disabled:false}, result = {textContent:""};
  const fields = {
    file:{files:[{name:"desk.mp4",type:"video/mp4",size:12}]},
    object:{value:" pencil "}, token:{value:" test-token "}, result
  };
  let submit, sent, calls = 0, gateway = false;
  const form = {querySelector:()=>button,addEventListener:(_,fn)=>{submit=fn;}};
  vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1], {
    document:{getElementById:id=>fields[id],querySelector:()=>form},
    FileReader:class {readAsDataURL(){this.result="data:video/mp4;base64,AAAA";this.onload();}},
    fetch:async (url,options)=>{calls++;sent={url,options};return gateway ? new Response("<html>Bad gateway</html>", {status:502, headers:{"Content-Type":"text/html"}}) : new Response("AI observation (not verified): pencil");}
  });
  await submit({preventDefault(){}});
  assert.equal(sent.url,"/inspect");
  assert.equal(sent.options.headers.Authorization,"Bearer test-token");
  assert.deepEqual(JSON.parse(sent.options.body),{object:"pencil",media:"AAAA",mime:"video/mp4"});
  assert.match(result.textContent,/AI observation/);
  assert.equal(button.disabled,false);
  gateway = true;
  await submit({preventDefault(){}});
  assert.equal(result.textContent,"HTTP 502: Unexpected server response. Check Convex logs.");
  assert.equal(button.disabled,false);
  fields.file.files[0].size = 3*1024*1024+1;
  await submit({preventDefault(){}});
  assert.equal(calls,2);
  assert.match(result.textContent,/3 MiB/);
});
