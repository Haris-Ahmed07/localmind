# LocalMind guide

The full reference for LocalMind: setup, network, settings, every feature and the API. For a short overview, see the [README](../README.md).

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Open the firewall (once)](#open-the-firewall-once)
- [Find the PC address](#find-the-pc-address)
- [Test from another device](#test-from-another-device)
- [Cannot connect](#cannot-connect)
- [Security](#security)
- [Settings (`.env`)](#settings-env)
- [Performance on this PC](#performance-on-this-pc)
- [Turbo backend (optional)](#turbo-backend-optional)
- [Voice (offline, free)](#voice-offline-free)
- [Chat, History and Playground](#chat-history-and-playground)
- [Use the API from another device](#use-the-api-from-another-device)
- [Thinking (the `think` field)](#thinking-the-think-field)
- [Inference harness (Harness tab)](#inference-harness-harness-tab)
- [Agent harness (tools for local models)](#agent-harness-tools-for-local-models)
- [MCP servers (tools from MCP)](#mcp-servers-tools-from-mcp)
- [Pure model API](#pure-model-api)
- [Files and auto knowledge](#files-and-auto-knowledge)
- [Context harness (sessions, compaction, memory)](#context-harness-sessions-compaction-memory)
- [Projects (a role for chats)](#projects-a-role-for-chats)
- [Compare models, prompts and sharing (Chat)](#compare-models-prompts-and-sharing-chat)
- [Start at Windows login (optional)](#start-at-windows-login-optional)
- [Development](#development)
- [Pull from Hugging Face](#pull-from-hugging-face)
- [Usage dashboard (Usage tab)](#usage-dashboard-usage-tab)
- [Phone layout](#phone-layout)
- [Backup and restore (Backup tab)](#backup-and-restore-backup-tab)
- [Search browser (Chromium)](#search-browser-chromium)

## Requirements

- Windows 10 or 11.
- Ollama.
- Node.js LTS (version 20.12 or newer).

## Install

1. Install Ollama from https://ollama.com/download.
2. Install Node.js LTS from https://nodejs.org.
3. Open the project folder.
4. Copy `.env.example` to `.env`.
5. Open `.env` and change the values you need. See "Settings" below.
6. Double-click `start.bat`.
   The first start installs the packages and builds the project. This takes a few minutes.
7. Open http://localhost:3000 in your browser.

## Open the firewall (once)

Other devices cannot connect until the firewall allows the port.

1. Double-click `setup-firewall.bat`.
2. Click "Yes" when Windows asks for administrator rights.
3. The script adds the rule "LocalMind (TCP 3000)" for Private and Domain networks only. The rule allows only the local subnet (`remoteip=localsubnet`).
4. The script prints the addresses to use, for example `http://192.168.1.20:3000`.

Run the script again if you change `PORT` in `.env`.

If you prefer to do it by hand, run this in an administrator terminal:

```
netsh advfirewall firewall add rule name="LocalMind" dir=in action=allow protocol=TCP localport=3000 remoteip=localsubnet profile=private,domain
```

### Network must be "Private"

The rule does not open the port on Public networks. If your Wi-Fi or Ethernet is set to "Public", change it:

1. Open Windows Settings.
2. Go to Network and Internet.
3. Open your Wi-Fi or Ethernet network.
4. Set "Network profile type" to "Private".

## Find the PC address

1. Run `setup-firewall.bat`. It prints the addresses.
2. Or open a terminal and run `ipconfig`. Use the "IPv4 Address" of your active network card.

## Test from another device

1. Connect the device to the same network as the PC.
2. Run this command:

```
curl http://IP:PORT/api/tags
```

3. You get a JSON list of your models. If you get an error, read "Cannot connect" below.

## Cannot connect

Check these points in order:

1. Firewall: run `setup-firewall.bat` once.
2. Public profile: change the network to "Private" (see above).
3. Wrong IP: the PC address can change. Run `ipconfig` again.
4. Antivirus firewall: allow the port in your antivirus program too.
5. Same subnet: both devices must be in the same network, for example `192.168.1.x`. Guest Wi-Fi and VPN often block this.
6. Server running: `start.bat` must show "LocalMind listens on ...".

## Security

- Keep Ollama on `127.0.0.1`. Do not set `OLLAMA_HOST`. All LAN traffic then goes through this server and its API key.
- Set `API_KEY` in `.env` if other people use your network.
- WARNING: Do not port-forward this server on your router. It is for your local network only. Never expose it to the internet.

## Settings (`.env`)

| Name | Default | Meaning |
|---|---|---|
| `HOST` | `0.0.0.0` | Address to listen on. |
| `PORT` | `3000` | Port of the server. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Where Ollama runs. |
| `API_KEY` | empty | If set, clients must send `Authorization: Bearer <key>` or `x-api-key`. |
| `CORS_ORIGIN` | `*` | Allowed browser origins. |
| `ALLOWED_HOSTS` | empty | Extra host names that may change settings. This PC and its LAN addresses are always allowed. |
| `DATA_DIR` | `./data` | Folder for presets, chats and turbo profiles. |
| `LLAMACPP_SERVER_PATH` | empty | Path to `llama-server`. Turbo is off when empty. |
| `TURBO_PORT` | `11435` | Port of llama-server. It always binds to 127.0.0.1. |
| `TURBO_IDLE_MINUTES` | `10` | Stop llama-server after this idle time. |
| `TURBO_START_TIMEOUT_S` | `180` | Time limit for the start of llama-server. |
| `OLLAMA_MODELS` | detected | Folder with the Ollama models. |
| `USAGE_KEEP_DAYS` | `365` | Days of usage statistics to keep (1 to 3650). |
| `WEB_SEARCH_PROVIDER` | `auto` | `auto`, `duckduckgo`, `searxng` or `brave`. `auto` uses SearXNG, then Brave, then DuckDuckGo. A failed provider falls back to DuckDuckGo once. |
| `SEARXNG_URL` | empty | SearXNG address for the `web_search` agent tool. |
| `BRAVE_API_KEY` | empty | Brave Search key for `web_search`. |

The server stops with a clear message when a value is wrong.

## Performance on this PC

The target PC has an RTX 2060 Super (8 GB VRAM), 32 GB RAM and a Ryzen 5 5600.

1. Double-click `setup-ollama-tuning.bat` once.
2. The script sets these user variables and restarts Ollama:
   - `OLLAMA_FLASH_ATTENTION=1`: uses less VRAM for the context.
   - `OLLAMA_KV_CACHE_TYPE=q8_0`: the KV cache uses about half the VRAM. It needs flash attention.
   - `OLLAMA_NUM_PARALLEL=1`: no extra KV cache copies.
   - `OLLAMA_MAX_LOADED_MODELS=2`: the chat model stays on the GPU and the embedding model runs on the CPU. With 1, each embedding call would unload the chat model.
   - `OLLAMA_CONTEXT_LENGTH=8192`: a sensible default context.
3. The script does not set `OLLAMA_HOST`.
4. Run `setup-ollama-tuning.bat --reset` to remove the variables.

### Models folder

1. Double-click `setup-models-folder.bat` once, after `setup-ollama-tuning.bat`.
2. The script makes the folder `models` in the project, stops Ollama and sets the user variable `OLLAMA_MODELS` to it. Then it starts Ollama again.
3. If you have models in the old folder, the script asks Y or N. Y moves them with `robocopy`. A failed copy deletes nothing.
4. You can run the script again. It moves nothing when the folders are the same.
5. Run `setup-models-folder.bat --reset` to remove the variable. Files are not moved back. The script prints the command.
6. The folder can be large. A Q4 model takes 5 to 20 GB. Keep the project on a drive with free space.
7. The server uses `<project>/models` for Turbo when it has a `manifests` folder. `OLLAMA_MODELS` in `.env` still wins.
8. The Models tab shows the path, the used and free space, and a warning when an installed model is not in the folder.
9. `models/` is in `.gitignore`. A backup never holds it.

Rules to remember:

- A larger `num_ctx` uses more VRAM. Use the smallest context that your task needs.
- A model of about 7 GB or less fits in 8 GB VRAM. A bigger model runs partly in RAM and is slower.
- MoE models (Mixture of Experts) keep most experts in system RAM. The active parameters decide the speed. A big MoE model can be fast on a small GPU.
- In the Models tab, "GPU %" shows how much of a loaded model sits in VRAM. 100% is the fastest.

### Auto-tuner

1. Open the Models tab.
2. Click "Optimize" on a model.
3. Choose the minimum context.
4. Click "Start". The tuner runs a fixed benchmark. It tries `num_ctx`, `num_thread`, `num_batch` and `num_gpu`. It runs at most 12 times.
5. Read the table. The best row is marked.
6. Click "Apply" to save the winning values as the defaults of this model.

## Turbo backend (optional)

Turbo uses llama.cpp `llama-server`. Use it for big MoE models when you want full control of the expert placement (`--n-cpu-moe`). Ollama stays the main backend.

1. Double-click `setup-turbo.bat`. It downloads llama.cpp (Windows, CUDA 12) into `turbo\llama.cpp` and sets `LLAMACPP_SERVER_PATH` in `.env`.
2. Restart `start.bat`.
3. Open the Turbo tab. Check that the binary card shows "found".
4. Click "New profile". Pick an Ollama model. The profile reuses its GGUF file, so no second download is needed.
5. Click "Tune" to find the best `n-cpu-moe`. The tuner runs at most 10 times.
6. Use the model name `turbo/<alias>` in the Chat page, in any API call, or in the Tester.

Limits:

- Only one llama-server runs at a time. It starts on the first request. It stops after the idle time.
- Only one backend holds the GPU. Turbo unloads the Ollama models when it starts. An Ollama request stops Turbo.
- `num_ctx`, `num_gpu` and `keep_alive` are load-time settings of the profile. A request cannot change them.
- `/api/pull`, `/api/delete` and `/api/embed` do not work with `turbo/...` names.
- The `think` option depends on the chat template of the model. Some models ignore it.

## Voice (offline, free)

Voice chat runs on this PC. Speech to text uses whisper.cpp. Text to speech uses Piper. No cloud service is used.

Setup:

1. Double-click `setup-voice.bat`. It downloads whisper.cpp, the model `ggml-base` (multilingual, about 150 MB), Piper and one English voice into `voice\`.
2. The script checks each SHA-256 that the source gives. It writes the paths to `.env`.
3. Restart `start.bat`.
4. Add `-Model small` to use the bigger model (about 480 MB, more exact). Add `-Voice en_US-amy-medium` to choose another voice.
5. Add `-Gpu` to use the CUDA build of whisper.cpp. The default is the CPU build. It leaves the VRAM to the LLM.

Use it in the Chat:

- Mic button: hold it and speak, or tap once to start and tap again to stop. The text goes into the composer.
- Voice mode button: a hands-free conversation (see "Live voice on a phone").
- Switch on "Auto-send after speaking" in the speaker menu to send the text at once.
- Speaker button on a reply: "Read aloud". Press it again to stop.
- "Read replies aloud" in the speaker menu reads each reply aloud while it streams, sentence by sentence.
- "Stop", Escape and a new message stop the voice at once.
- If voice is not installed, the buttons say "Run setup-voice.bat".

Notes:

- The server starts whisper-server when you first speak. It stops it after `WHISPER_IDLE_MINUTES` of silence. No process stays behind.
- Whisper picks the language of each recording (`WHISPER_LANGUAGE=auto`). Set `en` or `ur` if a short phrase is detected wrongly.
- A recording can last up to 60 seconds. One spoken text can have up to 1000 characters.
- Routes (same auth as `/agent`): `GET /agent/voice/status`, `POST /agent/voice/warm`, `POST /agent/voice/transcribe` (16 kHz mono WAV) and `POST /agent/voice/speak` (`{"text": "..."}`, answer is `audio/wav`).

### Live voice on a phone

A browser allows live mic access only on a secure page. `http://192.168.x.x:3000` is not secure. The server solves this with its own certificate authority (CA).

How it works:

- On the first start, the server makes a local CA in `data\tls` (`ca.crt` and `ca.key`, valid for 10 years). The key stays on the PC. The server never sends it.
- The server signs a server certificate with the CA. The certificate lists `localhost`, `127.0.0.1`, the PC name and all LAN IPv4 addresses of the PC.
- The server makes the certificate again at the start when the LAN addresses change. The CA stays the same, so the phone keeps its trust.
- HTTPS runs on `HTTPS_PORT` (default `3443`) next to HTTP. Set `HTTPS_PORT=off` to turn it off.
- The public URL `/ca.crt` gives the CA certificate. It never gives a key.

Setup, once per phone:

1. Run `setup-firewall.bat` on the PC. It opens the HTTP port and the HTTPS port.
2. Open the Phone tab in the dashboard. It shows two QR codes.
3. Scan the first QR code with the phone camera. The phone downloads `localmind-ca.crt`.
4. Open Settings, Security, More security settings, Encryption and credentials.
5. Tap Install a certificate. Tap CA certificate. Tap Install anyway. Choose the file.
6. Scan the second QR code. Chrome opens `https://<pc address>:3443` with no warning.
7. Chrome on Android trusts a CA that the user installs. The menu names can differ on your phone.

Voice mode (hands-free):

- Tap the voice mode button (the waves icon) in the composer. A full-screen sheet opens.
- The mic stays open. The page finds each turn. A turn ends after about 700 ms of silence.
- The app transcribes your turn, sends it, streams the reply and reads it aloud sentence by sentence. Then it listens again.
- Talk while the app speaks. The voice and the reply stop, and your new turn starts.
- Tap "End" to close the sheet and release the mic.
- Whisper stays loaded while voice mode is open.

On plain HTTP (when the CA is not installed yet):

- The mic button shows "Open secure version". It opens the same page on HTTPS.
- If HTTPS is off, the mic button opens the recorder app of the phone. Record, then confirm. The page transcribes the file. This path is not live.
- Read aloud plays audio from the server. It works on HTTP. Tap once on the page first, so the browser allows sound.

Other options, without the CA:

1. Accept the browser warning on the HTTPS page. The mic works after you accept it. Chrome asks again after a while.
2. Use the Chrome flag:
   1. Open `chrome://flags/#unsafely-treat-insecure-origin-as-secure` in Chrome on the phone.
   2. Type the PC URL, for example `http://192.168.1.20:3000`.
   3. Set the flag to "Enabled". Tap "Relaunch".

To make all certificates again, stop the server, delete `data\tls` and start the server. Install the new CA on the phones.

Voice settings in `.env`: `WHISPER_SERVER_PATH`, `WHISPER_MODEL_PATH`, `WHISPER_PORT` (11436), `WHISPER_IDLE_MINUTES` (5), `WHISPER_USE_GPU` (false), `WHISPER_LANGUAGE` (auto), `PIPER_PATH`, `PIPER_VOICE_PATH` and `HTTPS_PORT` (3443, or `off`).

## Chat, History and Playground

- The Chat page is the first tab. It streams answers, shows thinking, renders Markdown and code, and takes image and text file attachments.
- Every chat from the Chat page and the Playground is saved in `DATA_DIR/chats`. The History tab lists them.
- Requests from other API clients are never saved. The request log holds no prompt text.
- Shortcuts: Ctrl+Shift+O (new chat), Ctrl+K (search), Esc (stop).

## Use the API from another device

- Native API: `http://IP:PORT/api`
- OpenAI style API: `http://IP:PORT/v1`
- Guide for AI clients: `http://IP:PORT/guide.md`

Give the guide link to an AI. The guide has the base URLs, the models, all endpoints, options and client code. It never shows the API key.

## Thinking (the `think` field)

- Only models with the "thinking" capability accept `think`. The Guide model table has a Thinking column.
- For a model without thinking, the server removes `think` (and `reasoning_effort` on `/v1`) and runs the request anyway.
- If you asked for thinking, the reply has the header `X-Think-Notice`. The request log shows `thinkIgnored`.
- A preset never adds `think` to a model without thinking. If `/api/show` fails, the request goes on unchanged.
- The Chat page, the Playground, the preset editor and the Tester follow the same rule.

## Inference harness (Harness tab)

Settings are in `DATA_DIR/harness.json`. Edit them in the Harness tab.

- Request queue: all generation calls (also `/agent`) wait in one queue. Default: one request at a time.
- Send `x-priority: interactive | normal | background`. The Chat page is interactive. The Tester and tuners are background. The default is normal.
- A request for the loaded model goes first inside its priority class, but no request waits more than `maxSwapDelayS` (20 s) for this rule.
- A full queue (50) or a wait over 300 s gives `503` with `Retry-After`. A client that disconnects leaves the queue.
- Background requests without `num_predict` get `maxPredictDefault` (4096). Ollama 0.40 does not stop a generation when the client leaves, so this cap limits the damage.
- `GET /admin/queue` and the Monitor tab show running and waiting requests (no prompt text). The request log has the queue wait.
- Pinned model: one model stays loaded (`keep_alive` -1). The server loads it again when it is idle and another model pushed it out.
- Response cache (off by default): only requests with `temperature` 0 or a `seed`, never agent requests. Header `x-cache: HIT | MISS`. The Harness tab has "Clear cache".
- Turbo requests carry `cache_prompt: true`, so llama-server reuses the prompt prefix.
- `router/auto`: the server picks a model from the tiers fast, smart, coder and vision (images, code, long or complex prompts). The header `x-routed-model` shows the choice. The optional LLM classifier asks the fast model for one word.

## Agent harness (tools for local models)

- `POST /agent/api/chat` (Ollama format, extra NDJSON lines `{"event":"tool_call"|"tool_result"}`) and `POST /agent/v1/chat/completions` (OpenAI format, final answer only). The same auth applies.
- The body can have `"agent": {"tools": [...], "collections": [...], "memory": true, "autoKnowledge": true}`. `memory` and `autoKnowledge` are off unless you send them. The model needs the "tools" capability. Max 8 steps, 20 s per tool, 180 s in total.
- Tools (each one on/off in the Harness tab): `calculator`, `datetime`, `web_search` (no key: DuckDuckGo over HTTP, plus Bing and Brave Search in a headless Chromium when HTTP fails or gives few results; results merged and deduplicated; options `max_results`, `time_range`, `region`, `site`, `safe_search`; cached 10 min), `deep_research` (2 to 4 searches, reads the top pages, returns ranked passages with numbered sources, max 60 s), `fetch_url` (readable markdown, JavaScript pages drawn in the browser; SSRF guard: private, loopback, link-local and metadata addresses, `file://` and `chrome://` are blocked, also after redirects and for every request the page makes), `search_documents`, `memory_save`, `memory_search` and `run_code` (off by default, needs Docker).
- Client `tools` sent to `/api` or `/v1` pass through unchanged.
- The request log has tool names, never tool content.
- Knowledge tab: collections, upload (.txt .md .pdf .docx .html .json .csv, code files, max 20 MB), search. The server keeps each original file in `DATA_DIR/knowledge/files/<collection>/` and its text next to it. See "Files and auto knowledge". Choose an Ollama embedding model in the Harness tab (for example `embeddinggemma` or `nomic-embed-text`). Run `ollama pull embeddinggemma` yourself. Turbo is not used for embeddings.

## MCP servers (tools from MCP)

The agent can use MCP servers as tools, like Claude Desktop does. It is free and local.

1. Open the MCP page in the dashboard.
2. Click "Add a server". Choose a free server from the list.
3. Or click "Import JSON". Paste the `mcpServers` block of your `claude_desktop_config.json`.
4. Wait for the green dot. The card shows the tool count.
5. Open the Tools menu in the chat. Turn on "Use tools". The MCP tools are listed by server.

Rules:

- The config file is `data/mcp.json`. It has the Claude Desktop shape (`command`, `args`, `env`, `cwd` for stdio; `url`, `headers` for http).
- Extra keys: `enabled`, `disabledTools` and `timeoutS` (default 30 s).
- Tool names look like `mcp__<server>__<tool>`. The text output is cut at 20000 characters. Images are dropped.
- MCP tools run on `/agent/*` only, and only when the request names them. `/api` and `/v1` never run them.
- Only the admin can change the config, because a server starts a program on this PC. Without `API_KEY`, only this PC can change it.
- The server shows env and header secrets as `********`. The request log has tool names, never arguments or results.
- On Windows, `npx` and `uvx` work as they are. When a server stops, the whole process tree ends.
- `npx` servers need Node.js. `uvx` servers need [uv](https://docs.astral.sh/uv/).

Free servers without a key:

| Name | Command |
|---|---|
| filesystem | `npx -y @modelcontextprotocol/server-filesystem <folder>` |
| fetch | `uvx mcp-server-fetch` |
| time | `uvx mcp-server-time` |
| sequential-thinking | `npx -y @modelcontextprotocol/server-sequential-thinking` |
| memory | `npx -y @modelcontextprotocol/server-memory` |

API (behind the API key): `GET|PUT /admin/mcp`, `POST /admin/mcp/import`, `POST /admin/mcp/:name/restart`, `GET /admin/mcp/status`.

## Pure model API

1. `/api/*` and `/v1/*` return only the output of the model. They work like the OpenAI and Claude APIs.
2. These paths never add knowledge, sources, memory notes or uploads to your request. Auto knowledge does not change them, even when it is on.
3. Knowledge, memory and tools are opt-in. Use `/agent/*` and send the flags in `"agent"` (`autoKnowledge`, `memory`, `tools`).
4. The only server side defaults are your presets (if you set any). Each preset value has a client override: send the same field in the request.
5. Other computers on the LAN can use `/api` and `/v1` with any OpenAI or Ollama client and get plain model output.

## Files and auto knowledge

1. Every file in the Knowledge tab is saved as it is in `DATA_DIR/knowledge/files/<collection>/<docId><ext>`. The extracted text is saved next to it. The Backup group `knowledge` includes both.
2. Types: `.txt .md .pdf .docx .html .json .csv` and code files. A PDF without a text layer gives an error. OCR is not supported.
3. `GET /admin/knowledge/<collection>/docs/<docId>/file` downloads the original. PDFs open in the browser. Other types download.
4. Deleting a document or a collection deletes its files.
5. Chat uploads: `POST /agent/sessions/<id>/files?filename=a.pdf` (raw body, max 20 MB). The file goes into the collection `chat-uploads` and is linked to the session.
6. If no embedding model works, the file and its text are kept with `embedded: false`. A re-embed job adds the vectors when a model is available.
7. After a chat upload, the server adds one memory entry ("User uploaded ..."). Turn it off with the setting `memoryNoteOnUpload`.
8. Auto knowledge: a request with `"agent": {"autoKnowledge": true}` embeds the latest user message and searches the files of the session first, then the chosen collections. The passages go into the latest user turn, never into the system prefix, so the KV cache prefix stays stable. The model cites them as `[1]`. Tools can be off.
9. The sources come back as a line `{"event":"sources","sources":[...]}` on `/agent/api/chat`. `/agent/v1/chat/completions` has the header `x-sources` only.
10. Harness settings `knowledge.autoKnowledge` (the default of the Chat page toggle), `autoKnowledgeCollections` (`["chat-uploads"]`; `"*"` means all), `autoKnowledgeTopK` (4), `autoKnowledgeMinScore` (0.35) and `autoKnowledgeMaxChars` (6000).
11. A new embedding model needs new vectors. Call `POST /admin/knowledge/reindex-all`. Progress is at `GET /admin/knowledge/jobs`. `POST /admin/knowledge/<collection>/docs/<docId>/reindex` does one document.
12. If no embedding model is set, the server selects an installed one (embeddinggemma, nomic-embed, mxbai-embed, bge, all-minilm, or any model with the "embedding" capability).
13. Embeddings run on the CPU (`agent.embedOnCpu`, default on) with `keep_alive` 30m. With `OLLAMA_MAX_LOADED_MODELS=2` (set by `setup-ollama-tuning.bat`), the chat model stays on the GPU. Embedding calls do not use the request queue.

## Context harness (sessions, compaction, memory)

- Send `session_id` to an agent endpoint. The server keeps the full history, so you send only the new message. Chats from the Chat page are sessions too.
- `POST/GET/DELETE /agent/sessions[/:id]`, `GET /agent/sessions/:id/context`, `POST /agent/sessions/:id/compact`.
- Prompt budget: `num_ctx` minus `num_predict` (or 1024). The server estimates tokens (3.5 characters each) and corrects the estimate with the real `prompt_eval_count`.
- At `compactAtPercent` (75%), the oldest turns become a "Summary so far" block, down to about 40%. The last `keepRecentTurns` (6) messages stay word for word. The full history stays for the UI.
- The prompt order is fixed (system, instructions, memories, summary, messages), so the Ollama prompt cache stays valid.
- Old tool results become a short stub. The newest 2 stay in full.
- Memory tab: instructions (like CLAUDE.md) and long-term memories. Optional auto extraction after a session is idle. Top memories are chosen once at the start of a session.
- Chat page: context meter, "Conversation summarized" divider, "Compact now" button and the `/compact` command.

## Projects (a role for chats)

A project gives chats a role. The role is a system prompt, for example "Doctor" or "English teacher".

1. In the Chat sidebar, find the section "Projects". Click "+" to make a project.
2. Fill in the name and the icon. Write the system prompt, or click "Start from template". The templates are Doctor, Teacher, Code reviewer, Translator, Writing coach and Interviewer. You can edit all of them.
3. Set the default model, thinking, temperature and context window. They apply to new chats in the project.
4. Drop files on the project page. The first file makes the knowledge collection `project-<id>`. Chats in the project search it when Knowledge is on.
5. Choose the memory scope. `global`: the chats use all memories. `project`: the chats use only the memories of this project. `off`: no memory.
6. Click "New chat in project". The chat header shows the project chip. Use "Move to project..." in the menu of a chat to move a chat in or out.
7. Chats of a project are nested under the project in the sidebar. They are not in the main chat history. Search finds them.
8. To delete a project, you choose what happens to its chats: keep them (they move out of the project) or delete them. The server never deletes chats without this choice. The files of the project stay in the Knowledge tab.

Rules:

- Projects are in `DATA_DIR/projects.json`. The Backup group `settings` includes this file.
- The prompt order is fixed: project role, instructions, memories, summary, messages. The prompt prefix stays the same until you edit the role.
- A system prompt that you set in the settings of one chat wins over the project role.
- `/api` and `/v1` do not use projects. The agent endpoints accept `project_id`. See the Projects section of `/guide.md`.
- A new session in a project takes the default model of the project when the request names none. A request to an agent endpoint always names its model.

## Compare models, prompts and sharing (Chat)

### Compare models

1. Click "Compare" in the message box.
2. Choose 2 or 3 models.
3. Type a message and send it.
4. The server runs the models one after another. The GPU holds one model at a time.
5. On a PC the answers show side by side. On a phone they show as tabs. Swipe to change the tab.
6. Click "Use this answer" under the answer that you want to keep.
7. The chat keeps that answer. The chat continues with that model.
8. The other answers stay with the message. Click "other answers" to read them again.

Rules:

- Tools run only on models with the tools capability. Knowledge and memory follow the chat switches.
- A compare turn does not use the chat session. The server gets the full history with each model. Files that you attached to the chat are not searched.
- Click "Stop" to end the run. Click "Discard" to drop all answers.

### Prompts and slash commands

1. Open "Prompts" in the Studio list. Add a prompt with a name, a slash command, a text and tags.
2. In the chat, type `/`. A menu opens. Type more letters to filter it.
3. Use the arrow keys and Enter, or tap an item. Press Esc to close the menu.
4. The prompt text goes into the message box. The cursor goes to `{{input}}`.
5. `{{selection}}` becomes the text that you selected on the page before.
6. `/compact` is built in. It summarizes older messages.

Starter prompts: summarize, translate to Urdu, explain code, fix grammar, write email, make bullet points. They are in `DATA_DIR/prompts.json` after your first change. The Backup group `settings` includes this file.

### Export and share

1. Open the menu of a chat in the sidebar.
2. "Export as Markdown" downloads a `.md` file. The thinking is in a collapsed `<details>` block.
3. "Export as PDF" opens the print dialog. Choose "Save as PDF".
4. "Share link..." makes a read-only copy at `/s/<id>`. Anyone on your network can open it without the API key.
5. The copy shows only that chat. Later messages do not show up. The id has 128 random bits.
6. Revoke a link in the "Shared chats" card on the Prompts page. The link stops working at once.

Snapshots are in `DATA_DIR/shares`. They are not in the backup.

## Start at Windows login (optional)

1. Open Task Scheduler.
2. Click "Create Task".
3. On the "General" tab, enter the name "LocalMind".
4. On the "Triggers" tab, add the trigger "At log on".
5. On the "Actions" tab, add the action "Start a program". Select `start.bat`. Set "Start in" to the project folder.
6. Click OK.

## Development

1. Run `npm install`.
2. Run `npm run dev`. The server runs on port 3000 and Vite on port 5173.
3. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` before you commit.

## Pull from Hugging Face

1. Open the Pull tab. Type `hf.co/<user>/<repo>` or `hf.co/<user>/<repo>:<quant>`.
2. You can paste a `https://huggingface.co/<user>/<repo>` URL. The tab changes it to the `hf.co/` form.
3. Click "Browse quants". The server reads the public repo and lists the GGUF files with their sizes.
4. Green means the file fits in 8 GB VRAM (under about 7 GB). Yellow means partial offload to RAM (up to about 30 GB). Red means too big for 8 GB VRAM and 32 GB RAM.
5. `IQ4_XS` and `Q4_K_M` are the best balance on 8 GB. Unsloth "UD" dynamic quants are often smarter at the same size.
6. The server calls only `huggingface.co`, with a time limit and a size limit, and keeps the answer for 10 minutes.

## Usage dashboard (Usage tab)

1. The server saves one JSON file per day in `DATA_DIR/usage/`. It stores model, backend, endpoint, device, token counts, time, speed, queue wait, status and cache hit. It never stores prompts or answers.
2. The device name is the IP address. Give an IP a name in the Usage tab. Names also apply to old requests.
3. `USAGE_KEEP_DAYS` (default `365`) sets how many days stay on disk.
4. The Usage tab has a range picker (7, 30, 90 days), tiles, three charts and a table "Models by last use" with a Delete button.
5. The usage files are the `usage` group in a backup.
6. API: `GET /admin/usage?from=&to=&groupBy=day|model|device|endpoint` and `GET /admin/usage/models-disk`.

## Phone layout

The web page works on phones. The tab bar scrolls sideways. Tables scroll inside their own box. Buttons are at least 44 px high. Inputs use 16 px text, so Android does not zoom. Dialogs fill the screen.

## Backup and restore (Backup tab)

A backup is a `.zip` file with `manifest.json` and your data. It never holds model files, `.env` or the API key.

1. Groups: `chats`, `settings` (presets, Turbo profiles, harness, projects), `knowledge` (collections and the uploaded files), `memory` and `usage`.
2. Open the Backup tab. Choose groups. Click "Download" or "Save on server now".
3. Stored backups go to `BACKUP_DIR` (default `backups/`). Kinds: `auto`, `manual` and `pre-restore`.
4. To restore, choose a zip file or a stored backup. The tab shows the backup summary first.
5. Mode `merge` keeps all your data and adds what is missing. It adds chats by id, memories by id and knowledge collections by name. Settings files take only the keys in the backup.
6. Mode `replace` swaps the chosen groups fully. Type `RESTORE` to confirm.
7. Before each restore, the server saves a `pre-restore-*.zip` of all your data in `BACKUP_DIR`.
8. The server stages the restore in `DATA_DIR/.restore-pending`, then exits with code 75. At the next start it applies the restore. If this fails, it rolls back from the `pre-restore` backup.
9. The server checks the zip before it stages it: manifest, format version, sha256 of every file, safe paths, no symlinks, entry count and total size.

Restart after a restore:

- Windows: `start.bat` starts the server again when the exit code is 75. Any other exit code ends the loop.
- Linux and macOS: `npm start` runs `scripts/run.mjs`, which does the same. If you start `node server/dist/index.js` yourself, start it again by hand after the restore.

Automatic backups:

| Variable | Default | Meaning |
|---|---|---|
| `BACKUP_DIR` | `./backups` | Folder for stored backups. |
| `BACKUP_AUTO` | `true` | One backup per day, at the first idle moment after 03:00. Also at start if the last one is older than 24 hours. |
| `BACKUP_KEEP` | `7` | Number of `auto` backups to keep. The server never deletes `manual` or `pre-restore` backups. |
| `BACKUP_MAX_MB` | `2048` | Size limit for a backup, an upload and the unpacked data (max 4000). |

API (all behind the API key): `GET /admin/backup?groups=`, `POST /admin/restore?mode=merge|replace` (raw zip body, `Content-Type: application/octet-stream`), `GET|POST /admin/backups`, `GET|DELETE /admin/backups/:name`, `POST /admin/backups/:name/restore?mode=`.


## Search browser (Chromium)

`web_search`, `fetch_url` and `deep_research` use one headless Chromium for pages that need JavaScript and for the Bing and Brave Search fallback.

1. `start.bat` installs Chromium once, on the first start.
2. To install it by hand, run `npm run setup:browser` in the project folder.
3. The browser starts at the first use. It closes after 5 minutes without use and when the server stops.
4. The server also runs without Chromium. It then logs one warning and uses HTTP only.
5. The Harness tab shows if the browser is installed.
