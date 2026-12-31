// Finds the legal move that SOUNDS most like what the speech model wrote. The model knows everyday speech, so a short
// "E four" may come out as "He fought". Among the 20-40 moves possible right now only one sounds like that.
import type { Chess } from 'chessops/chess';
import type { Role } from 'chessops/types';
import { makeSquare, squareFile, squareRank } from 'chessops/util';
import { legalMoves, parseSpeech, uci, unfinished, type Heard, type Legal } from './parse.ts';
import { CAPTURE, clean, FILES, FILLER, FOREIGN, ORDERS, PIECES, RANKS, SPELT, titles, WEAK, type Command, type Lang } from './words.ts';

// Sounds, one letter each: vowels i e a o u; T/D "th", S "sh", Z "zh", C "ch", J "j" as in "jam", the rest as written.
const VOWELS = 'ieaou';
const NEAR: [string, number][] = [
  ['pb', .3], ['td', .3], ['kg', .3], ['fv', .25], ['TD', .2], ['sz', .2], ['SZ', .2], ['CJ', .2], ['mn', .35], ['rl', .5],
  ['fT', .2], ['sT', .3], ['vD', .3], ['zD', .3], ['dD', .3], ['tT', .4], ['fs', .5], ['CS', .3], ['JZ', .3], ['JC', .2], ['tC', .4], ['dJ', .4], ['sS', .4], ['zZ', .4],
  ['wv', .3], ['bv', .4], ['wr', .6], ['hf', .6], ['kh', .5], ['gh', .6], ['pf', .5], ['pt', .6], ['tk', .6], ['bd', .5], ['dg', .5], ['jw', .6], ['nl', .6], ['bw', .6],
  ['ie', .3], ['ea', .3], ['ao', .25], ['ou', .3], ['iu', .5], ['eo', .5], ['au', .4], ['ia', .5], ['io', .6], ['eu', .5], ['ij', .3], ['ej', .5], ['uw', .3], ['ow', .5],
];
const SUB = new Map(NEAR.flatMap(([p, c]) => [[p, c], [p[1]! + p[0]!, c]] as [string, number][]));
const sub = (a: string, b: string) => (a === b ? 0 : SUB.get(a + b) ?? (VOWELS.includes(a) && VOWELS.includes(b) ? .6 : 1));
const gap = (c: string) => (VOWELS.includes(c) ? .45 : 'hjwr'.includes(c) ? .4 : 'tdnlT'.includes(c) ? .6 : .8);

/** 0: the same sounds, 1: nothing in common. */
export function unlike(a: string, b: string): number {
  if (!a || !b) return 1;
  let row = [0], total = 0;
  for (const c of b) row.push(total += gap(c));
  let own = 0;
  for (const x of a) {
    const next = [own += gap(x)];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + gap(b[j - 1]!), row[j]! + gap(x), row[j - 1]! + sub(x, b[j - 1]!));
    row = next;
  }
  return Math.min(1, row[b.length]! / Math.max(own, total));
}

const EN_LETTERS: Record<string, string> = { a: 'ej', b: 'bi', c: 'si', d: 'di', e: 'i', f: 'ef', g: 'Ji', h: 'ejC', i: 'aj', j: 'Jej', k: 'kej', l: 'el', m: 'em', n: 'en', o: 'o', p: 'pi', q: 'kju', r: 'ar', s: 'es', t: 'ti', u: 'ju', v: 'vi', w: 'dablju', x: 'eks', y: 'waj', z: 'zi' };
const EN_DIGITS = ['ziro', 'wan', 'tu', 'Tri', 'for', 'fajv', 'siks', 'sevn', 'ejt', 'najn'], EN_TENS = ['', 'ten', 'twenti', 'Terti', 'forti', 'fifti', 'siksti', 'seventi', 'ejti', 'najnti'];
const EN_WORDS: Record<string, string> = {
  knight: 'najt', night: 'najt', bishop: 'biSop', rook: 'ruk', queen: 'kwin', king: 'kiN', pawn: 'pon', castle: 'kasl', castles: 'kasls', takes: 'tejks', to: 'tu', too: 'tu', two: 'tu', one: 'wan', won: 'wan',
  the: 'Di', he: 'hi', she: 'Si', we: 'wi', me: 'mi', be: 'bi', they: 'Dej', there: 'Der', their: 'Der', of: 'ov', are: 'ar', was: 'woz', is: 'iz', his: 'hiz', you: 'ju', your: 'jor', do: 'du', who: 'hu', what: 'wot', every: 'evri', eight: 'ejt', ate: 'ejt', four: 'for', before: 'bifor', have: 'hav', some: 'sam', come: 'kam', free: 'fri', eye: 'aj', i: 'aj', any: 'eni', people: 'pipl', great: 'grejt', said: 'sed', says: 'sez', aged: 'ejJd',
};
const EN_RULES: [RegExp, string][] = [
  [/^kn/, 'n'], [/^wr/, 'r'], [/^wh/, 'w'], [/^y/, 'j'], [/^(tion|sion)/, 'San'], [/^(ought|aught)/, 'ot'], [/^igh/, 'aj'], [/^th/, 'T'], [/^sh/, 'S'], [/^t?ch/, 'C'], [/^ph/, 'f'], [/^gh/, ''], [/^ck/, 'k'], [/^qu/, 'kw'], [/^ng/, 'n'],
  [/^(ee|ea|ie|ei)/, 'i'], [/^(oo|ou|ew)/, 'u'], [/^(ay|ai|ey)/, 'ej'], [/^(ow|oa)/, 'o'], [/^(aw|au)/, 'o'], [/^(er|ir|ur)/, 'er'], [/^a(?=[^aeiouwxy]e$)/, 'ej'], [/^i(?=[^aeiouwxy]e$)/, 'aj'], [/^o(?=[^aeiouwxy]e$)/, 'o'], [/^u(?=[^aeiouwxy]e$)/, 'u'],
  [/^e$/, ''], [/^c(?=[eiy])/, 's'], [/^c/, 'k'], [/^g(?=[eiy])/, 'J'], [/^j/, 'J'], [/^x/, 'ks'], [/^q/, 'k'], [/^y/, 'i'], [/^([a-z])\1/, '$1'], [/^([a-z])/, '$1'],
];
function english(w: string): string {
  if (/^\d+$/.test(w)) return [...w].map((d, i) => (w.length === 2 && i === 0 && d !== '0' ? EN_TENS[+d]! : w.length === 2 && d === '0' ? '' : EN_DIGITS[+d]!)).join('');
  if (w.length === 1) return EN_LETTERS[w] ?? '';
  const known = EN_WORDS[w];
  if (known) return known;
  if (!/[aeiouy]/.test(w)) return [...w].map((c) => EN_LETTERS[c] ?? '').join('');
  let out = '', rest = w;
  while (rest) {
    const r = EN_RULES.find(([re], i) => (i > 3 || rest === w) && re.test(rest));
    if (!r) { rest = rest.slice(1); continue; }
    const m = r[0].exec(rest)!;
    out += r[1].replace('$1', m[1] ?? ''); rest = rest.slice(m[0].length);
  }
  return out;
}

const RU_SOUND: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'Z', з: 'z', и: 'i', й: 'j', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'C', ш: 'S', щ: 'S', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a' };
const RU_LETTERS: Record<string, string> = { б: 'be', в: 've', г: 'ge', д: 'de', ж: 'Ze', з: 'ze', к: 'ka', л: 'el', м: 'em', н: 'en', п: 'pe', р: 'er', с: 'tse', т: 'te', ф: 'ef', х: 'ha', ц: 'tse', ч: 'Ce', ш: 'Sa', a: 'a', b: 'be', c: 'tse', d: 'de', e: 'e', f: 'ef', g: 'Ze', h: 'aS', i: 'i', j: 'Ze', k: 'ka', l: 'el', m: 'em', n: 'en', o: 'o', p: 'pe', q: 'ku', r: 'er', s: 'es', t: 'te', u: 'u', v: 've', x: 'ha', z: 'ze' };
const RU_DIGITS = ['nol', 'adin', 'dva', 'tri', 'Cetire', 'pat', 'Sest', 'sem', 'vosem', 'devat'];
function russian(w: string): string {
  if (/^\d+$/.test(w)) return [...w].map((d) => RU_DIGITS[+d]!).join('');
  if (w.length === 1) return RU_LETTERS[w] ?? RU_SOUND[w] ?? '';
  if (/^[a-z]+$/.test(w)) return w === 'ch' || w === 'ts' ? 'tse' : /[aeiouy]/.test(w) ? english(w) : [...w].map((c) => RU_LETTERS[c] ?? '').join('');
  if (!/[аеиоуыэюя]/.test(w) && w.length < 5) return w === 'тс' ? 'tse' : [...w].map((c) => RU_LETTERS[c] ?? RU_SOUND[c] ?? '').join('');
  return [...w].map((c) => RU_SOUND[c] ?? '').join('');
}
/** "ef" + "for" is said with one f. */
const single = (s: string) => s.replace(/(.)\1+/g, '$1');
export function sounds(text: string, lang: Lang): string {
  const w = text.toLowerCase().replace(/ё/g, 'о').match(/\p{L}+|\d+/gu) ?? [];
  return single(w.map(lang === 'en' ? english : russian).join('').replace(/N/g, 'n'));
}

/** The usual words instead of the ones said, without words that only surround a move: "move my night to f3" -> "knight to f3". */
function usual(text: string, lang: Lang): string {
  const w = clean(text).match(/\p{L}+|\d+/gu) ?? [];
  if (!w.some((x, i) => PIECES.has(x) || CAPTURE.has(x) || ((FILES.has(x) || WEAK.has(x)) && RANKS.has(w[i + 1] ?? '')) || (FILLER.has(x) && RANKS.has(w[i + 1] ?? '')))) return text;
  return w.flatMap((x, i) => {
    const piece = PIECES.get(x), rank = RANKS.has(w[i + 1] ?? '');
    if (piece) return x.length === 1 && rank ? [x] : [piece.lang === lang ? piece.title : titles(lang, piece.role)[0]!];
    if (CAPTURE.has(x)) return [lang === 'en' ? 'takes' : 'бьёт'];
    if (rank && WEAK.has(x) && (x.length > 3 || SPELT.has(x))) return ['abcdefgh'[WEAK.get(x)!]!];
    return FILLER.has(x) && !(rank && x.length < 4) ? [] : [x];  // "at three" may be "f three"
  }).join(' ') || text;
}

const said = (lang: Lang): Record<Role, string[]> => {
  const all = (role: Role) => titles(lang, role).map((t) => sounds(t, lang));
  return { knight: all('knight'), bishop: all('bishop'), rook: all('rook'), queen: all('queen'), king: all('king'), pawn: ['', ...all('pawn')] };
};
const NAMES: Record<Lang, { role: Record<Role, string[]>; file: string[][]; rank: string[][]; takes: string[]; to: string[]; k: string[]; q: string[] }> = {
  en: {
    role: said('en'),
    file: [['ej', 'alfa'], ['bi', 'bravo'], ['si', 'Carli'], ['di', 'delta'], ['i', 'eko'], ['ef', 'fokstrot'], ['Ji', 'golf'], ['ejC', 'hotel']], rank: EN_DIGITS.slice(1, 9).map((r) => (r === 'for' ? ['for', 'fo'] : [r])), takes: ['tejks', 'its', 'kapCers'], to: ['', 'tu'],
    k: ['kasl', 'kasls', 'kaslin', 'kaslkinsajd', 'kaslskinsajd', 'kinsajdkasl', 'Sortkasl', 'kaslSort'], q: ['kaslkwinsajd', 'kaslskwinsajd', 'kwinsajdkasl', 'lonkasl', 'kasllon'],
  },
  ru: {
    role: said('ru'),
    file: [['a', 'alfa'], ['be', 'bravo'], ['tse', 'si', 'Carli'], ['de', 'delta'], ['e', 'eho'], ['ef', 'fokstrot'], ['Ze', 'ge', 'golf'], ['aS', 'ha', 'otel']], rank: RU_DIGITS.slice(1, 9).map((r) => (r === 'Cetire' ? ['Cetire', 'Citiri', 'Stiri'] : [r])), takes: ['bot', 'berot', 'est', 'rubit', 'sedaet', 'zabiraet'], to: [''],
    k: ['rakirafka', 'karotkajarakirafka', 'rakirafkakarotkaja', 'rakirafkafkarotkuju', 'rakirujus'], q: ['dlinajarakirafka', 'rakirafkadlinaja', 'rakirafkavdlinuju'],
  },
};

/** All the ways to say a move, as sounds. */
function spoken(m: Legal, lang: Lang): string[] {
  const n = NAMES[lang];
  if (m.castle) return n[m.castle];
  const square = (s: number) => n.file[squareFile(s)]!.flatMap((f) => n.rank[squareRank(s)]!.map((r) => f + r));
  const promo = m.move.promotion ? [...n.role[m.move.promotion], ...(m.move.promotion === 'queen' ? [''] : [])] : [''];
  const lands = square(m.land).flatMap((l) => promo.map((p) => l + p));
  const heads: string[] = [];
  for (const role of n.role[m.role]) {
    if (m.role !== 'pawn') heads.push(...n.to.map((to) => role + to));
    else if (!m.captured || role) heads.push(...(role ? n.to.map((to) => role + to) : [role]));
    if (m.captured) heads.push(...n.takes.map((x) => role + x));
  }
  if (m.role === 'pawn' && m.captured) for (const f of n.file[squareFile(m.move.from)]!) heads.push(f, ...n.takes.map((x) => f + x));
  const from = n.file[squareFile(m.move.from)]![0]! + n.rank[squareRank(m.move.from)]![0]!;
  if (!m.captured) heads.push(...n.role[m.role].slice(0, 2).flatMap((role) => n.to.map((to) => role + from + to)));
  if (m.role === 'pawn' && !m.captured) heads.push(...square(m.move.from).flatMap((s) => n.to.map((to) => s + to)));
  const ways = heads.flatMap((h) => lands.map((l) => single(h + l)));
  // "knight takes pawn": no square at all
  if (m.captured) for (const role of n.role[m.role]) if (role) for (const x of n.takes) for (const v of n.role[m.captured]) if (v) ways.push(single(role + x + v));
  return ways;
}

/** All the ways to say all the moves, as one tree: beginnings that many of them share are compared once. */
interface Twig { next: Map<string, Twig>; ends: number[] }
let tree: { key: string; moves: Legal[]; root: Twig } | undefined;
function grow(pos: Chess, lang: Lang) {
  const moves = legalMoves(pos), key = lang + moves.map((m) => uci(m) + m.role[0] + (m.captured ?? '') + (m.move.promotion ?? '')).join();
  if (tree?.key === key) return tree;
  const root: Twig = { next: new Map(), ends: [] };
  moves.forEach((m, i) => { for (const way of new Set(spoken(m, lang))) {
    let at = root;
    for (const c of way) { let to = at.next.get(c); if (!to) at.next.set(c, to = { next: new Map(), ends: [] }); at = to; }
    at.ends.push(i);
  } });
  return tree = { key, moves, root };
}
/** How unlike each move sounds to `said`: unlike() for the whole tree at once. */
function costs(said: string, { moves, root }: { moves: Legal[]; root: Twig }): number[] {
  const best = moves.map(() => 1), gaps = [...said].map(gap), row = [0];
  for (const g of gaps) row.push(row[row.length - 1]! + g);
  const total = row[row.length - 1]!;
  const walk = (at: Twig, prev: number[], own: number) => {
    if (at.ends.length) { const c = Math.min(1, prev[said.length]! / Math.max(own, total)); for (const i of at.ends) if (c < best[i]!) best[i] = c; }
    for (const [x, to] of at.next) {
      const g = gap(x), next = [prev[0]! + g];
      for (let j = 1; j <= said.length; j++) next[j] = Math.min(next[j - 1]! + gaps[j - 1]!, prev[j]! + g, prev[j - 1]! + sub(x, said[j - 1]!));
      walk(to, next, own + g);
    }
  };
  walk(root, row, 0);
  return best;
}

/** Every legal move with how unlike it sounds to what was heard, best first. The first reading counts twice. */
export function match(readings: string[], pos: Chess, lang: Lang): { move: Legal; cost: number }[] {
  const said = readings.map((r) => sounds(usual(r, lang), lang)), weight: number[] = said.map((s, i) => (s.length < 2 ? 0 : i ? 1 : 2)), total = weight.reduce((a, b) => a + b, 0);
  if (!total) return [];
  const all = grow(pos, lang), each = said.map((s, i) => (weight[i] ? costs(s, all) : null));
  return all.moves.map((move, k) => ({ move, cost: each.reduce((sum, c, i) => sum + (c ? weight[i]! * c[k]! : 0), 0) / total })).sort((a, b) => a.cost - b.cost);
}

const orders = (lang: Lang) => [...ORDERS[lang].map(([w, name]) => ({ name, way: sounds(w, lang), foreign: false })), ...FOREIGN[lang].map(([w, name]) => ({ name, way: sounds(w, lang === 'en' ? 'ru' : 'en'), foreign: true }))];
const ALL = { en: orders('en'), ru: orders('ru') };
/** The command that sounds most like what was heard. */
export function order(readings: string[], lang: Lang): { name: Command; cost: number; foreign: boolean } {
  const said = readings.map((r) => sounds(r, lang)).filter((s) => s.length > 4);
  if (!said.length) return { name: 'no', cost: 1, foreign: false };
  return ALL[lang].map((o) => ({ ...o, cost: said.reduce((sum, s) => sum + unlike(s, o.way), 0) / said.length })).reduce((a, b) => (b.cost < a.cost ? b : a));
}

export const LIMITS = { sure: .12, play: .28, lead: .08, ask: .4, near: .1, weak: .3, loud: .06, long: { en: 1.6, ru: 1.9 }, vote: .15, doubt: .25, order: .3, foreign: .42, fresh: .25 };

/**
 * What the player said, from one or more readings of the same phrase. `sure` means that no more readings are needed,
 * `wait` that the square may still be coming. `noise`: how loud the room is next to the voice, 0 to 1.
 * A clear move is played, a doubtful one is asked about, and talk that sounds like no move is left alone.
 */
export function understand(readings: string[], pos: Chess, lang: Lang, asking = false, noise = 0): { heard: Heard; sure: boolean; wait?: boolean } {
  const blank = readings.filter((r) => !r).length;
  readings = readings.filter((r) => r);
  // in a loud room, "a3" in one reading and nothing in the others is too little to move a pawn: ask
  const thin = noise > LIMITS.loud && blank > 1 && readings.length === 1;
  const half = (r: string) => { const p = parseSpeech(r, pos, asking); return p.kind === 'none' && p.more; };
  const whole = readings.filter((r) => !half(r));
  if (!whole.length) return { heard: { kind: 'none', more: readings.length > 0 }, sure: false };
  const total = readings.length, halves = total - whole.length;
  readings = whole;
  const parsed = readings.map((r) => parseSpeech(r, pos, asking)), first = parsed[0]!;
  if (first.kind === 'move' && parsed.length > 2 && parsed.every((p) => p.kind === 'move' && uci(p.move) === uci(first.move))) return { heard: first, sure: true };
  if (first.kind === 'command' || first.kind === 'pick') return { heard: first, sure: true };
  const other = parsed.find((p) => p.kind === 'command' || p.kind === 'pick');
  if (other && parsed.every((p) => p.kind !== 'move')) return { heard: other, sure: true };

  const ranked = match(readings, pos, lang), top = ranked[0], o = order(readings, lang);
  if (parsed.every((p) => p.kind !== 'move') && o.cost <= (o.foreign ? LIMITS.foreign : o.name === 'new' ? LIMITS.fresh : LIMITS.order) && o.cost < (top?.cost ?? 1)) return { heard: { kind: 'command', name: o.name }, sure: false };
  if (!top) return { heard: { kind: 'none' }, sure: false };
  if (first.kind === 'move' && uci(first.move) === uci(top.move) && top.cost <= LIMITS.sure && !(thin && first.move.role === 'pawn' && !first.move.captured)) return { heard: first, sure: true };
  if (first.kind === 'choice' && !first.guess && first.moves.some((m) => uci(m) === uci(top.move)) && top.cost <= LIMITS.sure) return { heard: first, sure: true };

  // what the words say outright counts on top of how they sound
  const votes = new Map<string, number>();
  for (const p of parsed) if (p.kind === 'move') votes.set(uci(p.move), (votes.get(uci(p.move)) ?? 0) + 1 / parsed.length);
  const scored = ranked.map((m) => ({ ...m, score: m.cost - LIMITS.vote * (votes.get(uci(m.move)) ?? 0) })).sort((a, b) => a.score - b.score);
  const best = scored[0]!, rival = scored.find((m) => uci(m.move) !== uci(best.move));
  // "queen h5" when the queen cannot go there: never play something else instead
  const wait = (halves + readings.filter(unfinished).length) * 2 > total;
  const clear = parsed.filter((p) => p.kind === 'illegal' || (p.kind === 'choice' && p.guess)).length, impossible = clear * 2 > parsed.length;
  // "pawn four": the letter is lost, so several moves fit
  const vague = readings.filter((r) => { const w = clean(r).match(/\p{L}+|\d+/gu) ?? []; return w.length === 2 && w[0]!.length > 1 && PIECES.has(w[0]!) && RANKS.has(w[1]!); }).length * 2 > readings.length;
  const weak = vague ? (rival?.score ?? 1) - best.score < LIMITS.weak : thin && best.move.role === 'pawn' && !best.move.captured;
  if (!impossible && !weak && best.score <= LIMITS.play && (!rival || rival.score - best.score >= (best.score <= .04 ? .04 : LIMITS.lead))) return { heard: { kind: 'move', move: best.move }, sure: false, wait };
  if (best.score <= (impossible ? LIMITS.doubt : LIMITS.ask)) {
    const seen = new Set<string>(), moves = scored.filter((m) => m.score <= best.score + (weak ? LIMITS.weak : LIMITS.near) && !seen.has(uci(m.move)) && seen.add(uci(m.move))).slice(0, 3).map((m) => m.move);
    return { heard: { kind: 'choice', moves, guess: true }, sure: false, wait };
  }
  return { heard: impossible ? { kind: 'illegal' } : { kind: 'none', more: halves > 0 || readings.some(unfinished) }, sure: false };
}

/** What to judge a phrase by. The words shown while speaking are weak evidence: they count when nothing else was heard, or next to a single reading (`all`: no more readings will come). */
export function evidence(readings: string[], shown: string, all: boolean): string[] {
  const n = readings.filter((r) => r).length;
  if (!shown || n > 1 || (n && !(all && readings.length > 1))) return readings;
  return n ? [...readings, shown] : [shown];
}
/** Only a square was heard in a phrase too long for it: «лошадь эф три» may leave just "F3" to an English ear. */
export const scrap = (h: Heard, said: string[], seconds: number, lang: Lang) =>
  seconds > LIMITS.long[lang] && h.kind === 'move' && h.move.role === 'pawn' && !h.move.captured && said.every((r) => (clean(r).match(/\p{L}+|\d+/gu) ?? []).length < 3);
/** Not understood, or only a guess: the phrase may have been said in the other language. */
export const unclear = (h: Heard, wait: boolean | undefined, seconds: number, lang: Lang) =>
  !wait && ((h.kind === 'none' && (!h.more || seconds > LIMITS.long[lang])) || h.kind === 'illegal' || (h.kind === 'choice' && h.guess));
/** A phrase listened to in the other language: only a clear move or command counts. A pawn must be heard without any doubt, because talk is full of short words like "e4". */
export function foreign(readings: string[], pos: Chess, lang: Lang, asking = false, noise = 0): Heard | null {
  if (!readings.some((r) => r)) return null;
  const { heard: h, sure, wait } = understand(readings, pos, lang, asking, noise);
  if (wait) return null;
  if (h.kind === 'command' || h.kind === 'pick') return h;
  return h.kind === 'move' && (sure || h.move.role !== 'pawn') ? h : null;
}

const TITLE: Record<Lang, { k: string; q: string; takes: string }> = {
  en: { k: 'Castle kingside', q: 'Castle queenside', takes: 'takes' },
  ru: { k: 'Короткая рокировка', q: 'Длинная рокировка', takes: 'бьёт' },
};
/** The words as a chess player would write them: "Night F3." is shown as "Knight f3", "Pan" as "Pawn", «дамой на дэ 4» as «Дама d4». */
export function tidy(text: string, pos: Chess, lang: Lang): string {
  const p = parseSpeech(text, pos), n = TITLE[lang], w = clean(text).match(/\p{L}+|\d+/gu) ?? [];
  if (p.kind === 'move') {
    const m = p.move, own = w.map((x) => (x.length > 1 && x !== 'castle' ? PIECES.get(x) : undefined)).find((x) => x?.role === m.role)?.title;
    const name = own ?? (m.role === 'pawn' ? (m.captured ? 'abcdefgh'[squareFile(m.move.from)]! : '') : titles(lang, m.role)[0]!);
    return m.castle ? n[m.castle] : [name, m.captured ? n.takes : '', makeSquare(m.land)].filter(Boolean).join(' ');
  }
  // squares first, then the names of the pieces
  let out = text.replace(/(\p{L}+)[ ,.-]*(\p{L}+|\d)(?![\p{L}\d])/gu, (all, a: string, b: string) => {
    const f = FILES.get(clean(a)), r = RANKS.get(clean(b));
    return f !== undefined && r !== undefined ? 'abcdefgh'[f]! + (r + 1) : all;
  });
  let first = true;
  out = out.replace(/\p{L}+/gu, (x) => {
    const piece = x.length > 1 && !/^castle/i.test(x) ? PIECES.get(clean(x)) : undefined, start = first;
    first = false;
    return piece ? (start || piece.lang === 'en' ? piece.title : piece.title.toLowerCase()) : x;
  });
  return out;
}
