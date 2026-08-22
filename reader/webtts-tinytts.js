/*!
 * WebTTS Reader — TinyTTS 1.6M engine (6.4 MB @44.1 kHz, single MALE voice)
 *
 *   <script src="webtts-tinytts.js"
 *     data-model-url=""            URL of tinytts.onnx             (default: ./tinytts.onnx)
 *     data-cmu-url=""              URL of cmudict.json             (default: ./cmudict.json)
 *     data-g2p-url=""              URL of g2p_model.json           (default: ./g2p_model.json)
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
    modelUrl: ds.modelUrl || "./tinytts.onnx",
    cmuUrl: ds.cmuUrl || "./cmudict.json",
    g2pUrl: ds.g2pUrl || "./g2p_model.json",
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
  var ort = null, session = null, CMU = {}, g2p = null;
  var ctx = null, sources = [], nextTime = 0, stopFlag = false;

  var SAMPLE_RATE = 44100;
  var LANG_ID = 2, TONE_OFFSET = 7;
  var SYMBOLS = ["_","\"","(",")","*","/",":","AA","E","EE","En","N","OO","Q","V","[","\\","]","^","a","a:","aa","ae","ah","ai","an","ang","ao","aw","ay","b","by","c","ch","d","dh","dy","e","e:","eh","ei","en","eng","er","ey","f","g","gy","h","hh","hy","i","i0","i:","ia","ian","iang","iao","ie","ih","in","ing","iong","ir","iu","iy","j","jh","k","ky","l","m","my","n","ng","ny","o","o:","ong","ou","ow","oy","p","py","q","r","ry","s","sh","t","th","ts","ty","u","u:","ua","uai","uan","uang","uh","ui","un","uo","uw","v","van","ve","vn","w","x","y","z","zh","zy","~","\u00e6","\u00e7","\u00f0","\u00f8","\u014b","\u0153","\u0250","\u0251","\u0252","\u0254","\u0255","\u0259","\u025b","\u025c","\u0261","\u0263","\u0265","\u0266","\u026a","\u026b","\u026c","\u026d","\u026f","\u0272","\u0275","\u0278","\u0279","\u027e","\u0281","\u0283","\u028a","\u028c","\u028e","\u028f","\u0291","\u0292","\u029d","\u02b2","\u02c8","\u02cc","\u02d0","\u0303","\u0329","\u03b2","\u03b8","\u1100","\u1101","\u1102","\u1103","\u1104","\u1105","\u1106","\u1107","\u1108","\u1109","\u110a","\u110b","\u110c","\u110d","\u110e","\u110f","\u1110","\u1111","\u1112","\u1161","\u1162","\u1163","\u1164","\u1165","\u1166","\u1167","\u1168","\u1169","\u116a","\u116b","\u116c","\u116d","\u116e","\u116f","\u1170","\u1171","\u1172","\u1173","\u1174","\u1175","\u11a8","\u11ab","\u11ae","\u11af","\u11b7","\u11b8","\u11bc","\u3138","!","?","\u2026",",",".","'","-","\u00bf","\u00a1","SP","UNK"];
  var SYM = {};
  for (var si = 0; si < SYMBOLS.length; si++) SYM[SYMBOLS[si]] = si;

  // ---------- UI ----------
  var BTN_COLOR = "#2e7d32";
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
    } catch (e) {}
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

  // ---------- neural G2P (port of g2p_en.G2p.predict) ----------
  function b64ToF32(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  }
  function initG2p(raw) {
    var m = { rows: {} };
    var names = ["enc_emb", "enc_w_ih", "enc_w_hh", "enc_b_ih", "enc_b_hh", "dec_emb", "dec_w_ih", "dec_w_hh", "dec_b_ih", "dec_b_hh", "fc_w", "fc_b"];
    for (var name of names) {
      var spec = raw[name];
      var flat = b64ToF32(spec.data);
      if (spec.shape.length === 2) {
        var rows = [];
        for (var r = 0; r < spec.shape[0]; r++) rows.push(flat.subarray(r * spec.shape[1], (r + 1) * spec.shape[1]));
        m[name] = rows;
        m[name + "_shape"] = spec.shape;
      } else {
        m[name] = flat;
      }
    }
    m.g2idx = {};
    for (var i = 0; i < raw.graphemes.length; i++) m.g2idx[raw.graphemes[i]] = i;
    m.idx2p = {};
    for (var j = 0; j < raw.phonemes.length; j++) m.idx2p[j] = raw.phonemes[j];
    return m;
  }
  function gruCell(x, h, w_ih, w_hh, b_ih, b_hh, hiddenDim) {
    var dim3 = hiddenDim * 3, dim2 = hiddenDim * 2;
    var rzn_ih = new Float32Array(dim3), rzn_hh = new Float32Array(dim3);
    for (var i = 0; i < dim3; i++) {
      var sum = b_ih[i], row = w_ih[i];
      for (var j = 0; j < x.length; j++) sum += x[j] * row[j];
      rzn_ih[i] = sum;
    }
    for (var i2 = 0; i2 < dim3; i2++) {
      var sum2 = b_hh[i2], row2 = w_hh[i2];
      for (var j2 = 0; j2 < h.length; j2++) sum2 += h[j2] * row2[j2];
      rzn_hh[i2] = sum2;
    }
    var r = new Float32Array(hiddenDim), z = new Float32Array(hiddenDim), newH = new Float32Array(hiddenDim);
    for (var k = 0; k < hiddenDim; k++) {
      var gate = 1 / (1 + Math.exp(-(rzn_ih[k] + rzn_hh[k])));
      r[k] = gate;
      z[k] = 1 / (1 + Math.exp(-(rzn_ih[hiddenDim + k] + rzn_hh[hiddenDim + k])));
    }
    for (var k2 = 0; k2 < hiddenDim; k2++) {
      var nn = Math.tanh(rzn_ih[dim2 + k2] + r[k2] * rzn_hh[dim2 + k2]);
      newH[k2] = (1 - z[k2]) * nn + z[k2] * h[k2];
    }
    return newH;
  }
  function predict(word) {
    if (!g2p) return null;
    var hiddenDim = g2p.enc_w_hh_shape[1];
    var chars = word.split("").concat(["</s>"]);
    var h = new Float32Array(hiddenDim);
    for (var t = 0; t < chars.length; t++) {
      var idx = g2p.g2idx[chars[t]] !== undefined ? g2p.g2idx[chars[t]] : g2p.g2idx["<unk>"];
      h = gruCell(g2p.enc_emb[idx], h, g2p.enc_w_ih, g2p.enc_w_hh, g2p.enc_b_ih, g2p.enc_b_hh, hiddenDim);
    }
    var dec = g2p.dec_emb[2];
    var preds = [];
    for (var step = 0; step < 20; step++) {
      h = gruCell(dec, h, g2p.dec_w_ih, g2p.dec_w_hh, g2p.dec_b_ih, g2p.dec_b_hh, hiddenDim);
      var maxVal = -Infinity, maxIdx = 0;
      for (var jj = 0; jj < g2p.fc_w.length; jj++) {
        var logit = g2p.fc_b[jj], row = g2p.fc_w[jj];
        for (var kk = 0; kk < hiddenDim; kk++) logit += h[kk] * row[kk];
        if (logit > maxVal) { maxVal = logit; maxIdx = jj; }
      }
      if (maxIdx === 3) break;
      preds.push(g2p.idx2p[maxIdx] || "<unk>");
      dec = g2p.dec_emb[maxIdx];
    }
    return preds;
  }

  // ---------- number normalization ----------
  var NUM_ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  var NUM_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  function intToWords(n) {
    if (!isFinite(n)) return "";
    n = Math.floor(n);
    if (n < 0) return "minus " + intToWords(-n);
    if (n < 20) return NUM_ONES[n];
    if (n < 100) return NUM_TENS[Math.floor(n / 10)] + (n % 10 ? " " + NUM_ONES[n % 10] : "");
    if (n < 1000) return NUM_ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " and " + intToWords(n % 100) : "");
    var units = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
    for (var u of units) {
      if (n >= u[0]) return intToWords(Math.floor(n / u[0])) + " " + u[1] + (n % u[0] ? " " + intToWords(n % u[0]) : "");
    }
    return String(n);
  }
  function numberWords(str) {
    var s = str.replace(/,/g, "");
    if (s.indexOf(".") > -1) {
      var parts = s.split(".");
      var ip = parseInt(parts[0], 10);
      var head = isNaN(ip) ? "" : intToWords(ip);
      var frac = parts[1].split("").map(function (d) { return NUM_ONES[+d]; }).join(" ");
      return head + (head ? " " : "") + "point " + frac;
    }
    var n = parseInt(s, 10);
    return isNaN(n) ? str : intToWords(n);
  }
  function expandNumbers(text) {
    text = text.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1");
    return text.replace(/\d[\d,]*(?:\.\d+)?/g, numberWords);
  }

  // ---------- text -> phoneme ids ----------
  function parsePhone(phn) {
    var m = phn.match(/(\d)$/);
    if (m) return [phn.slice(0, -1).toLowerCase(), parseInt(m[1]) + 1];
    return [phn.toLowerCase(), 0];
  }
  function mapPhoneme(ph) {
    var rep = { "\uff1a": ",", "\uff1b": ",", "\uff0c": ",", "\u3002": ".", "\uff01": "!", "\uff1f": "?", "\n": ".", "\u00b7": ",", "\u3001": ",", "...": "\u2026", v: "V" };
    if (rep[ph] !== undefined) return rep[ph];
    if (SYM[ph] !== undefined) return ph;
    return "UNK";
  }
  function graphemeToPhoneme(text) {
    text = expandNumbers(text.toLowerCase().trim());
    var words = text.split(/\s+/).filter(function (w) { return w.length > 0; });
    var phones = [], tones = [];
    for (var word of words) {
      var lead = word.match(/^[^a-z0-9]*/)[0] || "";
      var trail = word.match(/[^a-z0-9']*$/)[0] || "";
      var core = word.slice(lead.length, word.length - trail.length);
      for (var ch of lead) { phones.push(mapPhoneme(ch)); tones.push(0); }
      if (core.length) {
        var resolved = false;
        if (core.indexOf("'") >= 0) {
          var parts = core.split("'"), pp = [], pt = [], allFound = true;
          for (var pi = 0; pi < parts.length; pi++) {
            var part = parts[pi];
            if (pi > 0) { pp.push("'"); pt.push(0); }
            if (!part.length) continue;
            var up = part.toUpperCase();
            if (CMU[up]) {
              for (var phn of CMU[up]) {
                var pr = parsePhone(phn);
                pp.push(pr[0]); pt.push(pr[1]);
              }
            } else {
              var preds = predict(part);
              if (preds && preds.length) {
                for (var q of preds) { var qr = parsePhone(q); pp.push(qr[0]); pt.push(qr[1]); }
              } else { allFound = false; break; }
            }
          }
          if (allFound && pp.length) {
            for (var x of pp) phones.push(mapPhoneme(x));
            for (var y of pt) tones.push(y);
            resolved = true;
          }
        }
        if (!resolved) {
          var upper = core.toUpperCase();
          if (CMU[upper]) {
            for (var cph of CMU[upper]) {
              var cr = parsePhone(cph);
              phones.push(mapPhoneme(cr[0])); tones.push(cr[1]);
            }
            resolved = true;
          }
        }
        if (!resolved) {
          var np = predict(core);
          if (np && np.length) {
            for (var nq of np) { var nr = parsePhone(nq); phones.push(mapPhoneme(nr[0])); tones.push(nr[1]); }
          } else {
            for (var cc of core) { if (cc !== "'") { phones.push(cc.toLowerCase()); tones.push(0); } }
          }
        }
      }
      for (var tc of trail) { phones.push(mapPhoneme(tc)); tones.push(0); }
    }
    phones.unshift("_"); phones.push("_");
    tones.unshift(0); tones.push(0);
    return { phones: phones, tones: tones };
  }
  function textToFeeds(ortLib, text) {
    var gp = graphemeToPhoneme(text);
    var phoneIds = gp.phones.map(function (p) { return SYM[p] !== undefined ? SYM[p] : SYM.UNK; });
    var toneIds = gp.tones.map(function (t) { return t + TONE_OFFSET; });
    var langIds = phoneIds.map(function () { return LANG_ID; });
    var n = phoneIds.length;
    var pb = new Array(n * 2 + 1).fill(0), tb = new Array(n * 2 + 1).fill(0), lb = new Array(n * 2 + 1).fill(0);
    for (var i = 0; i < n; i++) { pb[1 + i * 2] = phoneIds[i]; tb[1 + i * 2] = toneIds[i]; lb[1 + i * 2] = langIds[i]; }
    return {
      x: new ortLib.Tensor("int64", BigInt64Array.from(pb.map(BigInt)), [1, pb.length]),
      x_lengths: new ortLib.Tensor("int64", BigInt64Array.from([BigInt(pb.length)]), [1]),
      sid: new ortLib.Tensor("int64", [BigInt(0)], [1]),
      tone: new ortLib.Tensor("int64", BigInt64Array.from(tb.map(BigInt)), [1, tb.length]),
      language: new ortLib.Tensor("int64", BigInt64Array.from(lb.map(BigInt)), [1, lb.length]),
      bert: new ortLib.Tensor("float32", new Float32Array(pb.length * 1024), [1, 1024, pb.length]),
      ja_bert: new ortLib.Tensor("float32", new Float32Array(pb.length * 768), [1, 768, pb.length]),
      noise_scale: new ortLib.Tensor("float32", [0.667], [1]),
      noise_scale_w: new ortLib.Tensor("float32", [0.8], [1]),
      length_scale: new ortLib.Tensor("float32", [1.0 / CFG.speed], [1]),
    };
  }

  // ---------- engine ----------
  window.__webtts = { phones: function (t) { return graphemeToPhoneme(t); }, cfg: CFG };
  async function loadOrt() {
    if (ort) return ort;
    ort = await import(CFG.ortUrl);
    try { ort.env.wasm.wasmPaths = CFG.ortUrl.slice(0, CFG.ortUrl.lastIndexOf("/") + 1); } catch (e) {}
    if (!self.crossOriginIsolated) console.warn("[WebTTS] page not cross-origin isolated -> single-threaded WASM (slower). Serve with COOP/COEP headers for full speed.");
    return ort;
  }
  async function ensureLoaded(onStatus) {
    if (session) return;
    onStatus("loading runtime\u2026");
    ort = await loadOrt();
    onStatus("fetching dictionary\u2026");
    var cmuResp = await fetch(CFG.cmuUrl);
    if (!cmuResp.ok) throw new Error("WebTTS: cannot fetch " + CFG.cmuUrl);
    CMU = await cmuResp.json();
    onStatus("fetching g2p weights\u2026");
    var g2pRaw = await (await fetch(CFG.g2pUrl)).json();
    g2p = initG2p(g2pRaw);
    onStatus("fetching model\u2026");
    var buf = await (await fetch(CFG.modelUrl)).arrayBuffer();
    onStatus("creating session\u2026");
    session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
  }
  async function synthesize(text) {
    var feeds = textToFeeds(ort, text);
    var out = await session.run(feeds);
    return [new Float32Array(out.audio.data)];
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
        for (var c of chunks) playChunk(c, SAMPLE_RATE);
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
