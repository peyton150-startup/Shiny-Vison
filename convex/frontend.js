export default `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shiny Vision</title>
<style>
  *{box-sizing:border-box}
  body{font:16px system-ui,sans-serif;background:#f4f5f7;color:#17212b;margin:0;padding:32px 16px}
  main{max-width:520px;margin:5vh auto;background:white;padding:28px;border:1px solid #dfe3e8;border-radius:12px}
  h1{margin:0 0 24px;font-size:26px}
  label{display:block;margin:16px 0;font-weight:600}
  input,select,button{display:block;width:100%;margin-top:8px;padding:12px;font:inherit;border:1px solid #bbc3cd;border-radius:6px}
  small{color:#546273;font-weight:400}
  button{background:#183a58;color:white;cursor:pointer;border:0;font-weight:600}
  button:disabled{opacity:.6;cursor:wait}
  input[type=checkbox]{display:inline;width:auto;margin:0 8px 0 0}
  .tools{display:flex;gap:8px}.tools button{flex:1;padding:9px;font-size:14px}
  pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:20px 0 0}
</style>
<main>
  <h1>Shiny Vision</h1>
  <form method="post">
    <label>Video or photo<input id="file" type="file" accept="video/mp4,video/quicktime,image/jpeg,.mp4,.mov,.m4v,.jpg,.jpeg" required><small>JPEG/native MP4 up to 3 MiB; sampled MP4/MOV up to 50 MiB / 60 seconds</small></label>
    <label>Vision model<select id="provider">
      <option value="auto">Auto — Cohere photos / sampled video</option>
      <option value="nvidia">Nemotron 3.5 Super VL 120B</option>
      <option value="cohere">Cohere Command A+ 218B</option>
      <option value="mistral">Ministral 3 14B (may incur charges)</option>
    </select><small>Cohere and Mistral sample four video frames; Nemotron uses native MP4.</small></label>
    <label><input id="audio" type="checkbox" checked>Include video speech (Cohere / Auto)<small> Audio goes to NVIDIA Omni; the transcript and frames go to Cohere. English only.</small></label>
    <label>Access token<input id="token" type="password" autocomplete="off" required></label>
    <label>Saved tools<select id="tools"><option value="">Load or choose a tool…</option></select></label>
    <label>Objects to find<input id="object" placeholder="Gloves, drill, wrench" maxlength="500" required><small>Separate tool names with commas. Pick saved tools to add them here.</small></label>
    <div class="tools"><button type="button" id="load-tools">Load tools</button><button type="button" id="save-tools">Save names</button></div>
    <small id="tools-status" role="status" aria-live="polite"></small>
    <button id="analyze">Analyze</button>
  </form>
  <pre id="result" role="status" aria-live="polite"></pre>
</main>
<script>
  const get = id => document.getElementById(id);
  const form = document.querySelector("form"), button = get("analyze"), result = get("result");
  const names = () => get("object").value.split(",").map(n=>n.trim()).filter(Boolean);
  const saved = get("tools"), toolStatus = get("tools-status");
  async function loadTools(save) {
    const token = get("token").value.trim(), items = save ? names() : [];
    if (!token || (save && !items.length)) { toolStatus.textContent = "Enter the access token and names to save."; return; }
    get("load-tools").disabled = get("save-tools").disabled = true;
    try {
      const response = await fetch("/tools",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({names:items}),cache:"no-store"});
      if (!response.ok) throw Error("HTTP "+response.status);
      const list = await response.json();
      if (token !== get("token").value.trim()) return;
      saved.replaceChildren(new Option("Choose a saved tool…",""),...list.map(n=>new Option(n,n)));
      toolStatus.textContent = list.length + " saved tools.";
    } catch { toolStatus.textContent = "Could not load or save tools. Check the access token and try again."; }
    finally { get("load-tools").disabled = get("save-tools").disabled = false; }
  }
  get("load-tools").onclick = () => loadTools(false);
  get("save-tools").onclick = () => loadTools(true);
  saved.onchange = () => {
    const items = names(), name = saved.value;
    if (name && !items.some(n=>n.toLowerCase()===name.toLowerCase())) {
      const value = [...items,name].join(", ");
      if (value.length <= 500) get("object").value = value;
      else toolStatus.textContent = "Choose fewer tools for one analysis.";
    }
    saved.value = "";
  };
  get("token").onchange = () => { saved.replaceChildren(new Option("Load or choose a tool…","")); toolStatus.textContent = ""; };
  const asBase64 = file => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reader.onabort = reject;
    reader.readAsDataURL(file);
  });
  function videoEvent(video,event,action) {
    return new Promise((resolve,reject) => {
      const finish = error => { clearTimeout(timer);video["on"+event]=video.onerror=null;error ? reject(error) : resolve(); };
      const timer = setTimeout(()=>finish(Error("Video timed out")),15000);
      video["on"+event] = ()=>finish();
      video.onerror = ()=>finish(Error("Video decode failed"));
      try { action(); } catch(error) { finish(error); }
    });
  }
  async function sampleVideo(file, startAudio) {
    const video = document.createElement("video"), url = URL.createObjectURL(file);
    video.preload = "auto"; video.muted = true; video.playsInline = true;
    try {
      await videoEvent(video,"loadedmetadata",()=>{video.src=url;});
      if (!Number.isFinite(video.duration) || video.duration < .2 || video.duration > 60 || !video.videoWidth || !video.videoHeight)
        throw Error("Use a 0.2–60 second MP4 or MOV");
      startAudio();
      const scale = Math.min(1,640/video.videoWidth,640/video.videoHeight);
      const w = Math.max(1,Math.round(video.videoWidth*scale)), h = Math.max(1,Math.round(video.videoHeight*scale));
      const canvas = document.createElement("canvas"), frameTimes = [];
      canvas.width = 2*w; canvas.height = 2*(h+30);
      const ctx = canvas.getContext("2d");
      ctx.font = "18px sans-serif";
      for (let i=0;i<4;i++) {
        await videoEvent(video,"seeked",()=>{video.currentTime=video.duration*(i+.5)/4;});
        const time = Number(video.currentTime.toFixed(2)), x = (i%2)*w, y = Math.floor(i/2)*(h+30);
        frameTimes.push(time);
        ctx.fillStyle = "#000";ctx.fillRect(x,y,w,h+30);
        ctx.drawImage(video,x,y+30,w,h);
        ctx.fillStyle = "#fff";ctx.fillText("Frame "+(i+1)+" | "+time+"s",x+4,y+21);
      }
      return {media:canvas.toDataURL("image/jpeg",.8).split(",")[1],frameTimes};
    } finally { video.removeAttribute("src");video.load();URL.revokeObjectURL(url); }
  }
  async function audioWav(file) {
    const b = await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer());
    if (!b.length || b.length > 960000 || b.sampleRate !== 16000) throw Error("Invalid audio duration");
    const wav = new ArrayBuffer(44+2*b.length), v = new DataView(wav);
    const str=(offset,text)=>{for(let i=0;i<text.length;i++)v.setUint8(offset+i,text.charCodeAt(i));};
    str(0,"RIFF");v.setUint32(4,wav.byteLength-8,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);
    v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,"data");v.setUint32(40,2*b.length,true);
    const channels=Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i));
    for(let i=0;i<b.length;i++){
      const x=Math.max(-1,Math.min(1,channels.reduce((sum,c)=>sum+c[i],0)/channels.length));
      v.setInt16(44+2*i,Math.round(x*(x<0?32768:32767)),true);
    }
    return asBase64(new Blob([wav],{type:"audio/wav"}));
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    const file = get("file").files[0], object = get("object").value.trim(), token = get("token").value.trim(), provider = get("provider").value;
    if (!file || !object || !token) { result.textContent = "Choose a file and enter an object and access token."; return; }
    let mime = /\\.(mp4|m4v)$/i.test(file.name) ? "video/mp4" : /\\.mov$/i.test(file.name) ? "video/quicktime" : /\\.jpe?g$/i.test(file.name) ? "image/jpeg" : file.type;
    if (!["video/mp4","video/quicktime","image/jpeg"].includes(mime)) { result.textContent = "Use an MP4 or MOV video or JPEG photo."; return; }
    if (mime === "video/quicktime" && provider === "nvidia") { result.textContent = "For MOV, choose Auto, Cohere or Mistral. Native Nemotron requires MP4."; return; }
    const sampled = mime !== "image/jpeg" && provider !== "nvidia";
    const limit = sampled ? 50 : 3;
    if (!file.size || file.size > limit * 1024 * 1024) { result.textContent = "Choose a nonempty file under "+limit+" MiB."; return; }
    button.disabled = true;
    result.textContent = "Analyzing…";
    try {
      let media, frameTimes, transcript, audioNote = "";
      const transcribe = async () => {
        if (!(provider === "auto" || provider === "cohere") || !get("audio").checked) return;
        result.textContent = "Sampling frames and extracting audio…";
        try {
          const audio = await audioWav(file);
          result.textContent = "Transcribing audio with NVIDIA Omni (frame sampling runs in parallel)…";
          const controller = new AbortController(), timer = setTimeout(()=>controller.abort(),90000);
          try {
            const speech = await fetch("/transcribe",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
              body:JSON.stringify({audio}),cache:"no-store",signal:controller.signal});
            if (!speech.ok) audioNote = "Audio transcription unavailable (HTTP "+speech.status+"); vision only.";
            else {
              const text = (await speech.text()).trim();
              if (text && text !== "[NO SPEECH]") { transcript=text; audioNote="Transcript (not verified): "+text; }
              else audioNote="No intelligible speech reported; vision only.";
            }
          } finally { clearTimeout(timer); }
        } catch { audioNote="Audio could not be decoded or transcribed; vision only."; }
      };
      if (sampled) {
        result.textContent = "Sampling four video frames…";
        let speech;
        try { ({media,frameTimes} = await sampleVideo(file,()=>{speech=transcribe();})); }
        catch { await speech; result.textContent = "Could not sample video. Try an H.264 MP4 or MOV, 0.2–60 seconds."; return; }
        await speech;
        mime = "image/jpeg";
      } else media = await asBase64(file);
      const coverage = (frameTimes ? "Sampled frames: "+frameTimes.join(", ")+" seconds.\\n" : "") + (audioNote ? audioNote+"\\n\\n" : "");
      result.textContent = coverage + "Analyzing visual evidence…";
      const response = await fetch("/inspect", {
        method:"POST", headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},
        body:JSON.stringify({object,media,mime,provider,stream:true,frameTimes,transcript}), cache:"no-store"
      });
      const contentType = response.headers.get("Content-Type") || "";
      if (response.ok && contentType.startsWith("application/x-ndjson")) {
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let pending = "", output = "", complete = false;
        result.textContent = coverage + "Waiting for the model to generate an answer…";
        try {
          while (!complete) {
            const {done,value} = await reader.read();
            pending += done ? decoder.decode() : decoder.decode(value,{stream:true});
            const lines = pending.split("\\n");
            pending = lines.pop();
            for (const line of lines) {
              const event = JSON.parse(line);
              if (event.error) throw Error("Incomplete");
              if (typeof event.text === "string") {
                output += event.text;
                result.textContent = coverage + "AI observation (streaming; not verified):\\n" + output;
              }
              if (event.done === true) { complete = true; break; }
            }
            if (done) break;
          }
          if (!complete || !output.trim()) throw Error("Incomplete");
          result.textContent = coverage + "AI observation (not verified):\\n" + output;
        } catch { result.textContent = coverage + "Incomplete model response. Try again."; }
        finally { await reader.cancel().catch(() => {}); }
        return;
      }
      const plain = contentType.startsWith("text/plain");
      result.textContent = coverage + (response.ok && plain ? "" : "HTTP "+response.status+": ") +
        (plain ? await response.text() : "Unexpected server response. Check Convex logs.");
    } catch { result.textContent = "Could not complete the request. Try again."; }
    finally { button.disabled = false; }
  });
</script>
</html>`;
