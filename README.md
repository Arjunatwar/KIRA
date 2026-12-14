# KIRA — Local-First AI Desktop Companion

**KIRA** is a Windows AI desktop companion built with an Electron / Tauri desktop shell, a Three.js interactive 3D companion renderer, hybrid **Gemini Live** (24 kHz real-time voice) + **local llama.cpp (`Qwen 3.5 4B`)**, **Faster-Whisper / Piper / Kokoro** offline speech, **SmolVLM-500M** private local vision, and native Windows desktop control.

---

## Core Capabilities

- **Hybrid & Offline Voice Pipeline**:
  - Low-latency **Gemini Live** 24 kHz streaming audio playback when online, paired with local **Faster-Whisper** STT (`speech_worker.py`) + **Piper** / **Kokoro** offline TTS fallback.
  - Real-time audio-driven lip-sync (`BroadcastChannel` + WebAudio frequency analyser) and restrained conversational gestures.
  - Automatic voice state recovery across multi-turn sessions.
- **Local-First Vision & Private Camera Presence**:
  - **SmolVLM-500M** runs locally via `llama-server` (`4096` context) for private desktop UI inspection and uncertain-aware camera object understanding.
  - Consent-based local face detection & recognition (`YuNet` + `SFace` ONNX in `face_worker.py`) with context-aware facial expressions and virtual/Phone-Link camera guards.
- **Reliable Windows Desktop Control & Local Runtime**:
  - Installed app lookup & launching across Start Apps aliases (`VS Code`, `Spotify`, `WhatsApp`, `VLC`, `Settings`, `Terminal`, etc.), Start Menu/Desktop `.lnk` shortcuts, App Paths registry, `PATH`, and live process/window verification (`myraa-desktop.exe`, `myraa-screen.exe`).
  - Deterministic arithmetic & exact `BigInt` factorial evaluation across local, hybrid, and Gemini Live modes.
  - **Self-Forging Skills Engine**: Gemini-backed local skill generation with static safety checks, sandboxed execution environment, SHA-256 tamper protection, and one-click version rollback.
- **Least-Privilege OAuth Connectors**:
  - PKCE OAuth setup for Google (Gmail & YouTube scoped permissions) and Spotify Web API without storing plaintext passwords or raw user-pasted tokens.
- **3D Rendering Optimization**:
  - Shared procedural gradients, texture/AO caching, hidden/modal tick throttling, hardware performance profiles (`Auto`, `Low`, `Balanced`, `High`), and full WebGL resource disposal.

---

## Repository Structure

```text
├── dist/                          # Built frontend assets + bundled Express/WebSocket server (server.cjs)
├── electron/
│   ├── main.cjs                   # Electron main process (window, tray, wake listener, IPC)
│   ├── companion.cjs              # Floating desktop companion window manager
│   ├── preload.cjs / win32.cjs    # Secure IPC bridge & Windows helpers
│   ├── performance-profile*.cjs   # Hardware-aware FPS/DPR render profiles + tests
│   └── offline/
│       ├── speech_worker.py       # Faster-Whisper STT + Piper/Kokoro TTS worker
│       ├── face_worker.py         # Local YuNet + SFace face detection/recognition
│       └── requirements.txt       # Python speech dependencies
├── src-tauri/                     # Rust/Tauri desktop shell wrapper
├── skills/                        # Built-in capability docs (e.g. obscura stealth browser)
├── build/                         # App icons
├── package.json
└── TESTING.md
```

> **Note on excluded heavy weights & runtime binaries**: Multi-gigabyte local model weights (`Qwen3.5-4B-Q3_K_S.gguf`, `SmolVLM-500M`, Faster-Whisper, Piper/Kokoro ONNX), CUDA DLLs, Python site-packages, `node_modules/`, and personal runtime data (`%APPDATA%\MYRAA`) are excluded via `.gitignore`.

---

## Local Setup & Running

### 1. Prerequisites
- **Node.js** 20+ (tested on Node 24)
- **Windows 10/11** (`x64`)
- **Python 3.12+** (optional standalone, if setting up offline speech from scratch)
- **Gemini API key** (configured in KIRA Settings for online Gemini Live & skill forging)

### 2. Install Node & Python Dependencies
```powershell
npm install
pip install -r electron/offline/requirements.txt
```

### 3. Place Local Model Weights (Optional for Offline Mode)
- **Bundled LLM**: Place `Qwen3.5-4B-Q3_K_S.gguf` inside `electron/offline/llm/` (or download directly inside KIRA's **Model Library** UI, which saves models under `%APPDATA%\MYRAA\models\`).
- **Local Vision**: Place `SmolVLM-500M-Instruct-Q8_0.gguf` and `mmproj-SmolVLM-500M-Instruct-Q8_0.gguf` inside `electron/offline/models/vision/`.
- **Speech & Face**: Place `faster-whisper-*`, `piper`, `kokoro`, and `face` ONNX weights inside `electron/offline/models/`.

### 4. Verify & Run Tests
```powershell
npm test
npm run test:performance
```

See [TESTING.md](TESTING.md) for test coverage notes.
