import * as ort from "onnxruntime-web";
import { initG2p, predict } from "./vendor/tinytts-g2p.js";
import SYMBOLS from "./vendor/tinytts-symbols.json" with { type: "json" };

const SYM = {};
for (let i = 0; i < SYMBOLS.length; i++) SYM[SYMBOLS[i]] = i;
const LANG_ID = 2;
const TONE_OFFSET = 7;

function parsePhone(phn) {
  const m = phn.match(/(\d)$/);
  if (m) return [phn.slice(0, -1).toLowerCase(), parseInt(m[1]) + 1];
  return [phn.toLowerCase(), 0];
}

function parseSyllables(syllables) {
  const phones = [], tones = [];
  for (const syl of syllables) {
    for (const phn of syl) {
      const [ph, tone] = parsePhone(phn);
      phones.push(ph); tones.push(tone);
    }
  }
  return [phones, tones];
}

function mapPhoneme(ph) {
  const rep = { "：": ",", "；": ",", "，": ",", "。": ".", "！": "!", "？": "?", "\n": ".", "·": ",", "、": ",", "...": "…", v: "V" };
  if (rep[ph] !== undefined) return rep[ph];
  if (SYM[ph] !== undefined) return ph;
  return "UNK";
}

const NUM_ONES = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const NUM_TENS = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
function intToWords(n) {
  if (!isFinite(n)) return "";
  n = Math.floor(n);
  if (n < 0) return "minus " + intToWords(-n);
  if (n < 20) return NUM_ONES[n];
  if (n < 100) return NUM_TENS[Math.floor(n / 10)] + (n % 10 ? " " + NUM_ONES[n % 10] : "");
  if (n < 1000) return NUM_ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " and " + intToWords(n % 100) : "");
  const units = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
  for (const u of units) {
    if (n >= u[0]) return intToWords(Math.floor(n / u[0])) + " " + u[1] + (n % u[0] ? " " + intToWords(n % u[0]) : "");
  }
  return String(n);
}
function numberWords(str) {
  const s = str.replace(/,/g, "");
  if (s.includes(".")) {
    const parts = s.split(".");
    const ip = parseInt(parts[0], 10);
    const head = isNaN(ip) ? "" : intToWords(ip);
    const frac = parts[1].split("").map((d) => NUM_ONES[+d]).join(" ");
    return head + (head ? " " : "") + "point " + frac;
  }
  const n = parseInt(s, 10);
  return isNaN(n) ? str : intToWords(n);
}
export function expandNumbers(text) {
  text = text.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1");
  return text.replace(/\d[\d,]*(?:\.\d+)?/g, numberWords);
}

export class TinyTtsEngine {
  constructor(opts = {}) {
    this.dir = opts.dir || `${location.origin}/models/tinytts`;
    this.modelFile = opts.modelFile || "tinytts.onnx";
    this.sampleRate = 44100;
    this.session = null;
    this.cmu = null;
    this.g2pReady = false;
  }

  async load(onProgress = () => {}) {
    ort.env.wasm.wasmPaths = ort.env.wasm.wasmPaths || undefined;
    const url = `${this.dir}/${this.modelFile}`;
    onProgress("fetching tinytts.onnx");
    const buf = await (await fetch(url)).arrayBuffer();
    onProgress("creating session");
    this.session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
    onProgress("fetching cmudict + g2p weights");
    const [cmuRes, g2pRes] = await Promise.all([fetch(`${this.dir}/cmudict.json`), fetch(`${this.dir}/g2p_model.json`)]);
    this.cmu = await cmuRes.json();
    const g2pRaw = await g2pRes.json();
    initG2p(g2pRaw);
    this.g2pReady = true;
    onProgress("ready");
    return { ep: "wasm", modelBytes: buf.byteLength, sampleRate: this.sampleRate };
  }

  availableVoices() {
    return ["MALE"];
  }

  graphemeToPhoneme(text) {
    text = expandNumbers(text.toLowerCase().trim());
    const words = text.split(/\s+/).filter((w) => w.length > 0);
    const allPhones = [], allTones = [], word2ph = [];
    for (const word of words) {
      const lead = word.match(/^[^a-z0-9]*/)[0] || "";
      const trail = word.match(/[^a-z0-9']*$/)[0] || "";
      const core = word.slice(lead.length, word.length - trail.length);
      for (const ch of lead) {
        allPhones.push(mapPhoneme(ch)); allTones.push(0); word2ph.push(1);
      }
      if (core.length > 0) {
        let resolved = false;
        if (core.includes("'")) {
          const parts = core.split("'");
          const partPhones = [], partTones = [];
          let allFound = true;
          for (let pi = 0; pi < parts.length; pi++) {
            const part = parts[pi];
            if (pi > 0) { partPhones.push("'"); partTones.push(0); }
            if (!part.length) continue;
            const upper = part.toUpperCase();
            if (this.cmu[upper]) {
              const [ph, tn] = parseSyllables([this.cmu[upper]]);
              partPhones.push(...ph); partTones.push(...tn);
            } else {
              const preds = predict(part);
              if (preds && preds.length) {
                for (const phn of preds) {
                  const [p2, t2] = parsePhone(phn);
                  partPhones.push(p2); partTones.push(t2);
                }
              } else { allFound = false; break; }
            }
          }
          if (allFound && partPhones.length) {
            for (const p of partPhones) allPhones.push(mapPhoneme(p));
            allTones.push(...partTones);
            word2ph.push(partPhones.length);
            resolved = true;
          }
        }
        if (!resolved) {
          const upper = core.toUpperCase();
          if (this.cmu[upper]) {
            const [phones, tones] = parseSyllables([this.cmu[upper]]);
            for (const p of phones) allPhones.push(mapPhoneme(p));
            allTones.push(...tones);
            word2ph.push(phones.length);
            resolved = true;
          }
        }
        if (!resolved) {
          const neuralPreds = predict(core);
          if (neuralPreds && neuralPreds.length) {
            const [ph, tn] = parseSyllables([neuralPreds]);
            for (const p of ph) allPhones.push(mapPhoneme(p));
            allTones.push(...tn);
            word2ph.push(ph.length);
          } else {
            for (const ch of core) {
              if (ch === "'") continue;
              allPhones.push(ch.toLowerCase()); allTones.push(0);
            }
            word2ph.push(core.replace(/'/g, "").length);
          }
        }
      }
      for (const ch of trail) {
        allPhones.push(mapPhoneme(ch)); allTones.push(0); word2ph.push(1);
      }
    }
    allPhones.unshift("_"); allPhones.push("_");
    allTones.unshift(0); allTones.push(0);
    word2ph.unshift(1); word2ph.push(1);
    return { phones: allPhones, tones: allTones, word2ph };
  }

  textToPhonemeIds(text) {
    const { phones, tones } = this.graphemeToPhoneme(text);
    const phoneIds = phones.map((p) => (SYM[p] !== undefined ? SYM[p] : SYM.UNK));
    const toneIds = tones.map((t) => t + TONE_OFFSET);
    const langIds = new Array(phoneIds.length).fill(LANG_ID);
    const n = phoneIds.length;
    const pb = new Array(n * 2 + 1).fill(0);
    const tb = new Array(n * 2 + 1).fill(0);
    const lb = new Array(n * 2 + 1).fill(0);
    for (let i = 0; i < n; i++) {
      pb[1 + i * 2] = phoneIds[i];
      tb[1 + i * 2] = toneIds[i];
      lb[1 + i * 2] = langIds[i];
    }
    return { phoneIds: pb, toneIds: tb, langIds: lb };
  }

  splitSentences(text) {
    return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  }

  async synthesize(text, { speed = 1, onProgress = () => {} } = {}) {
    const sentences = this.splitSentences(text);
    const chunks = [];
    let nanCount = 0;
    let firstFired = false;
    for (const sentence of sentences) {
      const { phoneIds, toneIds, langIds } = this.textToPhonemeIds(sentence);
      const seqLen = phoneIds.length;
      if (!seqLen) continue;
      const inputs = {
        x: new ort.Tensor("int64", BigInt64Array.from(phoneIds.map(BigInt)), [1, seqLen]),
        x_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(seqLen)]), [1]),
        sid: new ort.Tensor("int64", BigInt64Array.from([BigInt(0)]), [1]),
        tone: new ort.Tensor("int64", BigInt64Array.from(toneIds.map(BigInt)), [1, seqLen]),
        language: new ort.Tensor("int64", BigInt64Array.from(langIds.map(BigInt)), [1, seqLen]),
        bert: new ort.Tensor("float32", new Float32Array(seqLen * 1024), [1, 1024, seqLen]),
        ja_bert: new ort.Tensor("float32", new Float32Array(seqLen * 768), [1, 768, seqLen]),
        noise_scale: new ort.Tensor("float32", [0.667], [1]),
        noise_scale_w: new ort.Tensor("float32", [0.8], [1]),
        length_scale: new ort.Tensor("float32", [1.0 / speed], [1]),
      };
      const out = await this.session.run(inputs);
      const audio = out.audio.data;
      for (let i = 0; i < audio.length; i++) if (Number.isNaN(audio[i])) nanCount++;
      chunks.push(new Float32Array(audio));
      if (!firstFired) { firstFired = true; onProgress("first_audio"); }
      onProgress(`sentence ${chunks.length}/${sentences.length}`);
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const merged = new Float32Array(total);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.length; }
    return { audio: merged, sampleRate: this.sampleRate, sentences: chunks.length, nanCount };
  }
}
