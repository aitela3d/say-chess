// The microphone and the speech model. Audio goes from the microphone to a worker on this device and nowhere else.
const REV = '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';
const MODEL = {
  url: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${REV}/models/en-ru-uk.tzf.gz`,
  size: 33_400_935,
  sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
};
const STORE = 'say-chess-model-1';

interface Word { text: string }
export type VoiceState = 'off' | 'loading' | 'ready' | 'listening';
export interface VoiceEvents {
  onState(s: VoiceState): void;
  onProgress(done: number): void;
  /** words of the phrase being spoken; they may still change */
  onText(text: string): void;
  /** the speaker has paused: readings of the phrase and the words shown last. `early`: perhaps not finished, `first`: more() gives more readings, `other`: what other() heard */
  onPhrase(readings: string[], shown: string, stage: 'early' | 'first' | 'all' | 'other'): void;
  onLevel(level: number): void;
  onError(kind: 'mic' | 'load' | 'asr', detail: string): void;
}

const gunzip = async (b: ArrayBuffer) => {
  const h = new Uint8Array(b, 0, 2);
  return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b;
};
const asset = (p: string) => new URL(p, document.baseURI).href;
const bytes = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); };
const store = () => (typeof caches === 'undefined' ? null : caches.open(STORE).catch(() => null));

export async function modelIsHere(): Promise<boolean> {
  return !!(await (await store())?.match(MODEL.url).catch(() => undefined));
}

async function fetchModel(onProgress: (done: number) => void): Promise<ArrayBuffer> {
  const cache = await store();
  const kept = await cache?.match(MODEL.url).catch(() => undefined);
  if (kept) { onProgress(1); return kept.arrayBuffer(); }
  const r = await fetch(MODEL.url);
  if (!r.ok || !r.body) throw new Error(`model: ${r.status}`);
  const buf = new Uint8Array(MODEL.size), reader = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > MODEL.size) throw new Error('model: wrong size');
    buf.set(value, n); n += value.length;
    onProgress(n / MODEL.size);
  }
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sum !== MODEL.sha256) throw new Error('model: checksum mismatch');
  await cache?.put(MODEL.url, new Response(buf)).catch(() => {});
  return buf.buffer;
}

// Resamples the microphone to 16 kHz, 40 ms at a time.
const WORKLET = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;

const QUIET_OFF_MS = 120_000;

export class Voice {
  state: VoiceState = 'off';
  /** the last phrase: seconds of audio, milliseconds to recognise it, and how loud the room is next to the voice (0 to 1) */
  stats = { audio: 0, ms: 0, noise: 0 };
  private worker: Worker | null = null;
  private loading: Promise<void> | null = null;
  private mic: { stream: MediaStream; ctx: AudioContext } | null = null;
  private id = 0;
  private done = '';
  private last = '';
  private readings: string[] = [];
  private heardAt = 0;
  constructor(private ev: VoiceEvents, public lang: 'en' | 'ru') {}

  private set(s: VoiceState) { this.state = s; this.ev.onState(s); }

  load(): Promise<void> {
    return this.loading ??= this.doLoad().catch((e) => {
      this.loading = null; this.worker?.terminate(); this.worker = null; this.set('off');
      this.ev.onError('load', String(e?.message ?? e));
      throw e;
    });
  }

  private async doLoad() {
    this.set('loading');
    const wasm = async () => {
      const fast = await bytes(asset('asr/tinyasr-relaxed.wasm')).catch(() => null);
      return fast && WebAssembly.validate(fast) ? fast : bytes(asset('asr/tinyasr.wasm'));
    };
    const [w, vad, model] = await Promise.all([wasm(), bytes(asset('asr/silero_vad.onnx.gz')).then(gunzip), fetchModel(this.ev.onProgress).then(gunzip)]);
    const worker = this.worker = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' });
    await new Promise<void>((ok, bad) => {
      worker.onerror = (e) => bad(new Error(e.message || 'speech worker failed'));
      worker.onmessage = (e) => (e.data.type === 'ready' ? ok() : bad(new Error(e.data.text)));
      worker.postMessage({ type: 'init', wasm: w, vad, model }, [w, vad, model]);
    });
    worker.onmessage = (e) => this.fromWorker(e.data);
    this.set('ready');
  }

  private fromWorker(m: { type: string; id: number; events: { type: string; words?: Word[]; open?: Word[]; tail?: Word[] }[]; ms: number; audio: number; noise: number; text: string; readings: string[]; more: boolean; early?: boolean; other?: boolean }) {
    if (m.type === 'error') { this.stop(); this.ev.onError('asr', m.text); return; }
    if (m.id !== this.id) return;  // a phrase that has already been played
    if (m.type === 'phrase') {
      this.readings = m.more || m.other ? m.readings : [...this.readings, ...m.readings];
      this.stats = { audio: m.audio, noise: m.noise, ms: m.ms + (m.more ? 0 : this.stats.ms) };
      this.ev.onPhrase(this.readings, this.last, m.other ? 'other' : m.early ? 'early' : m.more ? 'first' : 'all');
      return;
    }
    const join = (w: Word[] = []) => w.map((x) => x.text).join(' ');
    for (const e of m.events) {
      let open = '';
      if (e.type === 'commit') this.done = `${this.done} ${join(e.words)}`.trim();
      else if (e.type === 'replace') this.done = join(e.words);
      else if (e.type === 'partial') open = `${join(e.open)} ${join(e.tail)}`.trim();
      else continue;
      const text = `${this.done} ${open}`.trim();
      if (text && text !== this.last) { this.last = text; this.heardAt = performance.now(); this.ev.onText(text); }
    }
  }

  /** Opens the microphone. Call from a tap: phones ask for permission here. */
  async start() {
    if (this.mic || this.state !== 'ready') return;
    this.set('loading');  // a second tap must not open a second microphone
    const ctx = new AudioContext();
    let stream: MediaStream;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no microphone here');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    } catch (e) { void ctx.close(); this.set('ready'); this.ev.onError('mic', String((e as Error)?.message ?? e)); return; }
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'p');
    // A phone's microphone gives silence at first. "Listening" is shown only when sound really comes in, or the first word would be lost.
    const live = new Promise<void>((ok) => {
      const late = setTimeout(ok, 1500);
      node.port.onmessage = (e) => {
        const pcm: Float32Array = e.data;
        if (this.state === 'listening') this.feed(pcm);
        else if (pcm.some((v) => v !== 0)) { clearTimeout(late); ok(); }
      };
    });
    src.connect(node);
    this.mic = { stream, ctx };
    if (ctx.state === 'suspended') await ctx.resume();
    await live;
    if (this.mic?.ctx === ctx) this.listen();
  }

  /** Starts a fresh phrase: what was said before is forgotten. */
  listen() {
    this.id++; this.done = ''; this.last = ''; this.heardAt = performance.now();
    this.worker?.postMessage({ type: 'start', lang: this.lang });
    if (this.state !== 'listening') this.set('listening');
  }

  /** Asks for more readings of the last phrase: they come as another onPhrase. */
  more() { this.worker?.postMessage({ type: 'more', id: this.id }); }

  /** Listens to the last phrase once more, in the other language. */
  other() { this.worker?.postMessage({ type: 'other', id: this.id, lang: this.lang === 'en' ? 'ru' : 'en' }); }

  /** The last phrase was a clear move: it helps to understand the next one. It stays in memory on this device. */
  keep(piece: boolean, lang: 'en' | 'ru') { this.worker?.postMessage({ type: 'keep', piece, lang }); }

  feed(pcm: Float32Array) {
    if (this.state !== 'listening') return;
    let sum = 0;
    for (const v of pcm) sum += v * v;
    this.ev.onLevel(Math.min(1, Math.sqrt(sum / pcm.length) * 8));
    this.worker?.postMessage({ type: 'audio', id: this.id, pcm }, [pcm.buffer]);
    if (performance.now() - this.heardAt > QUIET_OFF_MS) this.stop();
  }

  stop() {
    const opening = this.mic && this.state === 'loading';
    this.mic?.stream.getTracks().forEach((t) => t.stop());
    void this.mic?.ctx.close();
    this.mic = null;
    if (opening) this.set('ready');
    if (this.state !== 'listening') return;
    this.worker?.postMessage({ type: 'stop' });
    this.set('ready'); this.ev.onLevel(0);
  }
}
