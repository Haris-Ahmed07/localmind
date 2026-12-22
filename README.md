<div align="center">

<img src="docs/logo.svg" alt="LocalMind logo" width="88" height="88" />

# LocalMind

**Your own private AI server. Run open models on your PC and use them from every device on your network.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/node-%3E%3D20.12-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Ollama](https://img.shields.io/badge/powered%20by-Ollama-000000)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey)

[Why](#why-localmind) · [Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [API](#use-the-api) · [FAQ](#faq) · [Guide](docs/GUIDE.md)

</div>

---

LocalMind sits in front of [Ollama](https://ollama.com) and turns one PC into an AI server for your home or office network. You get a clean chat app, tools to test and tune models, and an OpenAI-compatible API. Phones, laptops and other apps on the same network can all use it. Your prompts and files never leave your machine.

![LocalMind chat](docs/screenshots/chat.png)

## Why LocalMind?

Ollama runs models well, but it only gives you an API. LocalMind adds everything around it.

- **One server for the whole house or office.** Every device uses the same models, with no setup on each one.
- **Private by default.** No cloud, no account and no telemetry. Chats and files stay on your PC.
- **Made for real hardware.** Presets, an auto-tuner and a request queue keep a small GPU, or even a CPU, usable.
- **Works with your tools.** The OpenAI-compatible API means most apps and SDKs connect with one URL change.

## Features

**Chat**
- Streaming chat with Markdown, code highlighting and visible thinking
- Projects with their own role and instructions
- File and image attachments, with automatic knowledge search
- Compare two models side by side on the same prompt
- Saved prompts, slash commands, export and share links
- Offline voice: speech to text (whisper.cpp) and text to speech (Piper)

**Models**
- Install models from Ollama or Hugging Face
- Per-model presets and a global default preset
- Auto-tuner that finds the fastest settings for your hardware
- Optional Turbo backend (llama.cpp) for large MoE models

**Lab**
- Playground with exact options and the raw request
- Tester that scores models on speed, reasoning and coding in a sandbox

**Tools and knowledge**
- Agent tools for local models, plus any [MCP](https://modelcontextprotocol.io) server
- Knowledge collections with embedding search
- Memory that keeps facts between chats

**Server**
- Proxy for the Ollama API (`/api`) and the OpenAI API (`/v1`)
- A guide at `/guide.md` that other AI clients read to set themselves up
- Optional API key, LAN-only firewall rule and local HTTPS
- Live monitor, usage dashboard, request queue and backups

## Screenshots

| Home | Models |
| --- | --- |
| ![Home](docs/screenshots/home.png) | ![Models](docs/screenshots/models.png) |
| **Playground** | **Tester** |
| ![Playground](docs/screenshots/playground.png) | ![Tester](docs/screenshots/tester.png) |
| **Monitor** | **Usage** |
| ![Monitor](docs/screenshots/monitor.png) | ![Usage](docs/screenshots/usage.png) |

### On your phone

<p align="center">
  <img src="docs/screenshots/phone-home.png" width="230" alt="Chat on a phone">
  <img src="docs/screenshots/phone-models.png" width="230" alt="Models on a phone">
  <img src="docs/screenshots/phone-usage.png" width="230" alt="Usage on a phone">
</p>

## Quick start

### Requirements

- [Ollama](https://ollama.com/download)
- [Node.js](https://nodejs.org) 20.12 or newer
- Windows 10/11, Linux or macOS

### Install and run

1. Pull a model.

   ```bash
   ollama pull qwen3:4b
   ```

2. Get the code.

   ```bash
   git clone https://github.com/Haris-Ahmed07/localmind.git
   cd localmind
   ```

3. Create your settings file.

   ```bash
   cp .env.example .env
   ```

4. Start LocalMind.
   - **Windows:** double-click `start.bat`. The first start installs the packages and builds the app, which takes a few minutes.
   - **Linux or macOS:**

     ```bash
     npm install
     npm run build
     npm start
     ```

5. Open http://localhost:3000.

To use LocalMind from your phone or another PC, open the firewall once with `setup-firewall.bat`. Then visit `http://<your-pc-ip>:3000`. The [guide](docs/GUIDE.md#open-the-firewall-once) has the details.

## Use the API

LocalMind speaks both the Ollama and the OpenAI API. Any OpenAI client works when you change the base URL.

```bash
curl http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model": "qwen3:4b", "messages": [{"role": "user", "content": "Hello!"}]}'
```

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:3000/v1", api_key="your-api-key")
reply = client.chat.completions.create(
    model="qwen3:4b",
    messages=[{"role": "user", "content": "Hello!"}],
)
print(reply.choices[0].message.content)
```

| Endpoint | Purpose |
| --- | --- |
| `/api/*` | Native Ollama API |
| `/v1/*` | OpenAI-compatible API |
| `/guide.md` | Setup guide for AI clients: models, endpoints and sample code |

## Configuration

All settings live in `.env`. The defaults work for most setups.

| Name | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Server port |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Where Ollama runs |
| `API_KEY` | empty | When set, clients must send this key |
| `DATA_DIR` | `./data` | Chats, presets and knowledge |
| `LLAMACPP_SERVER_PATH` | empty | Path to `llama-server`. Turns on Turbo |

See the [full settings list](docs/GUIDE.md#settings-env) in the guide.

## Security

LocalMind is made for a trusted local network.

- Keep Ollama on `127.0.0.1`, so all traffic goes through LocalMind.
- Set `API_KEY` when other people share your network.
- Do not port-forward LocalMind to the internet.

## Documentation

The [guide](docs/GUIDE.md) covers everything else: network setup, performance tuning, Turbo, voice, phone setup, MCP servers, the agent and context harness, backups and troubleshooting.

## Development

```bash
npm install
npm run dev        # server on :3000, web app on :5173
npm run typecheck
npm run lint
npm test
npm run build
```

```text
server/   Node.js + TypeScript API server and Ollama proxy
web/      React + Vite + Tailwind dashboard
scripts/  start, build and packaging helpers
docs/     guide, logo and screenshots
```

## FAQ

**Do I need a GPU?**
No. LocalMind runs on CPU too, just slower. Small models such as `qwen3:4b` work well on most laptops.

**Can I use it from my phone?**
Yes. Open `http://<your-pc-ip>:3000` on any phone on the same Wi-Fi. The layout adapts to small screens. For the live mic, trust the local certificate once. The [phone setup](docs/GUIDE.md#live-voice-on-a-phone) explains how.

**Does it send anything to the internet?**
No. Only features you choose go online: model downloads, the web search tool and any MCP server you add.

**Can other apps use my models?**
Yes. Point any OpenAI client at `http://<your-pc-ip>:3000/v1`. Set `API_KEY` to control who can connect.

## Contributing

Issues and pull requests are welcome. Please run the type check, lint and tests before you open a pull request.

## License

[MIT](LICENSE) © Haris Ahmed
