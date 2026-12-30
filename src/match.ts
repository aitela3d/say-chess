// Finds the legal move that SOUNDS most like what the speech model wrote. The model knows everyday speech, so a short
// "E four" may come out as "He fought". Among the 20-40 moves possible right now only one sounds like that.
import type { Chess } from 'chessops/chess';
import type { Role } from 'chessops/types';
import { makeSquare, squareFile, squareRank } from 'chessops/util';
import { legalMoves, parseSpeech, uci, unfinished, type Heard, type Legal } from './parse.ts';

type Lang = 'en' | 'ru';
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

const NAMES: Record<Lang, { role: Record<Role, string[]>; file: string[][]; rank: string[][]; takes: string[]; to: string[]; k: string[]; q: string[]; promo: Partial<Record<Role, string>> }> = {
  en: {
    role: { knight: ['najt'], bishop: ['biSop'], rook: ['ruk'], queen: ['kwin'], king: ['kin'], pawn: ['', 'pon'] },
    file: [['ej'], ['bi'], ['si'], ['di'], ['i'], ['ef'], ['Ji'], ['ejC']], rank: EN_DIGITS.slice(1, 9).map((r) => (r === 'for' ? ['for', 'fo'] : [r])), takes: ['tejks'], to: ['', 'tu'],
    k: ['kasl', 'kasls', 'kaslkinsajd', 'kaslskinsajd', 'kinsajdkasl', 'Sortkasl', 'kaslSort'], q: ['kaslkwinsajd', 'kaslskwinsajd', 'kwinsajdkasl', 'lonkasl', 'kasllon'], promo: { queen: 'kwin', knight: 'najt', rook: 'ruk', bishop: 'biSop' },
  },
  ru: {
    role: { knight: ['kon'], bishop: ['slon'], rook: ['lada', 'tura'], queen: ['ferz'], king: ['karol'], pawn: ['', 'peSka'] },
    file: [['a'], ['be'], ['tse', 'si'], ['de'], ['e'], ['ef'], ['Ze', 'ge'], ['aS', 'ha']], rank: RU_DIGITS.slice(1, 9).map((r) => (r === 'Cetire' ? ['Cetire', 'Citiri', 'Stiri'] : [r])), takes: ['bot', 'berot'], to: [''],
    k: ['rakirafka', 'karotkajarakirafka', 'rakirafkakarotkaja', 'rakirafkafkarotkuju'], q: ['dlinajarakirafka', 'rakirafkadlinaja', 'rakirafkavdlinuju'], promo: { queen: 'ferz', knight: 'kon', rook: 'lada', bishop: 'slon' },
  },
};

/** All the ways to say a move, as sounds. */
function spoken(m: Legal, lang: Lang): string[] {
  const n = NAMES[lang];
  if (m.castle) return n[m.castle];
  const square = (s: number) => n.file[squareFile(s)]!.flatMap((f) => n.rank[squareRank(s)]!.map((r) => f + r));
  const promo = m.move.promotion ? [n.promo[m.move.promotion]!, ...(m.move.promotion === 'queen' ? [''] : [])] : [''];
  const lands = square(m.land).flatMap((l) => promo.map((p) => l + p));
  const heads: string[] = [];
  for (const role of n.role[m.role]) {
    if (m.role !== 'pawn') heads.push(...n.to.map((to) => role + to));
    else if (!m.captured || role) heads.push(...(role ? n.to.map((to) => role + to) : [role]));
    if (m.captured) heads.push(...n.takes.map((x) => role + x));
  }
  if (m.role === 'pawn' && m.captured) for (const f of n.file[squareFile(m.move.from)]!) heads.push(f, ...n.takes.map((x) => f + x));
  if (m.role === 'pawn' && !m.captured) heads.push(...square(m.move.from).flatMap((s) => n.to.map((to) => s + to)));
  return heads.flatMap((h) => lands.map((l) => single(h + l)));
}

/** Every legal move with how unlike it sounds to what was heard, best first. The first reading counts twice. */
export function match(readings: string[], pos: Chess, lang: Lang): { move: Legal; cost: number }[] {
  const said = readings.map((r) => sounds(r, lang)), weight: number[] = said.map((s, i) => (s.length < 2 ? 0 : i ? 1 : 2)), total = weight.reduce((a, b) => a + b, 0);
  if (!total) return [];
  return legalMoves(pos).map((move) => {
    const ways = spoken(move, lang);
    return { move, cost: said.reduce((sum, s, i) => sum + (weight[i] ? weight[i]! * Math.min(...ways.map((w) => unlike(s, w))) : 0), 0) / total };
  }).sort((a, b) => a.cost - b.cost);
}

export const LIMITS = { sure: .12, play: .28, lead: .08, ask: .4, near: .1, vote: .15 };

/**
 * What the player said, from one or more readings of the same phrase. `sure` means that no more readings are needed,
 * `wait` that the square may still be coming.
 * A clear move is played, a doubtful one is asked about, and talk that sounds like no move is left alone.
 */
export function understand(readings: string[], pos: Chess, lang: Lang, asking = false): { heard: Heard; sure: boolean; wait?: boolean } {
  readings = readings.filter((r) => r);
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

  const ranked = match(readings, pos, lang), top = ranked[0];
  if (!top) return { heard: { kind: 'none' }, sure: false };
  if (first.kind === 'move' && uci(first.move) === uci(top.move) && top.cost <= LIMITS.sure) return { heard: first, sure: true };
  if (first.kind === 'choice' && !first.guess && first.moves.some((m) => uci(m) === uci(top.move)) && top.cost <= LIMITS.sure) return { heard: first, sure: true };

  // what the words say outright counts on top of how they sound
  const votes = new Map<string, number>();
  for (const p of parsed) if (p.kind === 'move') votes.set(uci(p.move), (votes.get(uci(p.move)) ?? 0) + 1 / parsed.length);
  const scored = ranked.map((m) => ({ ...m, score: m.cost - LIMITS.vote * (votes.get(uci(m.move)) ?? 0) })).sort((a, b) => a.score - b.score);
  const best = scored[0]!, rival = scored.find((m) => uci(m.move) !== uci(best.move));
  // "queen h5" when the queen cannot go there: never play something else instead
  const wait = (halves + readings.filter(unfinished).length) * 2 > total;
  const clear = parsed.filter((p) => p.kind === 'illegal' || (p.kind === 'choice' && p.guess)).length, impossible = clear * 2 > parsed.length;
  if (!impossible && best.score <= LIMITS.play && (!rival || rival.score - best.score >= LIMITS.lead)) return { heard: { kind: 'move', move: best.move }, sure: false, wait };
  if (best.score <= LIMITS.ask) {
    const seen = new Set<string>(), moves = scored.filter((m) => m.score <= best.score + LIMITS.near && !seen.has(uci(m.move)) && seen.add(uci(m.move))).slice(0, 3).map((m) => m.move);
    return { heard: { kind: 'choice', moves, guess: true }, sure: false, wait };
  }
  return { heard: impossible ? { kind: 'illegal' } : { kind: 'none', more: halves > 0 || readings.some(unfinished) }, sure: false };
}

const TITLE: Record<Lang, Record<Role, string> & { k: string; q: string; takes: string }> = {
  en: { pawn: '', knight: 'Knight', bishop: 'Bishop', rook: 'Rook', queen: 'Queen', king: 'King', k: 'Castle kingside', q: 'Castle queenside', takes: 'takes' },
  ru: { pawn: '', knight: 'Конь', bishop: 'Слон', rook: 'Ладья', queen: 'Ферзь', king: 'Король', k: 'Короткая рокировка', q: 'Длинная рокировка', takes: 'бьёт' },
};
/** The words as a chess player would write them: "Night F3." is shown as "Knight f3". */
export function tidy(text: string, pos: Chess, lang: Lang): string {
  const p = parseSpeech(text, pos), n = TITLE[lang];
  if (p.kind === 'move') {
    const m = p.move, side = m.role === 'pawn' && m.captured ? 'abcdefgh'[squareFile(m.move.from)]! : '';
    return m.castle ? n[m.castle] : [n[m.role] || side, m.captured ? n.takes : '', makeSquare(m.land)].filter(Boolean).join(' ');
  }
  return lang === 'en' ? text.replace(/\bk?nights?\b/gi, 'Knight') : text;
}
