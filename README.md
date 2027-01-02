# Shiny Vision — laptop and iPhone prototype

One Convex HTTP API, a minimal browser page, an optional Apple Shortcut, and a choice of Cohere Command A+ (218B), NVIDIA Nemotron 3.5 Super VL 120B-A12B, and Ministral 3 14B. In the browser, Auto uses Cohere for photos and sampled video; explicit Nemotron uses native MP4. There is one small Convex table for saved tool names; no separate frontend hosting, media retention, local AI, or desktop dependency. This is a separate experimental project; do not deploy it into Shiny's existing production backend.

**Endpoint:** https://utmost-mongoose-65.convex.site/inspect

**Browser page:** https://utmost-mongoose-65.convex.site/ (available after deployment).

## Laptop

Open the browser page, enter your existing `SHORTCUT_TOKEN`, choose a model (or Auto), and select a JPEG, MP4 or MOV. Enter comma-separated tool names. **Save names** adds the typed names to the shared Convex inventory list (up to 200 distinct names); **Load tools** loads it on any device using the same token. Select saved names one by one to add them to the objects field, or edit the field directly. Press Analyze. The list is append-only in this prototype; saving names does not persist observations or photos.

JPEG/native MP4 uploads must be at most 3 MiB. Browser MP4/MOV sampling supports browser-decodable clips of 0.2–60 seconds up to 50 MiB. It extracts four evenly spaced midpoint frames into one timestamp-labeled JPEG contact sheet locally (no local AI), then makes one vision model request. Auto and Cohere use Cohere for these sheets; explicit Mistral uses Mistral. With **Include video speech** checked (default), Auto/Cohere also extracts the audio locally as 16 kHz mono PCM WAV and sends it separately to NVIDIA Nemotron 3 Nano Omni 30B-A3B Reasoning using the existing NVIDIA key. Frame sampling and Omni English transcription run concurrently after video metadata validation; Cohere receives both results once ready. Spoken claims are reported separately from visible counts and are not verified inventory changes. Audio failures or no intelligible speech are displayed explicitly and analysis continues with vision only. This adds one inference request per sampled video with speech enabled, subject to provider quotas. Browser support for MP4 audio decoding varies; unverified on iPhone. MOV is accepted for browser frame sampling when the device can decode it; explicit native Nemotron video and the original Shortcut API still require actual MP4 files. Sampling can miss objects that appear between frames. The provider API keys remain in Convex. The page uses the same /inspect endpoint as the shortcut and needs no separate frontend server or installation. Browser requests opt in to streaming; only answer text is displayed, with incomplete streams discarded. Apple Shortcuts still receives a complete plain-text response.

To deploy manually from a laptop without GitHub Actions, clone this repository (or pull the latest main), run `npm ci` and `npm test`, then run `npx convex dev --once` and sign in, selecting the existing Shiny Vision project (not Shiny's other backend). Confirm the project in the dashboard before running `npx convex deploy --dry-run`, then `npx convex deploy` only when the CLI shows the intended production deployment, utmost-mongoose-65. Ensure all required environment variables below are set on production. Once deployed, neither laptop nor iPhone needs to remain online for the cloud server to be available.

## 1. Configure Convex (once, on your phone)

Open the new project in [Convex Dashboard](https://dashboard.convex.dev/). Select its intended deployment (utmost-mongoose-65), then Settings → Environment Variables:

- `NVIDIA_API_KEY`: your existing NVIDIA API key (native MP4 and Omni audio transcription).
- `COHERE_API_KEY`: your Cohere trial API key (JPEG photos and browser video sheets).
- `MISTRAL_API_KEY`: optional Mistral API key (JPEG photos and browser video sheets, explicit selection only; may incur charges).
- `SHORTCUT_TOKEN`: a fresh random token generated in your password manager (at least 32 random characters). Save it privately; you will enter it on your iPhone.

Under deployment Settings → Deploy Keys, generate a key specifically for this deployment with **deployment:deploy** permission. Do not share it or paste it into a chat. Add it as a repository Actions secret named `CONVEX_DEPLOY_KEY` in [GitHub settings](https://github.com/peyton150-startup/Shiny-Vison/settings/secrets/actions).

Open [GitHub Actions](https://github.com/peyton150-startup/Shiny-Vison/actions), select **Deploy Convex**, and use **Run workflow** on main. The workflow runs the mocked tests before deployment. It only runs manually and does not deploy other projects.

## 2. Create the iPhone Shortcut

In Apple Shortcuts, create a shortcut named **Shiny Vision**. Add these actions in order:

1. **Select Photos** — choose one short video (start with 5–10 seconds).
2. **Encode Media** — audio-only off, choose 480p or a smaller size. The resulting container must be MP4-family, not QuickTime MOV.
3. **Base64 Encode** — input the encoded media; set line breaks to None.
4. **Ask for Input** — Text; prompt "What object should I find?"
5. **Get Contents of URL** — URL `https://utmost-mongoose-65.convex.site/inspect`. Tap the disclosure arrow for these options:
   - Method: POST.
   - Header `Authorization`: `Bearer <your SHORTCUT_TOKEN>` (replace the placeholder; do not use an inference provider key here).
   - Request Body: JSON.
   - Text field `object`: magic variable from Ask for Input.
   - Text field `media`: magic variable from Base64 Encode.
   - Text field `mime`: literal `video/mp4`.
   - Optional text field `provider`: `auto` (default), `nvidia`, `cohere`, or `mistral`. MP4 only supports auto/NVIDIA.
6. **Show Result** — input the contents of URL from the prior action.

Keep the shortcut private since its token authorizes model calls. You can add it to your Home Screen. Use Wi-Fi for the first test.

## 3. Test

Film a pencil beside a pen for 5–10 seconds (do not include sensitive items). Run the shortcut, choose the clip and enter "pencil". Then film the same desk without the pencil and repeat.

The backend requests DETECTED, NOT OBSERVED or UNCERTAIN, visible quantity and evidence. Counts are estimates: photos count individual visible items; video counts the maximum number seen together in one frame, not unique objects across the clip. No detection result automatically updates inventories. NOT OBSERVED is **not** proof of absence. Still photos should not report timestamps.

If the upload exceeds 3 MiB, shorten it or reduce the resolution. If the encoded clip is rejected as MOV, try exporting an actual MP4. An M4V file can be an MP4-family container; the endpoint checks the container header rather than the filename.

If the NVIDIA hosted endpoint rejects native video, duplicate the shortcut for the photo smoke test: select a photo, use **Convert Image** to JPEG instead of Encode Media, and change mime to `image/jpeg`. Keep the remaining actions the same. This uses Cohere Command A+ directly, independently of NVIDIA. Do not infer video support from a successful JPEG test.

Cohere Command A+ and Ministral 14B support image input, not native video; the browser sends a single JPEG contact sheet of four frames instead. The NVIDIA model advertises text, image and video support. NVIDIA thinking is disabled; Cohere uses its default reasoning configuration because the explicit thinking option was rejected. Output is capped at 2,048 tokens; only final answer text is shown. Native MP4 request syntax is documented for NIM, but the free hosted endpoint's exact video limits and acceptance remain unverified until the live test. HTTP 429 indicates an upstream rate limit. Cohere trial calls are subject to its current free quota; no automatic provider fallback. Mistral is called only on explicit selection and may incur charges. No automatic retries or app-side media or transcript persistence.

## Development

- `convex/http.js` provides the page and the token-protected `/inspect`, `/transcribe` and `/tools` routes; `convex/frontend.js` contains the single HTML page (no framework or separate hosting). `convex/inventory.js` and `convex/schema.js` store only tool names in one table.
- `npm ci`, `npm test` run the mocked route tests (no real API key or live inference).
- GitHub Actions deploys only when manually dispatched.
- The access token and provider API keys exist only in configured secret stores, not source files.
- Request size is capped (~3 MiB of raw media), headers and media type checked, and upstream errors reported without leaking provider response details.
- The model response remains unverified natural-language output. Quantity estimates, frame labels and detection require live verification; production inventory requires validation and human review.

References: [Convex HTTP actions](https://docs.convex.dev/functions/http-actions) · [Convex deploy keys](https://docs.convex.dev/cli/deploy-key-types) · [Apple Shortcuts API requests](https://support.apple.com/guide/shortcuts/apd58d46713f/ios) · [Cohere model](https://docs.cohere.com/docs/command-a-plus) · [NVIDIA VL model](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b) · [NVIDIA Omni model](https://build.nvidia.com/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning).
