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
  pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:20px 0 0}
</style>
<main>
  <h1>Shiny Vision</h1>
  <form method="post">
    <label>Video or photo<input id="file" type="file" accept="video/mp4,image/jpeg,.m4v,.jpg,.jpeg" required><small>MP4 or JPEG, up to 3 MiB</small></label>
    <label>Vision model<select id="provider">
      <option value="auto">Auto — Cohere photos / Nemotron video</option>
      <option value="nvidia">Nemotron 3.5 Super VL 120B</option>
      <option value="cohere">Cohere Command A+ 218B</option>
      <option value="mistral">Ministral 3 14B (may incur charges)</option>
    </select><small>MP4 requires Nemotron. Cohere and Mistral support JPEG only.</small></label>
    <label>Object to find<input id="object" placeholder="Pencil" maxlength="500" required></label>
    <label>Access token<input id="token" type="password" autocomplete="off" required></label>
    <button>Analyze</button>
  </form>
  <pre id="result" role="status" aria-live="polite"></pre>
</main>
<script>
  const get = id => document.getElementById(id);
  const form = document.querySelector("form"), button = form.querySelector("button"), result = get("result");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    const file = get("file").files[0], object = get("object").value.trim(), token = get("token").value.trim(), provider = get("provider").value;
    if (!file || !object || !token) { result.textContent = "Choose a file and enter an object and access token."; return; }
    const mime = /\\.(mp4|m4v)$/i.test(file.name) ? "video/mp4" : /\\.jpe?g$/i.test(file.name) ? "image/jpeg" : file.type;
    if (!["video/mp4","image/jpeg"].includes(mime)) { result.textContent = "Use an MP4 video or JPEG photo."; return; }
    if (mime === "video/mp4" && ["cohere","mistral"].includes(provider)) { result.textContent = "Choose Nemotron for MP4, or upload a JPEG."; return; }
    if (!file.size || file.size > 3 * 1024 * 1024) { result.textContent = "Choose a nonempty file under 3 MiB."; return; }
    button.disabled = true;
    result.textContent = "Analyzing…";
    try {
      const media = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reader.onabort = reject;
        reader.readAsDataURL(file);
      });
      const response = await fetch("/inspect", {
        method:"POST", headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},
        body:JSON.stringify({object,media,mime,provider,stream:true}), cache:"no-store"
      });
      const contentType = response.headers.get("Content-Type") || "";
      if (response.ok && contentType.startsWith("application/x-ndjson")) {
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let pending = "", output = "", complete = false;
        result.textContent = "Waiting for the model to generate an answer…";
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
                result.textContent = "AI observation (streaming; not verified):\\n" + output;
              }
              if (event.done === true) { complete = true; break; }
            }
            if (done) break;
          }
          if (!complete || !output.trim()) throw Error("Incomplete");
          result.textContent = "AI observation (not verified):\\n" + output;
        } catch { result.textContent = "Incomplete model response. Try again."; }
        finally { await reader.cancel().catch(() => {}); }
        return;
      }
      const plain = contentType.startsWith("text/plain");
      result.textContent = (response.ok && plain ? "" : "HTTP "+response.status+": ") +
        (plain ? await response.text() : "Unexpected server response. Check Convex logs.");
    } catch { result.textContent = "Could not complete the request. Try again."; }
    finally { button.disabled = false; }
  });
</script>
</html>`;
