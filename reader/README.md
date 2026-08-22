# WebTTS reader

The product. Three self-contained, drop-in `<script>` files — one per model
family — that add a "read this page aloud" button to any page. No build
step, no framework, no server component beyond hosting static files.

Each file is independent: pick the one matching the engine you want and
delete the rest.

| File | Engine | Voice(s) | Notes |
|---|---|---|---|
| `webtts-tinytts.js` | TinyTTS 1.6M | 1 (male) | smallest & fastest, ships in this repo |
| `webtts-icefall.js` | icefall VITS ljspeech-low | 1 | |
| `webtts-piper.js` | Piper VITS (any voice) | 1 per model dir | shared by every piper voice — pick voice via `data-model-url` |

`phonemizer.esm.js` is a shared dependency of `webtts-icefall.js` and
`webtts-piper.js` (VITS-family engines need grapheme-to-phoneme conversion).
`webtts-tinytts.js` has its own G2P baked in and does not need it.

## Quick start

Serve `reader/` and your chosen model files from the same origin, then drop
one script tag on the page:

```html
<script src="/reader/webtts-piper.js"
  data-model-url="/models/en_US-kristin-medium.onnx"
  data-config-url="/models/en_US-kristin-medium.onnx.json"
></script>
```

That's it — a round button appears (bottom-right by default) and reads the
page's main content aloud on click.

Don't want to hand-write the tag? Open `testing/index.html` locally (or the
hosted demo) and use the guided builder — it asks what to read, where the
button goes, and generates the exact snippet for you.

## Attributes

All three files share the same placement/scope/behavior attributes; only
the model-loading attributes differ per engine.

### Model loading (differs per engine)

**`webtts-piper.js`**
```
data-model-url=""     URL of the .onnx model                (required)
data-config-url=""    URL of the .onnx.json config          (default: <model-url>.json)
data-voice="0"        speaker id, for multi-speaker models
```

**`webtts-icefall.js`**
```
data-model-url=""      URL of model.onnx                     (required)
data-tokens-url=""     URL of tokens.txt                     (default: ./tokens.txt)
data-sample-rate="22050"
```

**`webtts-tinytts.js`**
```
data-model-url="./tinytts.onnx"
data-cmu-url="./cmudict.json"
data-g2p-url="./g2p_model.json"
```

### Shared (all three files)

```
data-phonemizer-url="./phonemizer.esm.js"   espeak-ng ESM bundle (piper/icefall only)
data-speed="1"
data-ort-url="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.all.min.mjs"
data-position="bottom-right"   bottom-right | bottom-left | top-right | top-left
data-x="120" data-y="40"       explicit pixel placement (overrides data-position)
data-anchor="#id"              place the button inside an existing element instead
data-anchor-place="append"     append | prepend | before | after, relative to the anchor
data-style="none"              skip all default styling — style .webtts-btn / .webtts-bubble yourself
data-label="Read page"         hover tooltip text
data-read=""                   all (default) | only | not
data-include-selector=""       with data-read="only": selectors whose text IS read, e.g. "#article, .post"
data-exclude="nav, .ads"       with data-read="not": selectors whose text is NOT read
data-max-chars="20000"         chunk size before splitting into a new sentence group
```

Read-scope summary:

| `data-read` | Behavior |
|---|---|
| *(nothing)* | reads everything in `<main>` / `[role=main]` / `<article>` / `<body>`, whichever is found first |
| `only` | reads only the elements matched by `data-include-selector` |
| `not` | reads everything except the elements matched by `data-exclude` |

Interactive form controls, `<script>`/`<style>`/`<svg>`/`<video>` etc., and
anything marked `[data-webtts-skip]` or `[aria-hidden=true]` are always
skipped regardless of scope.

## How it works

1. On click, the button walks the DOM (respecting the read-scope attributes
   above), extracts leaf-level text blocks, and splits them into
   speech-sized sentence chunks.
2. `onnxruntime-web` (loaded from the CDN URL in `data-ort-url`, or your own
   mirror) runs the model with the WASM execution provider.
3. Piper/icefall first phonemize each sentence via `phonemizer.esm.js`
   (espeak-ng rules compiled to WASM); TinyTTS uses its own bundled G2P.
4. Audio chunks are scheduled back-to-back on a single `AudioContext` as
   they finish synthesizing, so playback starts before the whole page has
   been read.

Nothing is sent to a server — synthesis is 100% client-side. For full WASM
thread performance the page should be served with `Cross-Origin-Opener-Policy:
same-origin` and `Cross-Origin-Embedder-Policy: require-corp`); without them, ONNX Runtime
Web falls back to a single thread and is noticeably slower.

## Minified builds

`npm run build` (needs `npm install` once) runs each file through terser and
writes `webtts-*.min.js` next to the source, keeping the usage docblock
intact. The `.min.js` files are what the `testing/index.html` builder
generates script tags for by default — re-run `npm run build` after editing
any `webtts-*.js` source so the committed `.min.js` stays in sync.

## Fixtures

`reader/fixtures/*.html` are minimal working pages for each engine — open
one directly (via a local server, not `file://`, so `fetch()` works) to
sanity-check a reader file in isolation without the full testing/builder UI.
