# WebTTS

A "one `<script>` tag → talking button" text-to-speech widget that runs
**entirely in the browser** — no audio, no page text, nothing ever leaves
the visitor's machine. Pick a model, drop in a script tag, done.

## Why

Every existing "add TTS to my site" option either phones a server (privacy,
cost, reliability) or uses Web Speech API which provides only system voices (in my case either 2012 Windows 8 Microsoft David on my PC or nothing on my phone.) WebTTS is the opposite bet:
pick the smallest model that still sounds acceptable, ship it as one plain
`<script>` file with zero dependencies beyond a CDN-hosted ONNX runtime,
and let the browser do the work.

## Repository layout

| Path | What it is |
|---|---|
| **`reader/`** | **The product.** Three drop-in engine files (`webtts-tinytts.js`, `webtts-icefall.js`, `webtts-piper.js`) — see `reader/README.md` for the full attribute reference. |
| **`testing/`** | The interactive comparison + guided script-tag builder (`testing/index.html`). This is the page GitHub Pages should serve as the live demo. |
- **`serve.py`** — static file server for the whole repo, with the
  `Cross-Origin-Opener-Policy`/`Cross-Origin-Embedder-Policy` headers ONNX
  Runtime Web needs for multithreaded WASM. Use this instead of a plain
  `python -m http.server` for *any* local testing of `reader/`, `testing/`,
  `bench/`, or `demo/` — without COOP/COEP you'll get single-threaded (slow)
  WASM and some fixtures will silently underperform.