import { lanAddresses } from './network.js';
import { ollamaGet, ollamaPost } from './ollama.js';
import { isPlainObject, type PresetMap } from './presets.js';

export interface GuideModel {
  name: string;
  sizeBytes: number | null;
  parameterSize: string | null;
  quantization: string | null;
  contextLength: number | null;
  /** Has the "thinking" capability. Null when it is unknown. */
  thinking: boolean | null;
}

export interface GuideData {
  addresses: string[];
  port: number;
  authEnabled: boolean;
  ollamaVersion: string | null;
  models: GuideModel[];
  presets: PresetMap;
}

const FENCE = '```';
const KEY_PLACEHOLDER = '<API_KEY>';
const MODEL_PLACEHOLDER = '<MODEL_NAME>';
const BYTES_PER_GB = 1024 ** 3;
// A model above this size does not fit in 8 GB VRAM together with its context.
const VRAM_FIT_LIMIT_BYTES = 7 * BYTES_PER_GB;

function fence(lang: string, code: string): string {
  return `${FENCE}${lang}\n${code.trim()}\n${FENCE}`;
}

function formatSize(bytes: number | null): string {
  return bytes === null ? 'unknown' : `${(bytes / BYTES_PER_GB).toFixed(1)} GB`;
}

export function pickDefaultModel(models: GuideModel[]): string {
  const fitting = models.find((model) => model.sizeBytes !== null && model.sizeBytes <= VRAM_FIT_LIMIT_BYTES);
  return (fitting ?? models[0])?.name ?? MODEL_PLACEHOLDER;
}

/** The guide is public. With auth on, the system prompts of the presets stay private. */
function publicPreset(preset: PresetMap[string], authEnabled: boolean): PresetMap[string] {
  if (!authEnabled) return preset;
  return { ...preset, system: undefined }; // JSON leaves an undefined value out
}

function modelsSection(models: GuideModel[], presets: PresetMap, authEnabled: boolean): string {
  if (models.length === 0) {
    return 'No model list is available now (Ollama is down or no model is installed). Call `GET /api/tags` later.';
  }
  const rows = models.map((m) => {
    const context = m.contextLength === null ? 'unknown' : String(m.contextLength);
    const preset = presets[m.name];
    const defaults = preset ? `\`${JSON.stringify(publicPreset(preset, authEnabled))}\`` : 'none';
    const thinking = m.thinking === null ? 'unknown' : m.thinking ? 'yes' : 'no';
    return `| \`${m.name}\` | ${formatSize(m.sizeBytes)} | ${m.parameterSize ?? '-'} | ${m.quantization ?? '-'} | ${context} | ${thinking} | ${defaults} |`;
  });
  return [
    '| Model | Size | Parameters | Quantization | Max context | Thinking | Server defaults (preset) |',
    '|---|---|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

function authSection(authEnabled: boolean): string {
  if (!authEnabled) return 'Authentication is OFF. Send no key.';
  return [
    'Authentication is ON. Every call to `/api`, `/v1` and `/admin` needs one of these headers:',
    '',
    `- \`Authorization: Bearer ${KEY_PLACEHOLDER}\``,
    `- \`x-api-key: ${KEY_PLACEHOLDER}\``,
    '',
    `Replace \`${KEY_PLACEHOLDER}\` with the real key. Ask the owner of the server for it. This guide never shows the key.`,
    'A missing or wrong key gives `401`.',
  ].join('\n');
}

const OPTIONS_TABLE = `
| Option | Type | Meaning | Sensible range |
|---|---|---|---|
| \`num_ctx\` | int | Context window in tokens (prompt + reply). More context uses more VRAM. | 2048 to 8192 (up to 16384 on small models) |
| \`num_predict\` | int | Maximum tokens to generate. \`-1\` means no limit. | 64 to 2048 |
| \`temperature\` | float | Randomness. 0 is stable, high is creative. | 0 to 1.5 (default 0.8) |
| \`top_p\` | float | Nucleus sampling. Keep tokens up to this probability mass. | 0.7 to 1.0 |
| \`top_k\` | int | Keep only the k most likely tokens. | 20 to 100 |
| \`min_p\` | float | Drop tokens below this share of the best token. | 0.0 to 0.2 |
| \`repeat_penalty\` | float | Penalty for repeated tokens. | 1.0 to 1.3 |
| \`repeat_last_n\` | int | How many recent tokens the repeat penalty checks. 0 is off. | 0 to 256 (default 64) |
| \`seed\` | int | Fixed seed. Same seed and temperature 0 gives the same reply. | any integer |
| \`stop\` | string[] | Stop sequences. Generation ends when one appears. | up to 4 short strings |
| \`keep_alive\` | string or number | How long the model stays in VRAM after the call. Top level field, not inside \`options\`. | \`"5m"\`, \`"1h"\`, \`0\` (unload now), \`-1\` (forever) |
| \`format\` | string or object | \`"json"\` forces valid JSON. A JSON schema object forces that structure. Top level field. | \`"json"\` or a schema |
| \`think\` | bool | Turn thinking on or off for models that can think. The thought text is in \`message.thinking\`. Top level field. | \`true\` or \`false\` |
| \`images\` | string[] | Base64 images (no data: prefix) in a message or in /api/generate. Needs a vision model. | small images |
| \`tools\` | object[] | Function definitions the model may call. The reply has \`message.tool_calls\`. | JSON schema functions |
`.trim();

function quickChecklist(base: string, nativeBase: string, auth: boolean, model: string): string {
  const header = auth ? ` -H "Authorization: Bearer ${KEY_PLACEHOLDER}"` : '';
  return [
    `1. Base URL (native): \`${nativeBase}\``,
    `2. Base URL (OpenAI compatible): \`${base}/v1\``,
    `3. Auth: ${auth ? `ON. Send \`Authorization: Bearer ${KEY_PLACEHOLDER}\`.` : 'OFF. Send no key.'}`,
    `4. Default model to use: \`${model}\``,
    '5. First test command:',
    '',
    fence(
      'bash',
      `curl ${base}/api/chat${header} -d '{"model":"${model}","messages":[{"role":"user","content":"Say hi"}],"stream":false}'`,
    ),
    '',
    '6. If the test works, you get JSON with `message.content`. If not, read "Errors and fixes" below.',
  ].join('\n');
}

function endpointsSection(base: string, model: string): string {
  const m = JSON.stringify(model);
  return `
Streaming: \`/api/*\` streams NDJSON (one JSON object per line, last line has \`"done": true\` and the stats). \`/v1/*\` streams SSE (\`data: {...}\` lines, end with \`data: [DONE]\`). Send \`"stream": false\` to get one JSON reply instead. Native endpoints stream by default. \`/v1\` endpoints do not.

### POST ${base}/api/chat
Chat with a model. Send the full message history each time. Roles: \`system\`, \`user\`, \`assistant\`, \`tool\`.

${fence('json', `{ "model": ${m}, "messages": [{"role": "user", "content": "Why is the sky blue?"}], "stream": false, "options": {"temperature": 0.2, "num_predict": 200} }`)}

Response (\`stream: false\`):

${fence('json', `{ "model": ${m}, "created_at": "2025-01-01T10:00:00Z", "message": {"role": "assistant", "content": "Because of Rayleigh scattering..."}, "done": true, "done_reason": "stop", "total_duration": 1200000000, "load_duration": 90000000, "prompt_eval_count": 14, "prompt_eval_duration": 80000000, "eval_count": 60, "eval_duration": 1000000000 }`)}

Speed in tokens per second = \`eval_count / (eval_duration / 1e9)\`. Durations are in nanoseconds.

### POST ${base}/api/generate
Single prompt completion without history. Fields: \`model\`, \`prompt\`, optional \`system\`, \`suffix\`, \`images\`, \`format\`, \`options\`, \`keep_alive\`, \`stream\`. Reply text is in \`response\`.

${fence('json', `{ "model": ${m}, "prompt": "Write a haiku about rain.", "stream": false }`)}

Response: \`{ "model": ..., "response": "...", "done": true, "eval_count": 20, "eval_duration": 400000000, ... }\`. Use \`{"model": ${m}, "keep_alive": 0}\` to unload a model.

### POST ${base}/api/embed
Make embedding vectors. Use an embedding model. \`input\` is a string or an array of strings.

${fence('json', `{ "model": "nomic-embed-text", "input": ["first text", "second text"] }`)}

Response: \`{ "model": "nomic-embed-text", "embeddings": [[0.01, -0.02, ...], [...]], "prompt_eval_count": 6 }\`

### GET ${base}/api/tags
List installed models. Response: \`{ "models": [{ "name": "qwen3:4b", "size": 2500000000, "modified_at": "...", "details": { "family": "qwen3", "parameter_size": "4.0B", "quantization_level": "Q4_K_M" } }] }\`

### GET ${base}/api/ps
List models loaded in memory now. Response: \`{ "models": [{ "name": "qwen3:4b", "size": 3900000000, "size_vram": 3900000000, "expires_at": "..." }] }\`. If \`size_vram\` is smaller than \`size\`, part of the model runs on the CPU.

### POST ${base}/api/show
Model details: parameters, template, modelfile, context length (\`model_info\`).

${fence('json', `{ "model": ${m} }`)}

### POST ${base}/api/pull
Download a model. Streams progress lines like \`{"status":"pulling abc123","total":2500000000,"completed":1200000}\`. The last line is \`{"status":"success"}\`. Send \`"stream": false\` to wait for one reply. Large models take a long time. Ask the owner before you pull one.

${fence('json', `{ "model": "gemma3:4b" }`)}

Hugging Face: pull a GGUF repo with \`{ "model": "hf.co/<user>/<repo>:<quant>" }\`, for example \`hf.co/unsloth/Qwen3-4B-GGUF:Q4_K_M\`. The quant is optional. \`GET ${base}/admin/hf/quants?repo=<user>/<repo>\` lists the quants of a public repo with their sizes and a fit flag: \`fits\` (under about 7 GB, all in 8 GB VRAM), \`partial\` (up to about 30 GB, partly in RAM, slower) or \`too-big\`. IQ4_XS and Q4_K_M are the best balance on 8 GB. Unsloth "UD" dynamic quants are often smarter at the same size.

### DELETE ${base}/api/delete
Remove a model from the disk. This cannot be undone. Ask the owner first.

${fence('json', `{ "model": "gemma3:4b" }`)}

Response: HTTP 200 with an empty body.

### POST ${base}/v1/chat/completions
OpenAI compatible chat. Supports \`messages\`, \`stream\`, \`temperature\`, \`top_p\`, \`max_tokens\`, \`seed\`, \`stop\`, \`response_format\`, \`tools\`, and images as \`image_url\` content parts.

${fence('json', `{ "model": ${m}, "messages": [{"role": "user", "content": "Hello"}], "max_tokens": 100 }`)}

Response: \`{ "id": "chatcmpl-123", "object": "chat.completion", "model": ${m}, "choices": [{"index": 0, "message": {"role": "assistant", "content": "Hi!"}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 9, "completion_tokens": 3, "total_tokens": 12} }\`

\`/v1\` has no \`num_ctx\`, \`top_k\`, \`min_p\` or \`keep_alive\`. Use the native \`/api\` for those, or set a preset on the server.

### GET ${base}/v1/models
List models in OpenAI format: \`{ "object": "list", "data": [{ "id": "qwen3:4b", "object": "model", "owned_by": "library" }] }\`

### POST ${base}/v1/embeddings
OpenAI compatible embeddings.

${fence('json', `{ "model": "nomic-embed-text", "input": "text to embed" }`)}

Response: \`{ "object": "list", "data": [{ "object": "embedding", "index": 0, "embedding": [0.01, ...] }], "model": "nomic-embed-text" }\`
`.trim();
}

function clientSetup(base: string, model: string, auth: boolean): string {
  const curlAuth = auth ? ` \\\n  -H "Authorization: Bearer ${KEY_PLACEHOLDER}"` : '';
  const pyHeaders = auth ? `HEADERS = {"Authorization": "Bearer ${KEY_PLACEHOLDER}"}` : 'HEADERS = {}';
  const jsHeaders = auth ? `, Authorization: "Bearer ${KEY_PLACEHOLDER}"` : '';
  const apiKey = auth ? KEY_PLACEHOLDER : 'not-needed';
  return `
### curl

${fence('bash', `# Non-streaming
curl ${base}/api/chat \\
  -H "Content-Type: application/json"${curlAuth} \\
  -d '{"model":"${model}","messages":[{"role":"user","content":"Hello"}],"stream":false}'

# Streaming (-N turns off curl buffering)
curl -N ${base}/api/chat \\
  -H "Content-Type: application/json"${curlAuth} \\
  -d '{"model":"${model}","messages":[{"role":"user","content":"Hello"}]}'`)}

### Python with requests

${fence('python', `import json
import requests

BASE = "${base}"
${pyHeaders}

# Non-streaming
r = requests.post(f"{BASE}/api/chat", headers=HEADERS, timeout=300, json={
    "model": "${model}",
    "messages": [{"role": "user", "content": "Hello"}],
    "stream": False,
    "options": {"temperature": 0.2},
})
r.raise_for_status()
print(r.json()["message"]["content"])

# Streaming (NDJSON)
with requests.post(f"{BASE}/api/chat", headers=HEADERS, stream=True, timeout=300, json={
    "model": "${model}",
    "messages": [{"role": "user", "content": "Hello"}],
}) as r:
    r.raise_for_status()
    for line in r.iter_lines():
        if line:
            chunk = json.loads(line)
            print(chunk["message"]["content"], end="", flush=True)`)}

### Python with the openai SDK

${fence('python', `from openai import OpenAI

client = OpenAI(base_url="${base}/v1", api_key="${apiKey}")

reply = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "Hello"}],
)
print(reply.choices[0].message.content)

# Streaming
for chunk in client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "Hello"}],
    stream=True,
):
    print(chunk.choices[0].delta.content or "", end="", flush=True)`)}

### JavaScript fetch with stream parsing (browser or Node 18+)

${fence('javascript', `const BASE = "${base}";

const response = await fetch(\`\${BASE}/api/chat\`, {
  method: "POST",
  headers: { "Content-Type": "application/json"${jsHeaders} },
  body: JSON.stringify({
    model: "${model}",
    messages: [{ role: "user", content: "Hello" }],
  }),
});
if (!response.ok) throw new Error(\`HTTP \${response.status}: \${await response.text()}\`);

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = "";
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split("\\n");
  buffer = lines.pop() ?? ""; // keep the unfinished line
  for (const line of lines) {
    if (!line.trim()) continue;
    const chunk = JSON.parse(line);
    if (chunk.message?.content) process.stdout.write(chunk.message.content);
  }
}`)}

### Official ollama libraries with a custom host

${fence('python', `from ollama import Client

client = Client(host="${base}"${auth ? `, headers={"Authorization": "Bearer ${KEY_PLACEHOLDER}"}` : ''})
reply = client.chat(model="${model}", messages=[{"role": "user", "content": "Hello"}])
print(reply["message"]["content"])`)}

${fence('javascript', `import { Ollama } from "ollama";

const ollama = new Ollama({ host: "${base}"${auth ? `, headers: { Authorization: "Bearer ${KEY_PLACEHOLDER}" }` : ''} });
const reply = await ollama.chat({ model: "${model}", messages: [{ role: "user", content: "Hello" }] });
console.log(reply.message.content);`)}

### LangChain (Python)

${fence('python', `from langchain_openai import ChatOpenAI

llm = ChatOpenAI(base_url="${base}/v1", api_key="${apiKey}", model="${model}", temperature=0.2)
print(llm.invoke("Hello").content)`)}

### Continue.dev (\`config.yaml\`)

${fence('yaml', `models:
  - name: LAN Ollama
    provider: ollama
    model: ${model}
    apiBase: ${base}${auth ? `\n    requestOptions:\n      headers:\n        Authorization: "Bearer ${KEY_PLACEHOLDER}"` : ''}`)}

### Open WebUI

Open "Admin Settings" then "Connections".${auth ? '' : ' Leave the key empty.'} Use one of these:

- Ollama API: URL \`${base}\`${auth ? `, header or key \`${KEY_PLACEHOLDER}\`` : ''}
- OpenAI API: URL \`${base}/v1\`, key \`${apiKey}\`
`.trim();
}

const ERRORS_SECTION = `
| Code | Meaning | Fix |
|---|---|---|
| \`401\` | Auth is on and the key is missing or wrong. | Send \`Authorization: Bearer <API_KEY>\` or \`x-api-key: <API_KEY>\`. Ask the owner for the key. |
| \`404\` \`model "x" not found\` | The model is not installed. | Call \`GET /api/tags\`. Use an exact name from that list, with the tag (for example \`qwen3:4b\`). |
| \`400\` | Bad JSON or a wrong field. | Check the JSON syntax and the field names. A model that does not support \`think\` or \`tools\` also gives 400. Remove that field. |
| \`413\` | Body larger than 50 MB. | Make the images smaller. |
| \`502\` | This server cannot reach Ollama. | Ollama is down on the PC. Ask the owner to start Ollama. |
| \`500\` | Ollama failed (for example, out of memory). | Use a smaller model or a smaller \`num_ctx\`. Try again. |
| Connection refused or timeout | Wrong IP or port, the PC is off, or the firewall blocks the port. | Check the base URL. Check that the PC runs. The owner must allow the port in the Windows firewall. |
| Slow first reply | The model loads into VRAM first. | Wait. Later calls are faster while the model stays loaded (\`keep_alive\`). |
`.trim();

const CONNECTION_SECTION = `
If a device cannot connect, check these points in order:

1. Firewall: the owner runs \`setup-firewall.bat\` once on the PC. It opens the server port for Private and Domain networks.
2. Public profile: if the PC network is set to "Public", change it to "Private" in Windows Settings (Network and Internet, then the Wi-Fi or Ethernet properties).
3. Wrong IP: the PC IP can change. Run \`ipconfig\` on the PC and use the IPv4 address of the active network card.
4. Antivirus firewall: a third party antivirus can have its own firewall. Allow the server port there too.
5. Same subnet: the client and the PC must be on the same network (for example both on 192.168.1.x). A guest Wi-Fi or a VPN often blocks this.
6. Test from the client: \`curl http://IP:PORT/api/tags\`. A JSON reply means the connection works.

Do not port-forward this server on the router. It must stay inside the LAN.
`.trim();

const PERFORMANCE_SECTION = `
- The owner runs \`setup-ollama-tuning.bat\` once. It sets \`OLLAMA_FLASH_ATTENTION=1\` (less VRAM for context), \`OLLAMA_KV_CACHE_TYPE=q8_0\` (KV cache uses about half the VRAM), \`OLLAMA_NUM_PARALLEL=1\` (no extra KV cache copies), \`OLLAMA_MAX_LOADED_MODELS=2\` (the chat model on the GPU, the embedding model on the CPU) and \`OLLAMA_CONTEXT_LENGTH=8192\` (default context).
- A larger \`num_ctx\` uses more VRAM. Send the smallest \`num_ctx\` that your task needs.
- MoE models (Mixture of Experts) keep most experts in system RAM. Only the active parameters decide the speed, so a big MoE model can still be fast.
- Check \`GET /api/ps\`: \`size_vram / size\` is the share of the model on the GPU. 100% is the fastest.
- The dashboard has an auto-tuner ("Optimize" on the Models tab). It tests \`num_ctx\`, \`num_thread\`, \`num_batch\` and \`num_gpu\` and saves the best values as the model preset.
`.trim();

const VOICE_SECTION = `
Voice is optional and offline. Speech to text uses whisper.cpp. Text to speech uses Piper.

- Setup: the owner runs \`setup-voice.bat\` and restarts the server.
- \`GET /agent/voice/status\` says if the programs and models are found.
- \`POST /agent/voice/transcribe\` takes a 16 kHz mono 16-bit WAV file (raw body, 60 seconds at most). It returns \`{"text": "..."}\`.
- \`POST /agent/voice/speak\` takes \`{"text": "..."}\` (1000 characters at most). It returns \`audio/wav\`.
- These routes use the same auth as \`/agent\`.
- Whisper runs on the CPU, so the LLM keeps the VRAM. The owner can set \`WHISPER_USE_GPU=true\`.
- \`POST /agent/voice/warm\` loads whisper and keeps it loaded.
- A phone needs HTTPS for the live mic. The server runs HTTPS on \`HTTPS_PORT\` (default 3443) with its own local CA. The public URL \`/ca.crt\` gives the CA certificate. The owner installs it on the phone (Phone tab). On HTTP the phone recorder app opens instead.
`.trim();

const TURBO_SECTION = `
Turbo is an optional second backend: llama.cpp \`llama-server\`. Ollama stays the main backend.

- Use it for big MoE models (Mixture of Experts). Turbo can keep the expert weights of N layers in system RAM (\`n-cpu-moe\`) and the rest in VRAM.
- Setup: the owner runs \`setup-turbo.bat\`, restarts the server, opens the Turbo tab and creates a profile. A profile reuses the GGUF file of an Ollama model. No second download is needed.
- Names: a profile called \`moe\` is the model \`turbo/moe\`. It appears in \`/api/tags\` and \`/v1/models\` with family \`turbo\`. Use it in \`/api/chat\`, \`/api/generate\`, \`/v1/chat/completions\`, \`/v1/completions\` and \`/v1/embeddings\`.
- The first request starts the server (this can take a minute). It stops after 10 idle minutes, or when an Ollama model runs. Only one backend holds the GPU at a time. Switching costs load time.
- Limits: \`num_ctx\`, \`num_gpu\` and \`keep_alive\` are load-time settings of the profile and are ignored per request. \`/api/pull\`, \`/api/delete\` and \`/api/embed\` do not work with turbo names (use \`/v1/embeddings\`). Model defaults (presets) apply to the request options.
`.trim();

const HARDWARE_SECTION = `
- GPU: NVIDIA RTX 2060 Super with 8 GB VRAM. RAM: 32 GB. CPU: Ryzen 5 5600.
- A model of about 7 GB or less fits fully in VRAM and runs fast.
- A bigger model runs partly in RAM and CPU. It works but it is much slower.
- A larger \`num_ctx\` uses more VRAM (the KV cache grows). If a model gets slow, lower \`num_ctx\`.
- Only one or two models stay loaded at once. A new model unloads an old one when VRAM is full. Switching models costs load time.
- Calls to the same model queue up. Do not send many parallel requests.
`.trim();

const PRESET_RULES = `
The server owner can set per-model defaults (a "preset"). The server adds them to your request when you do not send them.

- Client values always win. A preset only fills keys that your request leaves out. This also applies to single keys inside \`options\`.
- Native \`/api/chat\`, \`/api/generate\`, \`/api/embed\`: \`options\`, \`keep_alive\`, \`think\` and \`system\` can be filled. (\`system\` becomes the first message in \`/api/chat\` when you send no system message. \`/api/embed\` only uses \`options\` and \`keep_alive\`.)
- OpenAI \`/v1/chat/completions\` and \`/v1/completions\`: only \`temperature\`, \`top_p\`, \`seed\`, \`stop\` and \`max_tokens\` (from \`num_predict\`) are filled.
- The key \`"*"\` is a global preset for all models. Order: client request, then model preset, then \`"*"\` preset.
- To override a default, send your own value in the request.
`.trim();

function harnessSections(base: string, authEnabled: boolean): string {
  const key = authEnabled ? ` -H "Authorization: Bearer ${KEY_PLACEHOLDER}"` : '';
  return `
## Thinking (the think field)

Only models with the "thinking" capability accept \`think\` (see the Thinking column in the model table). The server checks this with \`/api/show\` (cached for 10 minutes).

- A model without thinking gets no \`think\` field. For \`/v1\` the server also removes \`reasoning_effort\`. The request still runs.
- If you asked for thinking, the reply has the header \`X-Think-Notice: model has no thinking capability; think ignored\`. The request log shows \`thinkIgnored: true\`.
- A preset never adds \`think\` to a model without thinking.
- If \`/api/show\` fails, the server sends the request on unchanged.

## Request queue and priority

All generation calls (\`/api/chat\`, \`/api/generate\`, \`/v1/chat/completions\`, \`/v1/completions\`, and the \`/agent\` endpoints) go through one queue. The default is one request at a time (one GPU).

- Send \`x-priority: interactive\`, \`normal\` or \`background\`. The default is \`normal\`. The Chat page sends \`interactive\`. Batch jobs should send \`background\`.
- A request for the model that is loaded now goes first inside its priority class. No request waits more than \`maxSwapDelayS\` (20 s) because of this rule.
- A full queue gives \`503\` with a \`Retry-After\` header. A request that waits more than 300 s also gives \`503\`. A client that disconnects leaves the queue.
- A background request that sets no output limit gets \`num_predict\` = \`maxPredictDefault\` (4096). Set \`options.num_predict\` to choose your own.
- \`GET ${base}/admin/queue\` lists running and waiting requests (no prompt text).
- Settings are in the Harness tab (file \`data/harness.json\`). An optional pinned model stays loaded (\`keep_alive\` -1).

## Response cache

The cache is OFF by default. When it is on, it stores only deterministic requests: \`temperature\` 0, or a \`seed\` set. It never stores agent requests.

- The key is a SHA-256 of the path and the request body. The cache is an LRU with a size limit and a time limit.
- The reply has \`x-cache: HIT\` or \`x-cache: MISS\`. A stream reply is replayed chunk by chunk.
- \`DELETE ${base}/admin/cache\` clears it (also the "Clear cache" button in the Harness tab).

## Model router: router/auto

Use the model name \`router/auto\` on \`/api/chat\`, \`/api/generate\`, \`/v1/chat/completions\` and the agent endpoints. The server picks a real model from the tiers fast, smart, coder and vision (set in the Harness tab).

1. Images go to vision.
2. Code (code fences, language words, "function", "bug") goes to coder.
3. Long or complex prompts, or \`think: true\`, go to smart.
4. All other prompts go to fast.

An empty tier falls back to smart, then fast. The optional LLM classifier asks the fast model for one word. The reply header \`x-routed-model\` names the chosen model. \`router/auto\` is in \`/api/tags\` and \`/v1/models\`.

## Pure model API

- \`/api/*\` and \`/v1/*\` return only the output of the model. They work like the OpenAI and Claude APIs.
- These paths never add knowledge, sources, memory notes or uploads to your request.
- Knowledge, memory and tools are opt-in. Use \`/agent/*\` and send the flags in \`"agent"\`.
- Presets (if you set any) are the only server side defaults. Each value has a client override: send the same field in the request.

## Agent endpoints (tools for local models)

The agent endpoints run a tool loop on the server (max 8 steps). They need a model with the "tools" capability. They use Ollama models only.

- \`POST ${base}/agent/api/chat\`: Ollama format. NDJSON lines. Extra lines \`{"event":"tool_call",...}\` and \`{"event":"tool_result",...}\` come before the content chunks.
- \`POST ${base}/agent/v1/chat/completions\`: OpenAI format. The final answer only.
- The body can hold \`"agent": {"tools": ["calculator"], "collections": ["docs"], "memory": true, "autoKnowledge": true}\`. \`memory\` and \`autoKnowledge\` are off unless you send them. \`tools: []\` gives a plain chat. No \`tools\` field means all tools that are on and usable.
- If you send your own \`tools\` to \`/api/chat\` or \`/v1/chat/completions\`, they pass through unchanged. Your client then runs the tools.

Built-in tools (each one can be switched off in the Harness tab):

| Tool | What it does |
|---|---|
| \`calculator\` | Safe math expression parser. |
| \`datetime\` | Current date, time and timezone. |
| \`web_search\` | On by default. It needs no key. DuckDuckGo runs over HTTP. SearXNG (\`SEARXNG_URL\`) and the Brave API (\`BRAVE_API_KEY\`) run too when you set them. \`WEB_SEARCH_PROVIDER\` picks one API: \`auto\`, \`duckduckgo\`, \`searxng\` or \`brave\`. The server merges the results and removes duplicates. A browser reads Bing and Brave Search when the HTTP engines fail or give few results. An engine with a CAPTCHA is skipped. Options: \`max_results\` (up to 8), \`time_range\`, \`region\`, \`site\`, \`safe_search\`. It keeps results for 10 minutes. |
| \`deep_research\` | On by default. Use it for complex questions. It makes 2 to 4 searches. It reads the top pages (setting: 1 to 8, default 6). It ranks the passages with embeddings or BM25. It returns the best passages with numbered sources. It stops after 60 seconds. |
| \`fetch_url\` | Reads one http or https page as markdown. A browser draws pages that need JavaScript. The browser checks every request with the same guard. Blocks loopback, private, link-local and metadata addresses, also after redirects (max 3). Blocks file:// and chrome:// too. 10 s, 2 MB, about 12000 characters. |
| \`search_documents\` | Searches the knowledge base. Needs an embedding model. |
| \`memory_save\`, \`memory_search\` | Long-term fact store. |
| \`run_code\` | Python or JavaScript in Docker with no network. Off by default. Needs Docker. |

The request log records tool names, never tool content.

## MCP servers (more tools for the agent)

An MCP server gives the agent extra tools. This server works as an MCP client, like Claude Desktop.

- Open the MCP page in the dashboard. Add a server from the list, or click "Import JSON".
- The file is \`DATA_DIR/mcp.json\`. It uses the same \`mcpServers\` shape as Claude Desktop. Paste your Claude Desktop block as it is.
- A stdio server has \`command\`, \`args\`, \`env\` and an optional \`cwd\`. An http server has \`url\` and \`headers\`.
- Extra keys: \`enabled\`, \`disabledTools\` (names of tools that are off) and \`timeoutS\` (1 to 600, default 30).
- The server connects to each enabled MCP server at start and after each change. It tries again with a delay when a connection fails.
- Each tool is named \`mcp__<server>__<tool>\`. Characters other than letters, digits, "_" and "-" become "_". The name has 64 characters at most.
- MCP tools run only when the request names them: \`"agent": {"tools": ["mcp__time__get_current_time"]}\`. A request with no \`tools\` field never starts one.
- MCP tools never run on \`/api\` or \`/v1\`. Only \`/agent/*\` uses them.
- Each call has a time limit (30 s by default). Text output is cut at 20000 characters. Images are dropped and a short note takes their place.
- Web text and MCP output can carry hidden instructions. After an MCP tool runs, the server turns memory saving off for that request.
- The request log has tool names, never arguments or results.

Admin endpoints (same auth as other \`/admin\` routes):

- \`GET ${base}/admin/mcp\` returns the config and the preset list. Values of env and headers that look like secrets show as \`********\`.
- \`PUT ${base}/admin/mcp\` saves \`{"mcpServers": {...}}\`. A masked value keeps the stored secret.
- \`POST ${base}/admin/mcp/import\` takes \`{"json": "<text>"}\`. A server with the same name is replaced.
- \`POST ${base}/admin/mcp/<name>/restart\` restarts one server.
- \`GET ${base}/admin/mcp/status\` returns the state, the tools, the last error and the stderr tail of each server.
- Changes start programs on this PC. Without an API key, only this PC can change the config.

Windows notes:

- \`npx\` and \`uvx\` work as they are. The server starts them in a way that finds \`npx.cmd\`.
- A path with spaces, for example \`D:\\Projects\\My Files\`, stays one argument.
- When a server stops, the server ends its whole process tree. No node or python process stays behind.
- Install Node.js for \`npx\` servers. Install uv for \`uvx\` servers.

Free servers without an API key:

| Name | Command |
|---|---|
| filesystem | \`npx -y @modelcontextprotocol/server-filesystem <folder>\` |
| fetch | \`uvx mcp-server-fetch\` |
| time | \`uvx mcp-server-time\` |
| sequential-thinking | \`npx -y @modelcontextprotocol/server-sequential-thinking\` |
| memory | \`npx -y @modelcontextprotocol/server-memory\` |

## Knowledge base and memory

Admin endpoints (same auth): \`GET ${base}/admin/knowledge\`, \`POST /admin/knowledge\` (\`{"name":"docs"}\`), \`POST /admin/knowledge/<name>/documents?filename=a.pdf\` (body = file bytes, \`Content-Type: application/octet-stream\`, max 20 MB; .txt .md .pdf .docx .html .json .csv and code files), \`POST /admin/knowledge/search\` (\`{"query":"...","collections":["docs"]}\`).
The server keeps the original file. \`GET /admin/knowledge/<name>/docs/<docId>/file\` downloads it (PDFs open inline). Deleting a document or collection deletes its files.
Embeddings come from an Ollama embedding model (Harness tab). If none is set, the server selects an installed one. They run on the CPU with \`keep_alive\` 30m, so the chat model keeps the GPU. Turbo is not used for embeddings.
After you change the embedding model, call \`POST /admin/knowledge/reindex-all\`. Progress: \`GET /admin/knowledge/jobs\`. One document: \`POST /admin/knowledge/<name>/docs/<docId>/reindex\`.
Chat uploads: \`POST ${base}/agent/sessions/<id>/files?filename=a.pdf\` (raw body, max 20 MB) saves the file in the collection \`chat-uploads\` and returns \`{docId, name, chars, chunks, preview, embedded}\`.
Auto knowledge: send \`"agent": {"autoKnowledge": true}\` to an agent endpoint. The server searches the files of the session, then the chosen collections, and puts the passages in the latest user turn. The model cites them as [1]. \`/agent/api/chat\` sends a line \`{"event":"sources","sources":[{"n":1,"collection":"...","docId":"...","name":"a.pdf","chunk":3,"score":0.71}]}\`. \`/agent/v1/chat/completions\` sends the header \`x-sources\` only. Tools can be off.
Memory: \`GET ${base}/admin/memory\`, \`PUT /admin/memory/instructions\`, \`POST /admin/memory/items\`.

## Usage statistics and models folder

Admin endpoints (same auth). The server stores numbers only, never prompts. Files: \`DATA_DIR/usage/<day>.json\`. \`USAGE_KEEP_DAYS\` (default 365) sets how long they stay.

- \`GET ${base}/admin/usage?from=2026-12-01&to=2026-12-31&groupBy=day|model|device|endpoint\` returns rows and totals (tokens, requests, speed, busiest model). Cache hits count as requests but add no tokens.
- \`GET ${base}/admin/usage/models-disk\` lists each installed model with its size and last use. \`GET /admin/usage/devices\` and \`PUT /admin/usage/devices/<ip>\` (\`{"name":"Phone"}\`) name a device by its IP.
- \`GET ${base}/admin/models-dir\` shows the models folder: \`path\`, \`exists\`, \`freeBytes\`, \`usedBytes\` and \`inSync\` (every installed model has a manifest in the folder). Run \`setup-models-folder.bat\` once to keep models in \`<project>/models\`. The folder can be large (5 to 20 GB per Q4 model).

## Sessions and context (server side history)

Send \`session_id\` to an agent endpoint. The server keeps the full history, so you send only the new \`user\` message.

- \`POST ${base}/agent/sessions\` creates a session (\`model\`, \`title\`, \`system\`, \`instructions\`, \`options\`). \`GET\` lists, \`GET /agent/sessions/<id>\` reads, \`DELETE /agent/sessions/<id>\` deletes. Chats from the Chat page are sessions too.
- \`GET ${base}/agent/sessions/<id>/context\` shows token use, the summary and the compaction count. \`POST /agent/sessions/<id>/compact\` compacts now.
- The prompt budget is \`num_ctx\` minus the reserved output (\`num_predict\`, or 1024). When the prompt passes \`compactAtPercent\` (75%), the oldest turns become a "Summary so far" block, down to about 40%. The last \`keepRecentTurns\` (6) messages stay word for word. The full history stays in the session.
- The prompt order is fixed: system prompt, instructions, memories, summary, messages. This keeps the Ollama prompt cache valid.
- The summary is markdown with the headings Facts, Decisions, Open tasks, Names and Preferences. If the summarizer model fails or drops names and numbers, the server adds the key lines of the turns back. Use a stronger summarizer model (Harness tab) for better summaries.
- Old tool results become \`[tool result elided: N chars]\`. The newest 2 stay in full.

\`\`\`bash
curl ${base}/agent/api/chat${key} -d '{"model":"qwen3:4b","session_id":"<ID>","options":{"num_predict":128},"agent":{"tools":["calculator"]},"messages":[{"role":"user","content":"What is 12*7?"}]}'
\`\`\`

## Projects (a role for chats)

A project gives chats a role. The role is a system prompt, for example "Doctor" or "English teacher". Projects work on the agent endpoints only. \`/api\` and \`/v1\` never use them.

- \`GET ${base}/agent/projects\` lists projects. \`POST /agent/projects\` creates one. \`GET\`, \`PUT\` and \`DELETE /agent/projects/<id>\` read, change and delete one.
- A project has \`name\`, \`icon\`, \`description\`, \`systemPrompt\` (max 20000 characters), \`model\`, \`think\`, \`options\` (\`temperature\`, \`num_ctx\`) and \`memoryScope\` (\`global\`, \`project\` or \`off\`). Only \`name\` is required.
- \`GET /agent/project-templates\` returns starter roles: Doctor, Teacher, Code reviewer, Translator, Writing coach and Interviewer. They are plain data. Copy one into a new project and edit it.
- Create a session in a project: \`POST /agent/sessions\` with \`"project_id": "<id>"\`. If you send no \`model\`, the session takes the project model.
- Send \`"project_id"\` to \`/agent/api/chat\` or \`/agent/v1/chat/completions\` to use the project without a session. For a session, the project of the session is used. A different \`project_id\` gives a 400 error.
- The project role becomes the system prompt. A system text that you set on the session wins over it. A system message in a stateless request wins too. The prompt order stays fixed: role, instructions, memories, summary, messages.
- Your request options win over the project options. The project options win over the model preset. The project \`think\` applies only when the model can think and you send no \`think\`.
- Project files: \`POST /agent/projects/<id>/files?filename=a.pdf\` (raw body, max 20 MB). The first file creates the knowledge collection \`project-<id>\`. With \`autoKnowledge\` on, the search includes that collection.
- Memory scope: with \`project\`, the chat sees only memories saved in this project. With \`global\`, the chat sees all memories. With \`off\`, the chat uses no memory and saves none. A memory saved in a project chat carries the project id.
- Move a chat: \`PUT /agent/sessions/<id>/project\` with \`{"project_id":"<id>"}\`. Send \`null\` to take the chat out. List the chats of a project: \`GET /agent/projects/<id>/chats\` or \`GET /agent/sessions?project_id=<id>\`.
- Delete a project that has chats: add \`?chats=move\` to keep the chats, or \`?chats=delete\` to delete them. Without the choice, the server answers 409 and deletes nothing. The knowledge collection of the project stays.

\`\`\`bash
curl ${base}/agent/api/chat${key} -d '{"model":"qwen3:4b","project_id":"<PROJECT_ID>","messages":[{"role":"user","content":"I have a mild headache since morning."}]}'
\`\`\`

## Saved prompts and shared chats

The Chat page has a prompt library and share links. These routes need the API key, except the public share route.

- \`GET ${base}/admin/prompts\` lists saved prompts. \`POST /admin/prompts\` adds one. \`PUT\` and \`DELETE /admin/prompts/<id>\` change and delete one.
- A prompt has \`name\`, \`command\` (for example \`/summarize\`), \`text\` (max 20000 characters) and \`tags\`. The command must be unique. \`/compact\` is reserved.
- The text can hold \`{{selection}}\` and \`{{input}}\`. In the chat, \`{{selection}}\` becomes the text that the user selected. The cursor goes to \`{{input}}\`.
- The prompts are in \`DATA_DIR/prompts.json\`. The backup group \`settings\` includes this file.
- \`POST ${base}/admin/shares\` with \`{"chatId":"<id>"}\` makes a read-only snapshot link. The answer has the \`id\`. The link is \`${base}/s/<id>\`.
- The id has 128 random bits. The snapshot holds the message text only. It has no system prompt, images or tool results. Later changes of the chat do not change it.
- \`GET ${base}/public/shares/<id>\` needs no API key. It returns that one snapshot. Anyone with the link can read it.
- \`GET ${base}/admin/shares\` lists the links. \`DELETE /admin/shares/<id>\` revokes a link. The link stops working at once.
`;
}

export function buildGuide(data: GuideData): string {
  const [primary = '<SERVER_IP>', ...others] = data.addresses;
  const base = `http://${primary}:${data.port}`;
  const nativeBase = `${base}/api`;
  const model = pickDefaultModel(data.models);
  const otherLines =
    others.length > 0 ? `\nThe same server also answers on: ${others.map((ip) => `\`http://${ip}:${data.port}\``).join(', ')}.` : '';

  return [
    '# LocalMind integration guide',
    '',
    'This document tells an AI or a developer how to use this server. It has no other source. Read all of it.',
    '',
    '## Quick checklist for an AI agent',
    '',
    quickChecklist(base, nativeBase, data.authEnabled, model),
    '',
    '## What this server is',
    '',
    `This is an Ollama gateway. It runs on a Windows gaming PC in a local network (LAN)${data.ollamaVersion ? ` with Ollama ${data.ollamaVersion}` : ' (Ollama is not reachable at this moment)'}. It passes your requests to Ollama, which runs the language models on the PC GPU. It adds per-model defaults, an optional API key and a request log.`,
    '',
    'It is NOT on the internet. Only devices in the same LAN can reach it. Do not try to reach it from outside the LAN.',
    '',
    '## Base URLs',
    '',
    `- Native Ollama API: \`${nativeBase}\``,
    `- OpenAI compatible API: \`${base}/v1\``,
    `- This guide: \`${base}/guide.md\`${otherLines}`,
    '',
    '## Authentication',
    '',
    authSection(data.authEnabled),
    '',
    '## Installed models',
    '',
    modelsSection(data.models, data.presets, data.authEnabled),
    '',
    `Use the exact name in the first column as the \`model\` value. Live list: \`GET ${nativeBase}/tags\`.`,
    '',
    '## Hardware limits',
    '',
    HARDWARE_SECTION,
    '',
    '## Performance on this PC',
    '',
    PERFORMANCE_SECTION,
    '',
    '## Turbo backend (llama.cpp)',
    '',
    TURBO_SECTION,
    '',
    '## Voice (offline speech)',
    '',
    VOICE_SECTION,
    '',
    '## Per-model defaults (presets)',
    '',
    PRESET_RULES,
    '',
    harnessSections(base, data.authEnabled).trim(),
    '',
    '## Endpoints',
    '',
    endpointsSection(base, model),
    '',
    '## Options',
    '',
    'Put sampling options inside the `options` object of a native request. `keep_alive`, `format`, `think`, `images` and `tools` are top level fields (or inside a message for `images`).',
    '',
    OPTIONS_TABLE,
    '',
    '## Client setup',
    '',
    clientSetup(base, model, data.authEnabled),
    '',
    '## Errors and fixes',
    '',
    ERRORS_SECTION,
    '',
    '## Connection troubleshooting',
    '',
    CONNECTION_SECTION,
    '',
  ].join('\n');
}

function contextLengthOf(show: Record<string, unknown> | null): number | null {
  const info = show?.model_info;
  if (!isPlainObject(info)) return null;
  for (const [key, value] of Object.entries(info)) {
    if (key.endsWith('.context_length') && typeof value === 'number') return value;
  }
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

async function describeModel(ollamaUrl: string, entry: unknown): Promise<GuideModel | null> {
  if (!isPlainObject(entry) || typeof entry.name !== 'string') return null;
  const details = isPlainObject(entry.details) ? entry.details : {};
  const show = await ollamaPost(ollamaUrl, '/api/show', { model: entry.name });
  return {
    name: entry.name,
    sizeBytes: typeof entry.size === 'number' ? entry.size : null,
    parameterSize: asText(details.parameter_size),
    quantization: asText(details.quantization_level),
    contextLength: contextLengthOf(show),
    thinking: Array.isArray(show?.capabilities) ? show.capabilities.includes('thinking') : null,
  };
}

export async function gatherGuideData(deps: {
  ollamaUrl: string;
  port: number;
  authEnabled: boolean;
  presets: PresetMap;
}): Promise<GuideData> {
  const [tags, version] = await Promise.all([
    ollamaGet(deps.ollamaUrl, '/api/tags'),
    ollamaGet(deps.ollamaUrl, '/api/version'),
  ]);
  const entries = Array.isArray(tags?.models) ? (tags.models as unknown[]) : [];
  const described = await Promise.all(entries.map((entry) => describeModel(deps.ollamaUrl, entry)));
  return {
    addresses: lanAddresses(),
    port: deps.port,
    authEnabled: deps.authEnabled,
    ollamaVersion: asText(version?.version),
    models: described.filter((model): model is GuideModel => model !== null),
    presets: deps.presets,
  };
}
