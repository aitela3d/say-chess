// Runs TinyASR (WebAssembly) off the main thread. The calls follow web/index.html of github.com/dkaraush/tinyasr (Apache-2.0).
/* eslint-disable */
const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);

let x: any = null, mem: WebAssembly.Memory, models = 0, session = 0, lang = 'en';
const bytes = () => new Uint8Array(mem.buffer);
const str = (p: number) => { const m = bytes(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = (b: Uint8Array): [number, number] => { const p = x.tinyasr_alloc(b.length); bytes().set(b, p); return [p, b.length]; };
const free = ([p, n]: [number, number]) => x.tinyasr_dealloc(p, n);

function open() {
  const l = put(new TextEncoder().encode(lang + '\0')), err = x.tinyasr_alloc(512);
  bytes()[err] = 0;
  session = x.tinyasr_session_new(models, l[0], x.tinyasr_clock(), 0, 0, err, 512);
  const e = str(err);
  free(l); x.tinyasr_dealloc(err, 512);
  if (!session) throw new Error(e || 'could not start recognition');
}
// The words shown while speaking come from the streaming session. The move is decided by a second, full-context pass over
// the whole phrase, which is more accurate on phrases this short.
const RATE = 16000, PAD = RATE * 0.3, KEEP = RATE * 0.5, MAX = RATE * 12;
let phrase: Float32Array[] = [], len = 0, floor = 0.004, voiced = 0, silent = 0, pending = false, held = false, words = false;
function forget() { held = false; words = false; phrase = []; len = 0; voiced = 0; silent = 0; pending = false; }

function whole(): string {
  const pcm = new Float32Array(PAD + len + PAD);
  let at = PAD;
  for (const c of phrase) { pcm.set(c, at); at += c.length; }
  const l = put(new TextEncoder().encode(lang + '\0')), err = x.tinyasr_alloc(512);
  const f = x.tinyasr_file_new(models, l[0], 4, err, 512);
  free(l); x.tinyasr_dealloc(err, 512);
  if (!f) return '';
  const found: string[] = [];
  const drain = () => { for (let r; (r = x.tinyasr_file_next(f));) found.push(...JSON.parse(str(r)).map((w: { text: string }) => w.text)); };
  const p = x.tinyasr_alloc(pcm.length * 4);
  new Float32Array(mem.buffer, p, pcm.length).set(pcm);
  x.tinyasr_file_push(f, p, pcm.length); x.tinyasr_dealloc(p, pcm.length * 4);
  drain(); x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f);
  return found.join(' ');
}

/** Keeps the phrase and says whether the speaker has just gone quiet. */
function ended(pcm: Float32Array): boolean {
  let sum = 0;
  for (const v of pcm) sum += v * v;
  const rms = Math.sqrt(sum / pcm.length), loud = rms > Math.max(0.006, floor * 3);
  floor = loud ? floor * 1.002 : floor * 0.95 + rms * 0.05;
  phrase.push(pcm); len += pcm.length;
  if (loud) { voiced += pcm.length; silent = 0; if (voiced > RATE * 0.12) pending = true; } else silent += pcm.length;
  const limit = pending || voiced || held ? MAX : KEEP;  // held: "knight…" was said, the square is still to come
  while (len > limit && phrase.length > 1) len -= phrase.shift()!.length;
  if (!pending && silent > RATE * 0.4) voiced = 0;
  if (pending && silent >= RATE * 0.48) { pending = false; return true; }
  return false;
}
function close() { if (session) x.tinyasr_session_free(session); session = 0; }

self.onmessage = async (ev: MessageEvent) => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      const { instance } = await WebAssembly.instantiate(m.wasm, { env: { now: () => performance.now() / 1000 } }) as unknown as WebAssembly.WebAssemblyInstantiatedSource;
      x = instance.exports; mem = x.memory;
      const a = put(new Uint8Array(m.model)), v = put(new Uint8Array(m.vad)), err = x.tinyasr_alloc(256);
      models = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
      free(a); free(v);
      const e = str(err); x.tinyasr_dealloc(err, 256);
      if (!models) throw new Error(e || 'could not load the speech model');
      post({ type: 'ready' });
    } else if (m.type === 'start') {
      close(); forget(); lang = m.lang; open();
    } else if (m.type === 'audio' && session) {
      const pcm: Float32Array = m.pcm, p = x.tinyasr_alloc(pcm.length * 4);
      new Float32Array(mem.buffer, p, pcm.length).set(pcm);
      const events = JSON.parse(str(x.tinyasr_session_push(session, p, pcm.length)));
      x.tinyasr_dealloc(p, pcm.length * 4);
      words ||= events.some((e: { type: string; words?: unknown[]; open?: unknown[]; tail?: unknown[] }) => e.words?.length || e.open?.length || e.tail?.length);
      post({ type: 'events', id: m.id, events });
      if (ended(pcm)) { const audio = len / RATE, t = performance.now(), text = whole(); post({ type: 'phrase', id: m.id, text, ms: performance.now() - t, audio }); if (text || words) held = true; else forget(); }
    } else if (m.type === 'stop') {
      close(); forget();
    }
  } catch (e) { post({ type: 'error', text: String((e as Error)?.message ?? e) }); }
};

export {};
