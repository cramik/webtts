/*!
 * WebTTS Reader — Piper engine (shared by all piper voices)
 *
 * Drop-in "read this page aloud" button. Include once:
 *
 *   <script src="webtts-piper.js"
 *     data-model-url=""            URL of the .onnx model          (required)
 *     data-config-url=""           URL of the .onnx.json config    (default: <model>.json)
 *     data-phonemizer-url="./phonemizer.esm.js"  espeak-ng ESM bundle
 *     data-voice="0"               sid for multi-speaker models
 *     data-speed="1"
 *     data-ort-url="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.all.min.mjs"
 *     data-position="bottom-right" bottom-right|bottom-left|top-right|top-left
 *     data-x="120" data-y="40"     explicit pixel placement (overrides position)
 *     data-anchor="#id"            place button inside an existing element instead
 *     data-anchor-place="append"   append|prepend|before|after relative to the anchor
 *     data-style="none"            skip all default styling; style .webtts-btn/.webtts-bubble yourself
 *     data-label="Read page"
 *     data-read=""                 all (default) | only | not
 *     data-include-selector=""     with data-read="only": selectors whose text IS read (e.g. "#article, .post")
 *     data-exclude="nav, .ads"     with data-read="not": selectors whose text is NOT read
 *     data-max-chars="20000"></script>
 *
 * Read scope summary:
 *   (nothing)          -> "Read everything"
 *   data-read="only"   -> "Read only"      the data-include targets
 *   data-read="not"    -> "Read everything but" the data-exclude targets
 */
(function () {
  "use strict";
  var me = document.currentScript || document.querySelectorAll("script[src*=webtts]")[document.querySelectorAll("script[src*=webtts]").length - 1];
  var ds = (me && me.dataset) || {};

  var CFG = {
    ortUrl: ds.ortUrl || "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.all.min.mjs",
    phonemizerUrl: ds.phonemizerUrl || "./phonemizer.esm.js",
    modelUrl: ds.modelUrl || "",
    configUrl: ds.configUrl || (ds.modelUrl ? ds.modelUrl + ".json" : ""),
    voice: ds.voice || "0",
    speed: parseFloat(ds.speed || "1") || 1,
    position: ds.position || "bottom-right",
    label: ds.label || "Read page",
    includeSelector: ds.includeSelector || ds.include || "",
    exclude: ds.exclude || "",
    maxChars: parseInt(ds.maxChars || "20000", 10),
    read: ds.read || "",
    anchor: ds.anchor || "",
    anchorPlace: ds.anchorPlace || "append",
    x: ds.x ? parseFloat(ds.x) : null,
    y: ds.y ? parseFloat(ds.y) : null,
    styleMode: ds.style || "",
  };

  var DEFAULT_SKIP = "script,style,noscript,template,iframe,canvas,svg,audio,video,select,textarea,[data-webtts-skip],[aria-hidden=true]";
  var ort = null, session = null, idMap = null, scales = null, sampleRate = 22050;
  var numSpeakers = 1, sid = 0, espeakVoice = "en-us";
  var ctx = null, sources = [], nextTime = 0, stopFlag = false;

  // ---------- UI ----------
  var BTN_COLOR = "#1a73e8";
  var btn = document.createElement("button");
  btn.textContent = "\u25B6";
  btn.title = CFG.label;
  btn.setAttribute("data-webtts-skip", "");
  btn.className = "webtts-btn";
  var bubble = document.createElement("div");
  bubble.setAttribute("data-webtts-skip", "");
  bubble.className = "webtts-bubble";

  function placeButton() {
    if (CFG.styleMode === "none") {
      // Dev controls all styling via .webtts-btn / .webtts-bubble CSS.
      (document.body || document.documentElement).appendChild(btn);
      (document.body || document.documentElement).appendChild(bubble);
      return;
    }
    var look = "width:52px;height:52px;border-radius:50%;border:none;background:" + BTN_COLOR + ";color:#fff;font-size:22px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.35)";
    if (CFG.anchor && document.querySelector(CFG.anchor)) {
      var host = document.querySelector(CFG.anchor);
      btn.style.cssText = look;
      if (CFG.anchorPlace === "prepend") host.insertBefore(btn, host.firstChild);
      else if (CFG.anchorPlace === "before") host.parentNode.insertBefore(btn, host);
      else if (CFG.anchorPlace === "after") host.parentNode.insertBefore(btn, host.nextSibling);
      else host.appendChild(btn);
      (document.body || document.documentElement).appendChild(bubble);
      styleBubble();
      return;
    }
    var pos;
    if (CFG.x != null || CFG.y != null) {
      pos = "left:" + (CFG.x != null ? CFG.x : 16) + "px;top:" + (CFG.y != null ? CFG.y : 16) + "px;";
    } else {
      pos = { "bottom-right": "right:16px;bottom:16px", "bottom-left": "left:16px;bottom:16px", "top-right": "right:16px;top:16px", "top-left": "left:16px;top:16px" }[CFG.position] || "right:16px;bottom:16px";
    }
    btn.style.cssText = "position:fixed;" + pos + ";" + look;
    (document.body || document.documentElement).appendChild(btn);
    (document.body || document.documentElement).appendChild(bubble);
    styleBubble();
  }
  function styleBubble() {
    if (!bubble.style.cssText) {
      bubble.style.cssText = "position:fixed;z-index:2147483646;background:#111;color:#fff;font:12px/1.4 system-ui,sans-serif;padding:6px 10px;border-radius:8px;opacity:0;pointer-events:none;transition:opacity .2s;max-width:260px";
    }
    bubble.style[CFG.position.indexOf("left") >= 0 ? "left" : "right"] = "78px";
    bubble.style[CFG.position.indexOf("top") === 0 ? "top" : "bottom"] = "24px";
  }
  function say(msg) {
    if (msg) { bubble.textContent = msg; bubble.style.opacity = "1"; } else { bubble.style.opacity = "0"; }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", placeButton);
  else placeButton();

  // ---------- text extraction ----------
  function readMode() {
    return CFG.read || (CFG.includeSelector ? "only" : (CFG.exclude ? "not" : "all"));
  }
  function getRoots() {
    var mode = readMode();
    if (mode === "only" && CFG.includeSelector) {
      try {
        var found = Array.from(document.querySelectorAll(CFG.includeSelector));
        if (found.length) return found;
      } catch (e) { /* invalid selector */ }
    }
    var root = document.querySelector("main") || document.querySelector("[role=main]") || document.querySelector("article") || document.body;
    return [root];
  }
  function collectBlocks(root) {
    var skip = DEFAULT_SKIP + (CFG.exclude ? "," + CFG.exclude : "");
    var clone = root.cloneNode(true);
    try {
      clone.querySelectorAll(skip).forEach(function (n) { n.remove(); });
    } catch (e) { /* invalid selector in user exclude */ }
    var blocks = [];
    if (!clone.firstElementChild) {
      var t0 = clone.textContent.trim();
      if (t0) blocks.push(t0);
      return blocks;
    }
    var walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (el) {
        return el.firstElementChild ? NodeFilter.FILTER_SKIP : (el.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP);
      },
    });
    var n;
    while ((n = walker.nextNode())) blocks.push(n.textContent);
    return blocks;
  }
  function extractText() {
    var blocks = [];
    for (var root of getRoots()) {
      if (root) blocks = blocks.concat(collectBlocks(root));
    }
    return finish(blocks);
  }
  function finish(blocks) {
    var out = [], buf = "";
    for (var b of blocks) {
      b = b.replace(/\s+/g, " ").trim();
      if (!b) continue;
      buf += (buf ? " " : "") + b;
      while (buf.length > CFG.maxChars && buf.indexOf(" ", CFG.maxChars) > 0) {
        out.push(buf.slice(0, buf.indexOf(" ", CFG.maxChars)));
        buf = buf.slice(buf.indexOf(" ", CFG.maxChars));
      }
    }
    if (buf) out.push(buf);
    var sents = [];
    for (var chunk of out) {
      var parts = chunk.split(/(?<=[.!?\u2026])\s+(?=["'(\u00c0-\u024fA-Z0-9])/);
      var acc = "";
      for (var p of parts) {
        acc += (acc ? " " : "") + p;
        if (acc.length >= 20) { sents.push(acc); acc = ""; }
      }
      if (acc) sents.push(acc);
    }
    return sents.filter(function (s) { return /[a-zA-Z0-9]/.test(s); });
  }

  // ---------- engine ----------
  async function loadOrt() {
    if (ort) return ort;
    ort = await import(CFG.ortUrl);
    try { ort.env.wasm.wasmPaths = CFG.ortUrl.slice(0, CFG.ortUrl.lastIndexOf("/") + 1); } catch (e) {}
    if (!self.crossOriginIsolated) console.warn("[WebTTS] page not cross-origin isolated -> single-threaded WASM (slower). Serve with COOP/COEP headers for full speed.");
    return ort;
  }

  function sentenceToIds(sentence, map) {
    var ids = [map["^"], map["_"]];
    for (var ch of sentence.trim().normalize("NFD")) {
      var v = map[ch];
      if (v === undefined) continue;
      ids.push(v);
      ids.push(map["_"]);
    }
    ids.push(map["$"]);
    return ids;
  }

  async function ensureLoaded(onStatus) {
    if (session) return;
    onStatus("loading runtime\u2026");
    ort = await loadOrt();
    onStatus("fetching config\u2026");
    if (!CFG.modelUrl) throw new Error("WebTTS: set data-model-url on the script tag");
    var cfgResp = await fetch(CFG.configUrl);
    if (!cfgResp.ok) throw new Error("WebTTS: cannot fetch config " + CFG.configUrl);
    var cfgJson = await cfgResp.json();
    idMap = cfgJson.phoneme_id_map;
    scales = cfgJson.inference || { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 };
    sampleRate = cfgJson.audio && cfgJson.audio.sample_rate || 22050;
    numSpeakers = cfgJson.num_speakers || 1;
    sid = parseInt(CFG.voice, 10) || 0;
    espeakVoice = (cfgJson.espeak && cfgJson.espeak.voice) || "en-us";
    onStatus("fetching phonemizer\u2026");
    var ph = await import(CFG.phonemizerUrl);
    onStatus("fetching model\u2026");
    var buf = await (await fetch(CFG.modelUrl)).arrayBuffer();
    onStatus("creating session\u2026");
    session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
    session._phonemize = ph.phonemize;
  }

  async function synthesize(text) {
    var sentences = await session._phonemize(text, espeakVoice);
    var chunks = [];
    for (var s of sentences) {
      if (stopFlag) break;
      if (!s.trim()) continue;
      var ids = sentenceToIds(s, idMap);
      if (ids.length < 3) continue;
      var feeds = {
        input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor("float32", new Float32Array([scales.noise_scale, scales.length_scale / CFG.speed, scales.noise_w]), [3]),
      };
      if (numSpeakers > 1) feeds.sid = new ort.Tensor("int64", BigInt64Array.from([BigInt(sid)]), [1]);
      var out = await session.run(feeds);
      chunks.push(new Float32Array(out.output.data));
    }
    return chunks;
  }

  // ---------- playback ----------
  function playChunk(f32, sr) {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    var t = Math.max(ctx.currentTime + 0.05, nextTime);
    var buffer = ctx.createBuffer(1, f32.length, sr);
    buffer.copyToChannel(f32, 0);
    var src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(t);
    nextTime = t + buffer.duration + 0.08;
    sources.push(src);
  }
  function stopPlayback() {
    stopFlag = true;
    for (var s of sources) { try { s.stop(); } catch (e) {} }
    sources = [];
    nextTime = 0;
  }

  var running = false;
  btn.addEventListener("click", async function () {
    if (running) { stopPlayback(); return; }
    running = true;
    stopFlag = false;
    btn.textContent = "\u23F9";
    try {
      var sents = extractText();
      if (!sents.length) throw new Error("nothing readable found");
      await ensureLoaded(function (m) { say(m); });
      var done = 0;
      for (var sent of sents) {
        if (stopFlag) break;
        say((done + 1) + "/" + sents.length + ": " + (sent.length > 60 ? sent.slice(0, 57) + "\u2026" : sent));
        var chunks = await synthesize(sent);
        if (stopFlag) break;
        for (var c of chunks) playChunk(c, sampleRate);
        done++;
      }
      say(done && !stopFlag ? "\u2713 read " + done + " sentences" : "");
    } catch (e) {
      console.error(e);
      say("\u26A0 " + e.message);
    } finally {
      setTimeout(function () { if (!running) say(""); }, 2500);
      running = false;
      btn.textContent = "\u25B6";
    }
  });
})();
