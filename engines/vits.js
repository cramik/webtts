import * as ort from "onnxruntime-web";
import { phonemize } from "phonemizer";

export const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";

export class VitsEngine {
  constructor(opts = {}) {
    this.device = opts.device || "wasm";
    this.dir = opts.dir;
    this.modelFile = opts.modelFile || "model.onnx";
    this.mode = opts.mode || "piper";
    this.sampleRate = opts.sampleRate || 22050;
    this.session = null;
    this.idMap = null;
    this.scales = opts.scales || null;
    this.numThreads = opts.numThreads ?? null;
  }

  async load(onProgress = () => {}) {
    ort.env.wasm.wasmPaths = ORT_BASE;
    if (this.numThreads != null) {
      ort.env.wasm.numThreads = this.numThreads;
      onProgress(`numThreads=${this.numThreads}`);
    }
    const url = `${this.dir}/${this.modelFile}`;
    onProgress(`fetching ${this.modelFile}`);
    const buf = await (await fetch(url)).arrayBuffer();
    onProgress("creating session");
    this.session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
    if (this.mode === "piper") {
      const cfgUrl = `${this.dir}/${this.modelFile}.json`;
      onProgress("fetching config");
      const cfg = await (await fetch(cfgUrl)).json();
      this.idMap = cfg.phoneme_id_map;
      this.espeakVoice = cfg.espeak?.voice || "en-us";
      this.sampleRate = cfg.audio?.sample_rate || this.sampleRate;
      this.numSpeakers = cfg.num_speakers || 1;
      this.scales = this.scales || cfg.inference || { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 };
    } else {
      onProgress("fetching tokens");
      const txt = await (await fetch(`${this.dir}/tokens.txt`)).text();
      this.idMap = {};
      for (const line of txt.split("\n")) {
        const m = line.match(/^(.*) (\d+)$/);
        if (m && !(m[1] in this.idMap)) this.idMap[m[1]] = [Number(m[2])];
      }
      this.espeakVoice = "en-us";
      this.numSpeakers = 1;
      this.scales = this.scales || { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 };
    }
    return { ep: "wasm", modelBytes: buf.byteLength, sampleRate: this.sampleRate };
  }

  availableVoices() {
    return this.numSpeakers > 1 ? Array.from({ length: this.numSpeakers }, (_, i) => String(i)) : ["default"];
  }

  idsFor(char) {
    return this.idMap[char];
  }

  sentenceToIds(sentence) {
    const ids = [];
    const pushTok = (ch) => {
      const v = this.idsFor(ch);
      if (v) ids.push(...v);
    };
    pushTok("^");
    pushTok("_");
    for (const ch of sentence.trim().normalize("NFD")) {
      if (ch === " ") {
        ids.push(...(this.idsFor(" ") ?? []));
        continue;
      }
      pushTok(ch);
      pushTok("_");
    }
    pushTok("$");
    return ids;
  }

  async synthesize(text, { speed = 1, onProgress = () => {} } = {}) {
    const sentences = await phonemize(text, this.espeakVoice);
    onProgress("phonemized");
    const chunks = [];
    let nanCount = 0;
    let firstFired = false;
    for (const sentence of sentences) {
      if (!sentence.trim()) continue;
      let inputs;
      if (this.mode === "icefall") {
        const ids = this.sentenceToIds(sentence);
        if (!ids.length) continue;
        inputs = {
          tokens: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
          tokens_lens: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
          noise_scale: new ort.Tensor("float32", new Float32Array([this.scales.noise_scale]), [1]),
          alpha: new ort.Tensor("float32", new Float32Array([speed === 0 ? 1 : 1 / speed]), [1]),
          noise_scale_dur: new ort.Tensor("float32", new Float32Array([this.scales.noise_w]), [1]),
        };
      } else {
        const ids = this.sentenceToIds(sentence);
        if (!ids.length) continue;
        inputs = {
          input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
          input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
          scales: new ort.Tensor("float32", new Float32Array([this.scales.noise_scale, this.scales.length_scale / speed, this.scales.noise_w]), [3]),
        };
        if (this.numSpeakers > 1) inputs.sid = new ort.Tensor("int64", BigInt64Array.from([BigInt(0)]), [1]);
      }
      const out = await this.session.run(inputs);
      const key = out.audio ? "audio" : out.output ? "output" : Object.keys(out)[0];
      const audio = out[key].data;
      for (let i = 0; i < audio.length; i++) if (Number.isNaN(audio[i])) nanCount++;
      chunks.push(new Float32Array(audio));
      if (!firstFired) {
        firstFired = true;
        onProgress("first_audio");
      }
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const merged = new Float32Array(total);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.length;
    }
    return { audio: merged, sampleRate: this.sampleRate, sentences: sentences.filter((s) => s.trim()).length, nanCount };
  }
}
