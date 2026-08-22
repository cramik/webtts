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
| `tools/` | Python scripts to fetch model weights and drive the headless benchmark harness — see `tools/README.md`. |

## Quick start (local dev)

Everything is static files plus a couple of Python helper scripts — no
build step, no npm.

```sh
# 1. clone, then fetch the piper voice models used by testing/index.html
python tools/get_piper_voices.py

# 2. serve the repo with the COOP/COEP headers WASM threading needs
python tools/bench/serve.py

# 3. open the comparison + builder page
#    http://127.0.0.1:8931/testing/
```

`bench/hf/_tinytts/` and the KittenTTS models under `assets/` are small
enough to ship committed in git, so TinyTTS works immediately even before
step 1. Everything else under `bench/hf/` is gitignored — see
`tools/README.md` for what fetches what.