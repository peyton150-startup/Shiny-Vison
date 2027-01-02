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
  assert.match(html, /accept="[^"]*video\/quicktime[^"]*\.mov/);
  assert.doesNotMatch(html, /NVIDIA_API_KEY|COHERE_API_KEY|MISTRAL_API_KEY|test-nvidia-key|test-cohere-key/);
  const button = {disabled:false}, result = {textContent:""};
  const fields = {
    file:{files:[{name:"desk.mp4",type:"video/mp4",size:12}]},
    object:{value:" pencil "}, token:{value:" test-token "}, provider:{value:"nvidia"}, audio:{checked:false}, result, analyze:button, tools:{value:"",replaceChildren(...options){this.options=options;}}, "load-tools":{}, "save-tools":{}, "tools-status":{}
  };
  let submit, sent, calls = 0, mode = "stream", draws = 0, revoked = 0, decodeError = false, holdSeek = false, heldSeek;
  const video = {duration:8,videoWidth:1280,videoHeight:720,removeAttribute(){},load(){},
    set src(value){queueMicrotask(()=>decodeError?this.onerror():this.onloadedmetadata());},
    set currentTime(value){this.time=value;const resume=()=>queueMicrotask(()=>this.onseeked());if(holdSeek){holdSeek=false;heldSeek=resume;}else resume();},get currentTime(){return this.time;}};
  const canvas = {getContext:()=>({drawImage(){draws++;},fillRect(){},fillText(){}}),toDataURL:()=>"data:image/jpeg;base64,AAAA"};
  let stored = [], audioCalls=0, audioMode="ok", wav, audioWait;
  const form = {querySelector:()=>button,addEventListener:(_,fn)=>{submit=fn;}};
  vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1], {
    document:{getElementById:id=>fields[id],querySelector:()=>form,createElement:tag=>tag==="video"?video:canvas}, TextDecoder, Blob, AbortController,
    OfflineAudioContext:class {
      constructor(channels,length,rate){assert.equal(rate,16000);}
      async decodeAudioData(){if(audioMode==="decode")throw Error("unsupported input");return {length:3,sampleRate:16000,numberOfChannels:2,getChannelData:()=>new Float32Array([-.5,0,.5])};}
    },
    Option:class {constructor(text,value){this.text=text;this.value=value;}}, URL:{createObjectURL:()=>"blob:test",revokeObjectURL(){revoked++;}},setTimeout,clearTimeout,
    FileReader:class {async readAsDataURL(file){this.result=file instanceof Blob?"data:"+file.type+";base64,"+Buffer.from(await file.arrayBuffer()).toString("base64"):"data:"+fields.file.files[0].type+";base64,AAAA";this.onload();}},
    fetch:async (url,options)=>{if(url==="/transcribe"){
      audioCalls++;assert.equal(options.headers.Authorization,"Bearer test-token");
      wav=Buffer.from(JSON.parse(options.body).audio,"base64");
      await audioWait;
      return new Response(audioMode==="silent"?"[NO SPEECH]":audioMode==="reject"?"provider rejected":"I gave a screwdriver to another technician.",{status:audioMode==="reject"?424:200});
    }if(url==="/tools"){assert.equal(options.headers.Authorization,"Bearer test-token");stored=[...new Set([...stored,...JSON.parse(options.body).names])];return Response.json(stored);}calls++;sent={url,options};return mode === "photo" ? new Response("AI observation (not verified):\npencil: DETECTED",{headers:{"Content-Type":"text/plain; charset=utf-8"}}) : mode === "gateway" ? new Response("<html>Bad gateway</html>", {status:502, headers:{"Content-Type":"text/html"}}) : new Response(JSON.stringify({text:"pencil: DETECTED"})+"\n"+(mode === "cut" ? "" : JSON.stringify({done:true})+"\n"),{headers:{"Content-Type":"application/x-ndjson"}});}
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
  decodeError=false;
  fields.file.files[0].arrayBuffer=async()=>new ArrayBuffer(12);
  fields.audio.checked=true;
  // Keep the first frame seek pending until Omni has started; then let the
  // frames complete while Omni is pending. Cohere must wait for both.
  const beforeParallel=calls, beforeDraws=draws;
  let releaseAudio;
  audioWait=new Promise(resolve=>{releaseAudio=resolve;});
  holdSeek=true;
  const parallel=submit({preventDefault(){}});
  try {
    await new Promise(setImmediate);
    assert.equal(audioCalls,1);
    assert.equal(draws,beforeDraws);
    assert.equal(calls,beforeParallel);
    heldSeek(); heldSeek=null;
    await new Promise(setImmediate);
    assert.equal(draws,beforeDraws+4);
    assert.equal(calls,beforeParallel);
  } finally {
    heldSeek?.(); releaseAudio(); await parallel; audioWait=null;
  }
  assert.equal(calls,beforeParallel+1);
  assert.equal(audioCalls,1);
  assert.equal(wav.toString("ascii",0,4),"RIFF");
  assert.equal(wav.toString("ascii",8,16),"WAVEfmt ");
  assert.equal(wav.readUInt32LE(24),16000);
  assert.equal(wav.readUInt16LE(22),1);
  assert.equal(wav.readUInt16LE(34),16);
  assert.equal(wav.readInt16LE(44),-16384);
  assert.equal(JSON.parse(sent.options.body).transcript,"I gave a screwdriver to another technician.");
  assert.match(result.textContent,/Transcript \(not verified\): I gave a screwdriver/);
  // Invalid video metadata still prevents either provider request.
  const beforeInvalid=calls, beforeInvalidAudio=audioCalls;
  video.duration=61;
  await submit({preventDefault(){}});
  assert.equal(calls,beforeInvalid);
  assert.equal(audioCalls,beforeInvalidAudio);
  assert.match(result.textContent,/Could not sample video/);
  video.duration=8;
  for(const failure of ["silent","reject","decode"]){
    audioMode=failure;
    await submit({preventDefault(){}});
    assert.equal(JSON.parse(sent.options.body).transcript,undefined);
    assert.match(result.textContent,/vision only/);
    assert.match(result.textContent,/pencil: DETECTED/);
    assert.equal(button.disabled,false);
  }
  // iPhone MOV goes through the same JPEG + WAV pipeline, even if its MIME is missing.
  audioMode="ok";
  fields.file.files[0]={name:"IMG_1234.MOV",type:"",size:12,arrayBuffer:async()=>new ArrayBuffer(12)};
  const beforeMov=calls, beforeMovAudio=audioCalls;
  await submit({preventDefault(){}});
  assert.equal(calls,beforeMov+1);
  assert.equal(audioCalls,beforeMovAudio+1);
  assert.deepEqual(JSON.parse(sent.options.body),{object:"pencil",media:"AAAA",mime:"image/jpeg",provider:"auto",stream:true,frameTimes:[1,3,5,7],transcript:"I gave a screwdriver to another technician."});
  fields.provider.value="nvidia";
  await submit({preventDefault(){}});
  assert.equal(calls,beforeMov+1);
  assert.equal(audioCalls,beforeMovAudio+1);
  assert.match(result.textContent,/Native Nemotron requires MP4/);
  fields.provider.value="auto";
  const beforePhoto=audioCalls;
  fields.file.files[0]={name:"desk.jpg",type:"image/jpeg",size:12};
  await submit({preventDefault(){}});
  assert.equal(audioCalls,beforePhoto);
  assert.equal(JSON.parse(sent.options.body).transcript,undefined);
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
