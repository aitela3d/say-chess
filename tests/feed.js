// Dev only: plays recorded clips into the app instead of the microphone.
window.speak = async (id) => {
  const S = window.sayChess, c = new OfflineAudioContext(1, 128000, 16000);
  const d = (await c.decodeAudioData(await (await fetch('/tests/audio/' + id + '.wav')).arrayBuffer())).getChannelData(0);
  const a = new Float32Array(4800 + d.length + 14400); a.set(d, 4800);
  for (let i = 0; i < a.length; i++) a[i] += (Math.random() - 0.5) * 0.004;
  for (let i = 0; i < a.length; i += 640) { S.voice.feed(a.slice(i, i + 640)); await new Promise((r) => setTimeout(r, 12)); }
  await new Promise((r) => setTimeout(r, 500));
  for (let i = 0; i < 80 && S.state().thinking; i++) await new Promise((r) => setTimeout(r, 60));
};
window.game = async (lang, ids) => {
  const S = window.sayChess; document.querySelector(`#lang [data-v=${lang}]`).click(); document.getElementById('new').click(); S.voice.listen();
  const seen = [], old = S.voice.ev.onPhrase; S.voice.ev.onPhrase = (a, b, c) => { if (c !== 'early') seen.push(a.join(' / ') + ' ~ ' + b); old(a, b, c); };
  const log = [];
  for (const id of ids) { const n = S.state().sans.length; await window.speak(id); const s = S.state(); log.push(`${id}: ${seen.splice(0).join(' & ')} => ${s.sans.slice(n).join(' ') || s.note} (${Math.round(S.voice.stats.ms)} ms)`); }
  S.voice.ev.onPhrase = old; return log;
};
