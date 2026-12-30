// Turns what the speech model wrote ("Конь f3.", "Queen takes f7", "Castle King Side") into a legal move.
// Only legal moves of the current position are ever returned.
import type { Chess } from 'chessops/chess';
import type { NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare, squareFile, squareRank } from 'chessops/util';

export interface Legal {
  move: NormalMove;
  role: Role;
  /** where the piece lands: g1 / c1 for castling */
  land: Square;
  captured?: Role;
  castle?: 'k' | 'q';
}

export type Heard =
  | { kind: 'move'; move: Legal }
  | { kind: 'choice'; moves: Legal[]; guess: boolean }
  | { kind: 'illegal' }
  | { kind: 'command'; name: Command }
  | { kind: 'pick'; index: number }
  | { kind: 'none' };
export type Command = 'undo' | 'new' | 'yes' | 'no' | 'flip';

export function legalMoves(pos: Chess): Legal[] {
  const out: Legal[] = [];
  for (const [from, dests] of pos.allDests()) {
    const piece = pos.board.get(from);
    if (!piece) continue;
    for (const to of dests) {
      const target = pos.board.get(to);
      if (piece.role === 'king' && target?.color === piece.color) {
        const castle = to > from ? 'k' : 'q';
        out.push({ move: { from, to }, role: 'king', land: (from - squareFile(from) + (castle === 'k' ? 6 : 2)) as Square, castle });
        continue;
      }
      const captured = target?.role ?? (piece.role === 'pawn' && squareFile(from) !== squareFile(to) ? 'pawn' : undefined);
      const base = { role: piece.role, land: to, captured };
      if (piece.role === 'pawn' && (squareRank(to) === 0 || squareRank(to) === 7)) {
        for (const promotion of ['queen', 'knight', 'rook', 'bishop'] as Role[]) out.push({ move: { from, to, promotion }, ...base });
      } else out.push({ move: { from, to }, ...base });
    }
  }
  return out;
}

const words = (s: string) => s.split(' ');
const table = <T extends string | number>(o: Record<string, string>, key: (k: string) => T) =>
  new Map(Object.entries(o).flatMap(([k, v]) => words(v).map((w) => [w, key(k)] as const)));

const PIECES = table<Role>({
  knight: 'конь коня конем кони кон коню knight knights night nights horse n',
  bishop: 'слон слона слоном слону bishop bishops',
  rook: 'ладья ладью ладьей ладьи ладьё ладя тура rook rooks brook r',
  queen: 'ферзь ферзя ферзем ферс ферз ферзи королева королеву queen queens q',
  king: 'король короля королем king kings k',
  pawn: 'пешка пешку пешкой пешки пешко pawn pawns pond pon',
}, (k) => k as Role);

/** Spoken names of the files. `weak` ones are also ordinary words: they count only right before a rank. */
const FILES = table({
  a: 'a а', b: 'b б бэ бе bee', c: 'c ц цэ це', d: 'd д дэ де dee', e: 'e э е',
  f: 'f ф эф ef eff', g: 'g ж же жэ г гэ джи gee', h: 'h х аш эйч aitch ш',
}, (k) => 'abcdefgh'.indexOf(k));
const WEAK = table({
  a: 'эй ay hey', b: 'би be в вэ ве', c: 'си с see sea she', d: 'ди the', e: 'ей и ee he йе её', f: 'if эфф', g: 'жи ге', h: 'ха хэ аж age each',
}, (k) => 'abcdefgh'.indexOf(k));
const RANKS = table({
  1: '1 один одна раз one won', 2: '2 два две two too', 3: '3 три three tree free', 4: '4 четыре четыри four for', 5: '5 пять five',
  6: '6 шесть six', 7: '7 семь seven', 8: '8 восемь eight ate',
}, (k) => Number(k) - 1);

const CAPTURE = new Set(words('бьет бьёт берет берёт бить взять взял забирает съел ест рубит takes take took captures capture x'));
const CASTLE = /рокир|castl|о-о|o-o|0-0/;
const SHORT = /коротк|king ?side|short/;
const LONG = /длинн|queen ?side|long|o-o-o|о-о-о|0-0-0/;
const COMMANDS: [RegExp, Command][] = [
  [/^(назад|отмена|отмени( ход)?|верни( ход)?|ход назад|undo|take ?back|take it back|go back)$/, 'undo'],
  [/^(новая (игра|партия)|заново|начать заново|new game|restart|start over)$/, 'new'],
  [/^(да|ага|верно|правильно|yes|yeah|yep|correct|right)$/, 'yes'],
  [/^(нет|не то|неверно|no|nope|wrong)$/, 'no'],
  [/^(переверни( доску)?|flip( the)?( board)?)$/, 'flip'],
];
const PICK = [/^(1|один|первый|первая|первое|one|first|the first( one)?)$/, /^(2|два|второй|вторая|второе|two|second|the second( one)?)$/, /^(3|три|третий|третья|третье|three|third|the third( one)?)$/];

type Token = { t: 'piece'; role: Role; sure: boolean } | { t: 'file'; v: number; weak: boolean } | { t: 'rank'; v: number } | { t: 'x' };

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** "эфтри" -> f3, "before" -> b4 */
function glued(w: string): Token[] | null {
  if (w === 'before') return [{ t: 'file', v: 1, weak: false }, { t: 'rank', v: 3 }];
  for (const [rank, v] of RANKS) {
    if (rank.length < 3 || !w.endsWith(rank)) continue;
    const head = w.slice(0, -rank.length), file = FILES.get(head) ?? WEAK.get(head);
    if (file !== undefined) return [{ t: 'file', v: file, weak: false }, { t: 'rank', v }];
  }
  return null;
}

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const parts = text.match(/\p{L}+|\d/gu) ?? [];
  parts.forEach((w, i) => {
    const role = PIECES.get(w), prev = out[out.length - 1], next = parts[i + 1] ?? '';
    if (role) { out.push({ t: 'piece', role, sure: true }); return; }
    if (CAPTURE.has(w)) { out.push({ t: 'x' }); return; }
    if (w === 'to') { if (prev?.t === 'file' && !RANKS.has(next)) out.push({ t: 'rank', v: 1 }); return; }
    // "for" and "too" are ranks only after a file
    const rank = RANKS.get(w);
    if (rank !== undefined) { if (/^\d$/.test(w) || !/^(for|too|раз|won|ate|free)$/.test(w) || prev?.t === 'file') out.push({ t: 'rank', v: rank }); return; }
    const file = FILES.get(w);
    if (file !== undefined) { out.push({ t: 'file', v: file, weak: false }); return; }
    const weak = WEAK.get(w);
    if (weak !== undefined) { if (RANKS.has(next) || next === 'to') out.push({ t: 'file', v: weak, weak: true }); return; }
    const g = glued(w);
    if (g) { out.push(...g); return; }
    // a misheard piece name: "плодья" -> ладья
    if (w.length >= 4 && !out.some((t) => t.t === 'piece')) {
      let best: Role | null = null, bestD = 3;
      for (const [name, r] of PIECES) {
        if (name.length < 4) continue;
        const d = distance(w, name);
        if (d < bestD && d <= Math.max(1, Math.floor(w.length / 3))) { bestD = d; best = r; }
      }
      if (best) out.push({ t: 'piece', role: best, sure: false });
    }
  });
  return out;
}

interface Ref { file?: number; rank?: number }
const fits = (s: Square, r: Ref) => (r.file === undefined || squareFile(s) === r.file) && (r.rank === undefined || squareRank(s) === r.rank);

/** Files that sound alike, in Russian or English. */
const ALIKE = ['bdgec', 'dbegc', 'gdbceh', 'ebdgcah', 'cegdb', 'ahe', 'haeg', 'fc'];
const alike = (f: number) => {
  const name = 'abcdefgh'[f]!;
  return [...(ALIKE.find((g) => g[0] === name) ?? '')].slice(1).map((c) => 'abcdefgh'.indexOf(c));
};

export function clean(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\- ]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function parseSpeech(text: string, pos: Chess, asking = false): Heard {
  const s = clean(text);
  if (!s) return { kind: 'none' };
  for (const [re, name] of COMMANDS) if (re.test(s)) return { kind: 'command', name };
  if (asking) { const index = PICK.findIndex((re) => re.test(s)); if (index >= 0) return { kind: 'pick', index }; }

  const legal = legalMoves(pos);
  if (CASTLE.test(s) || /^(o o|о о|0 0)$/.test(s)) {
    const side = LONG.test(s) ? 'q' : SHORT.test(s) ? 'k' : null;
    return decide(legal.filter((m) => m.castle && (!side || m.castle === side)), []);
  }

  const tokens = tokenize(s);
  let mover: Role | undefined, moverSure = true, victim: Role | undefined, promo: Role | undefined, takes = false;
  const refs: Ref[] = [];
  tokens.forEach((t, i) => {
    if (t.t === 'x') takes = true;
    else if (t.t === 'piece') {
      if (refs.some((r) => r.file !== undefined && r.rank !== undefined) && !takes) promo = t.role;
      else if (takes && !victim && (mover || refs.length)) victim = t.role;
      else if (!mover) { mover = t.role; moverSure = t.sure; }
      else promo = t.role;
    } else if (t.t === 'file') {
      const next = tokens[i + 1];
      refs.push(next?.t === 'rank' ? { file: t.v, rank: next.v } : { file: t.v });
    } else if (tokens[i - 1]?.t !== 'file') refs.push({ rank: t.v });
  });
  if (!mover && !refs.length) return { kind: 'none' };

  const full = refs.filter((r) => r.file !== undefined && r.rank !== undefined);
  const dest = full.length ? full[full.length - 1] : undefined;
  if (!dest && !victim) return { kind: 'none' };  // "knight": the rest has not been said yet
  const from = dest ? refs[refs.indexOf(dest) - 1] : refs[0];

  const pick = (o: { dest?: Ref; from?: Ref; role?: Role }) => legal.filter((m) =>
    (!o.role || m.role === o.role)
    && (!o.dest || fits(m.land, o.dest) || (m.castle !== undefined && fits(m.move.to, o.dest) && o.role === 'king'))
    && (!o.from || fits(m.move.from, o.from))
    && (!victim || m.captured === victim)
    && (m.move.promotion === undefined || m.move.promotion === (promo ?? 'queen')));

  // "e4" alone is a pawn move, as in chess notation; "e2 e4" may be any piece
  const role = mover ?? (from && from.file !== undefined && from.rank !== undefined ? undefined : 'pawn');
  const exact = pick({ dest, from, role });
  if (exact.length) return decide(exact, []);

  // "e2" with a piece of ours on it: the first half of "e2 e4"
  if (dest && !mover && !from && pos.board[pos.turn].has((dest.rank! * 8 + dest.file!) as Square)) return { kind: 'none' };

  const guesses = [
    ...(from ? pick({ dest, role }) : []),
    ...(!mover || !moverSure ? pick({ dest, from }) : []),
    ...(dest ? alike(dest.file!).flatMap((file) => pick({ dest: { file, rank: dest.rank }, from, role })) : []),
  ];
  return decide([], guesses);
}

/**
 * The phrase was heard twice: `full` by the accurate pass over the whole recording, `live` word by word. Usually they agree.
 * When they would play different moves, the one that also heard a piece name wins; otherwise the player is asked.
 */
export function parseHeard(full: string, live: string, pos: Chess, asking = false): { heard: Heard; text: string } {
  const a = parseSpeech(full, pos, asking), b = parseSpeech(live, pos, asking);
  const named = (s: string) => tokenize(clean(s)).some((t) => t.t === 'piece' && t.sure);
  const A = { heard: a, text: full }, B = { heard: b, text: live };
  if (a.kind === 'none' || a.kind === 'illegal') return b.kind === 'move' || b.kind === 'command' || b.kind === 'pick' || (b.kind === 'choice' && !b.guess) ? B : full ? A : B;
  if (a.kind !== 'move') return a.kind === 'choice' && b.kind === 'move' ? B : A;
  if (b.kind === 'move') {
    if (uci(a.move) === uci(b.move)) return A;
    if (named(full) !== named(live)) return named(full) ? A : B;
    return { heard: { kind: 'choice', moves: [a.move, b.move], guess: true }, text: full };
  }
  if (named(live) && !named(full)) return b.kind === 'none' ? { heard: { kind: 'choice', moves: [a.move], guess: true }, text: full } : B;
  return A;
}

function decide(exact: Legal[], guesses: Legal[]): Heard {
  const unique = (l: Legal[]) => l.filter((m, i) => l.findIndex((o) => o.move.from === m.move.from && o.move.to === m.move.to && o.move.promotion === m.move.promotion) === i);
  const e = unique(exact);
  if (e.length === 1) return { kind: 'move', move: e[0]! };
  if (e.length > 1) return e.length <= 4 ? { kind: 'choice', moves: e, guess: false } : { kind: 'illegal' };
  const g = unique(guesses).slice(0, 3);
  return g.length ? { kind: 'choice', moves: g, guess: true } : { kind: 'illegal' };
}

export const uci = (m: Legal) => makeSquare(m.move.from) + makeSquare(m.land);
export const sq = (s: string) => parseSquare(s)!;
