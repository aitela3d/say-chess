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
// The words shown while speaking come from the streaming session. The move is decided by full-context passes over the whole
// phrase. Three things make them work for phrases as short as "e4": hint words (TinyASR's own context biasing), the
// player's previous move played to the model right before the new one, and other readings of the same sound when in doubt.
const RATE = 16000, MAX = RATE * 12, FRAME = 320, LONGEST = 4;  // no move takes more than 4 s to say
const HINTS: Record<string, string> = { en: 'Knight Bishop Rook Queen King Pawn takes Castle kingside queenside', ru: 'Конь Слон Ладья Ферзь Король Пешка бьёт рокировка короткая длинная Лошадь Лошадка Офицер Тура Башня Дама Дамка Королева Солдат' };
let phrase: Float32Array[] = [], len = 0, floor = 0.004, voiced = 0, silent = 0, pending = false, held = false, words = false;
let quiet = 0, paused = 0;  // samples since the model last reported a pause, and pauses reported in a row
let cut: Float32Array = new Float32Array(0);  // the phrase being decided on
let noise = 0;  // how loud the room is next to that phrase, 0 to 1
const kept: Record<string, { pcm: Float32Array; piece: boolean }> = {};  // a move this player has already said, by language
function forget() { held = false; words = false; phrase = []; len = 0; voiced = 0; silent = 0; pending = false; quiet = RATE * 99; paused = 0; }

const zeros = (sec: number) => new Float32Array(Math.round(sec * RATE));
function join(...parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function faster(pcm: Float32Array, k: number) {
  const out = new Float32Array(Math.max(0, Math.floor(pcm.length / k) - 2));
  for (let i = 0; i < out.length; i++) { const t = i * k, q = Math.floor(t); out[i] = pcm[q]! + (pcm[q + 1]! - pcm[q]!) * (t - q); }
  return out;
}

/** The speech in the kept audio at an even volume: silence around it is cut off, pauses inside are made short. */
function speech(): Float32Array {
  const pcm = join(...phrase), n = Math.floor(pcm.length / FRAME), level: number[] = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * FRAME; j < (i + 1) * FRAME; j++) s += pcm[j]! ** 2; level.push(Math.sqrt(s / FRAME)); }
  const sorted = [...level].sort((a, b) => a - b), still = sorted[Math.floor(n * 0.15)] ?? 0, peak = Math.max(...level.slice(-150), 0);
  noise = still / (peak || 1);
  const limit = Math.max(still * 1.5, peak * 0.07), gap = held ? 90 : 25, runs: [number, number][] = [];
  for (let i = n - 1, end = -1, last = 0; i >= -1; i--) {
    if (i >= 0 && level[i]! >= limit) { if (end < 0) { if (runs.length && runs[0]![0] - i > gap) break; end = i; } last = i; }
    else if (end >= 0 && (i < 0 || last - i > 8)) { runs.unshift([last, end]); end = -1; }
  }
  if (!runs.length) return pcm.slice(-RATE * 2);
  const out: Float32Array[] = [];
  runs.forEach(([a, b], i) => {
    const before = i ? 5 : 13, after = i < runs.length - 1 ? 5 : 22;
    out.push(pcm.slice(Math.max(0, a - before) * FRAME, (b + 1 + after) * FRAME));
  });
  const all = join(...out), top = all.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-4), gain = Math.min(20, 0.7 / top);
  return all.map((v) => v * gain);
}

/** One full-context pass; only the words that start after `from` seconds are returned. */
function read(pcm: Float32Array, from = 0): string {
  const l = put(new TextEncoder().encode(lang + '\0')), err = x.tinyasr_alloc(512);
  const f = x.tinyasr_file_new(models, l[0], 4, err, 512);
  free(l); x.tinyasr_dealloc(err, 512);
  if (!f) return '';
  const h = put(new TextEncoder().encode(HINTS[lang] + '\0'));
  x.tinyasr_file_set_context(f, h[0], 0, 0, 2); free(h);
  const found: { text: string; start: number; end: number }[] = [];
  const drain = () => { for (let r; (r = x.tinyasr_file_next(f));) found.push(...JSON.parse(str(r))); };
  const p = x.tinyasr_alloc(pcm.length * 4);
  new Float32Array(mem.buffer, p, pcm.length).set(pcm);
  x.tinyasr_file_push(f, p, pcm.length); x.tinyasr_dealloc(p, pcm.length * 4);
  drain(); x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f);
  return found.filter((w) => (w.start + w.end) / 2 > from).map((w) => w.text).join(' ');
}
const plain = () => read(join(zeros(1), cut, zeros(1)));
/** The same phrase three times in a row: the model often misses "e4" when it is said once, and hears it the third time. */
const thrice = () => read(join(zeros(0.3), cut, cut, cut, zeros(0.3)), 0.3 + 2 * cut.length / RATE);
const quick = () => read(join(zeros(0.3), faster(cut, 1.13), zeros(0.3)));
function afterKept(): string {
  const k = kept[lang]!.pcm;
  return read(join(zeros(0.3), k, cut, zeros(0.3)), 0.25 + k.length / RATE);
}

/** Keeps the phrase and says whether the speaker has just finished ('maybe': only a clear move should be taken now). `eou`: the model has noticed a pause and how sure it is that this is the end. */
function ended(pcm: Float32Array, eou: number | undefined): 'maybe' | 'yes' | null {
  let sum = 0;
  for (const v of pcm) sum += v * v;
  const rms = Math.sqrt(sum / pcm.length), loud = rms > Math.max(0.006, floor * 3);
  floor = loud ? floor * 1.002 : floor * 0.95 + rms * 0.05;
  phrase.push(pcm); len += pcm.length; quiet += pcm.length;
  while (len > MAX && phrase.length > 1) len -= phrase.shift()!.length;
  if (loud) { voiced += pcm.length; silent = 0; if (voiced > RATE * 0.12) pending = true; } else silent += pcm.length;
  if (!pending && silent > RATE * 0.4) voiced = 0;
  // the model hears the pause 0.24 s into it, even in a noisy room; when it is not sure, it reports again at 0.48 s
  if (eou !== undefined) {
    paused = quiet < RATE * 0.3 ? paused + 1 : 1; quiet = 0;
    if (eou > 0.5 || paused > 1) { pending = false; return 'yes'; }
    return 'maybe';
  }
  // very short words can slip past it: then silence decides
  if (pending && silent >= RATE * 0.6 && quiet > RATE) { pending = false; return 'yes'; }
  return null;
}
/** Gives the streaming session more sound; returns what has changed. */
function push(pcm: Float32Array) {
  const p = x.tinyasr_alloc(pcm.length * 4);
  new Float32Array(mem.buffer, p, pcm.length).set(pcm);
  const events = JSON.parse(str(x.tinyasr_session_push(session, p, pcm.length)));
  x.tinyasr_dealloc(p, pcm.length * 4);
  return events;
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
      // what came in after the last pause may already be the next phrase
      const tail = session && quiet > 0 && quiet < RATE * 90 && lang === m.lang ? join(...phrase).slice(-Math.min(quiet, RATE)) : null;
      close(); forget(); lang = m.lang; open();
      if (tail) for (let i = 0; i < tail.length; i += 640) { push(tail.slice(i, i + 640)); ended(tail.slice(i, i + 640), undefined); }
    } else if (m.type === 'audio' && session) {
      const pcm: Float32Array = m.pcm, events = push(pcm);
      words ||= events.some((e: { type: string; words?: unknown[]; open?: unknown[]; tail?: unknown[] }) => e.words?.length || e.open?.length || e.tail?.length);
      post({ type: 'events', id: m.id, events });
      const eou = events.filter((e: { type: string }) => e.type === 'eou').pop() as { p: number } | undefined;
      const end = ended(pcm, eou?.p);
      if (end) {
        const t = performance.now(); cut = speech();
        const text = kept[lang] ? afterKept() : plain();
        post({ type: 'phrase', id: m.id, readings: [text], more: true, early: end === 'maybe', ms: performance.now() - t, audio: cut.length / RATE, noise });
        if (text || words) held = true; else if (end === 'yes') forget();
      }
    } else if (m.type === 'more') {
      const t = performance.now(), short = cut.length < RATE * LONGEST, readings = [...(short ? [thrice()] : []), ...(kept[lang] || !short ? [plain()] : []), quick()];
      post({ type: 'phrase', id: m.id, readings, more: false, ms: performance.now() - t, audio: cut.length / RATE, noise });
    } else if (m.type === 'other') {
      // the same sound, listened to in the other language
      const t = performance.now(), own = lang;
      lang = m.lang;
      const readings = cut.length < RATE * LONGEST ? [plain(), thrice(), quick()] : [];
      lang = own;
      post({ type: 'phrase', id: m.id, readings, more: false, other: true, ms: performance.now() - t, audio: cut.length / RATE, noise });
    } else if (m.type === 'keep') {
      const sec = cut.length / RATE, old = kept[m.lang];
      if (sec > 0.5 && sec < 3 && (m.piece || !old?.piece)) kept[m.lang] = { pcm: cut, piece: m.piece };
    } else if (m.type === 'stop') {
      close(); forget();
    }
  } catch (e) { post({ type: 'error', text: String((e as Error)?.message ?? e) }); }
};

export {};
