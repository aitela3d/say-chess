// Knocks of a real wooden board, played a little softer and duller than recorded.
const NAMES = ['move', 'move2', 'capture', 'castle', 'check', 'end'] as const;
export type Sound = (typeof NAMES)[number];

let ctx: AudioContext | undefined, out: AudioNode | undefined;
const ready = new Map<Sound, AudioBuffer>();

/** Browsers allow sound only after a tap or a key press, so this is called from one. */
export function wakeSound() {
  if (ctx) { if (ctx.state !== 'running') void ctx.resume(); return; }
  ctx = new AudioContext({ latencyHint: 'interactive' });
  const soft = ctx.createBiquadFilter(), level = ctx.createGain();
  soft.type = 'lowpass'; soft.frequency.value = 2200; soft.Q.value = 0.5; level.gain.value = 0.75;
  soft.connect(level).connect(ctx.destination); out = soft;
  for (const n of NAMES) void fetch(new URL(`sound/${n}.mp3`, document.baseURI)).then((r) => r.arrayBuffer()).then((b) => ctx!.decodeAudioData(b)).then((b) => ready.set(n, trim(b))).catch(() => { /* the game works without sound */ });
}

function trim(b: AudioBuffer): AudioBuffer {
  const d = b.getChannelData(0), first = d.findIndex((v) => Math.abs(v) > 0.01);
  if (first <= 0) return b;
  const cut = ctx!.createBuffer(1, d.length - first, b.sampleRate);
  cut.copyToChannel(d.subarray(first), 0);
  return cut;
}

/** Plays a sound after `wait` seconds. */
export function playSound(name: Sound, wait = 0) {
  const b = ready.get(name);
  if (!b || !ctx || !out) return;
  if (ctx.state !== 'running') void ctx.resume();
  const s = ctx.createBufferSource();
  s.buffer = b; s.playbackRate.value = name === 'end' ? 1 : 0.97 + Math.random() * 0.06;
  s.connect(out); s.start(ctx.currentTime + wait);
}
