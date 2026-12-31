// Turns what the speech model wrote ("Конь f3.", "Queen takes f7", "Castle King Side") into a legal move.
// Only legal moves of the current position are ever returned.
import type { Chess } from 'chessops/chess';
import type { NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare, squareFile, squareRank } from 'chessops/util';
import { CAPTURE, CASTLE, clean, command, FILES, FILLER, LONG, picked, PIECES, RANKS, SHORT, WEAK, type Command } from './words.ts';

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
  /** `more`: only half of a move so far ("knight", "e2") */
  | { kind: 'none'; more?: boolean };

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
    const role = PIECES.get(w)?.role, prev = out[out.length - 1], next = parts[i + 1] ?? '';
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
      for (const [name, { role: r }] of PIECES) {
        if (name.length < 4) continue;
        const d = distance(w, name);
        if (d < bestD && d <= Math.max(1, Math.floor(w.length / 3))) { bestD = d; best = r; }
      }
      if (best) out.push({ t: 'piece', role: best, sure: false });
    }
  });
  return out;
}

/** Nothing but chess words in it. */
const known = (s: string) => (s.match(/\p{L}+|\d+/gu) ?? []).every((w) => PIECES.has(w) || FILES.has(w) || CAPTURE.has(w) || FILLER.has(w)) && /\p{L}|\d/u.test(s);

/** An unknown long word right before the square. */
const strange = (s: string) => {
  const w = s.match(/\p{L}+|\d/gu) ?? [], i = w.findLastIndex((x, k) => (FILES.has(x) || WEAK.has(x)) && RANKS.has(w[k + 1] ?? ''));
  let k = i - 1;
  while (k >= 0 && /^(to|on|the|на|в)$/.test(w[k]!)) k--;
  const x = w[k] ?? '';
  return x.length > 3 && ![PIECES, FILES, WEAK, RANKS, CAPTURE, FILLER].some((t) => t.has(x));
};

interface Ref { file?: number; rank?: number }
const fits = (s: Square, r: Ref) => (r.file === undefined || squareFile(s) === r.file) && (r.rank === undefined || squareRank(s) === r.rank);

/** Files that sound alike, in Russian or English. */
const ALIKE = ['bdgec', 'dbegc', 'gdbceh', 'ebdgcah', 'cegdb', 'ahe', 'haeg', 'fc'];
const alike = (f: number) => {
  const name = 'abcdefgh'[f]!;
  return [...(ALIKE.find((g) => g[0] === name) ?? '')].slice(1).map((c) => 'abcdefgh'.indexOf(c));
};

/** "Castle short", but not "castle e1": that is a rook. */
const castling = (s: string) => /^(o o|о о|0 0)$/.test(s) || (CASTLE.test(s) && (LONG.test(s) || SHORT.test(s) || !/\bcastles?\b/.test(s) || !square(tokenize(s))));
const square = (t: Token[]) => t.some((q, i) => q.t === 'file' && t[i + 1]?.t === 'rank');

/** A piece is named, but no square yet: "knight", "knight of…" */
export const unfinished = (text: string) => { const s = clean(text), t = tokenize(s); return !castling(s) && t.some((q) => q.t === 'piece' && q.sure) && !t.some((q) => q.t === 'rank'); };

export function parseSpeech(text: string, pos: Chess, asking = false): Heard {
  const s = clean(text);
  if (!s) return { kind: 'none' };
  const name = command(s, asking);
  if (name && (asking || (name !== 'yes' && name !== 'no'))) return { kind: 'command', name };  // "No" may be a lost "Kn…"
  if (name) return { kind: 'none' };
  if (asking) { const index = picked(s); if (index >= 0) return { kind: 'pick', index }; }

  const legal = legalMoves(pos);
  if (castling(s)) {
    const side = LONG.test(s) ? 'q' : SHORT.test(s) ? 'k' : null;
    if (!side && /^castles? ./.test(s) && !legal.some((m) => m.castle)) return { kind: 'none' };  // "Castle Ewan": a rook to e1?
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
  if (!dest && !victim) return { kind: 'none', more: known(s) };  // "knight": the rest has not been said yet
  const from = dest ? refs[refs.indexOf(dest) - 1] : refs[0];
  // "force to f3": some piece was named, but not heard; it is not a pawn move then
  if (!mover && !from && strange(s)) return { kind: 'none' };

  const pick = (o: { dest?: Ref; from?: Ref; role?: Role }) => legal.filter((m) =>
    (!o.role || m.role === o.role)
    && (!o.dest || fits(m.land, o.dest) || (m.castle !== undefined && fits(m.move.to, o.dest) && o.role === 'king'))
    && (!o.from || fits(m.move.from, o.from))
    && (!victim || m.captured === victim)
    && (m.move.promotion === undefined || m.move.promotion === (promo ?? 'queen')));

  // "e4" alone is a pawn move, as in chess notation; "e2 e4" may be any piece
  const role = mover ?? (from && from.file !== undefined && from.rank !== undefined ? undefined : 'pawn');
  const exact = pick({ dest, from, role });
  if (CASTLE.test(s) && dest) exact.push(...legal.filter((m) => m.castle && fits(m.land, dest)));  // "castle g1": the rook or castling
  if (exact.length) return decide(exact, []);

  // "e2" with a piece of ours on it: the first half of "e2 e4"
  if (dest && !mover && !from && pos.board[pos.turn].has((dest.rank! * 8 + dest.file!) as Square)) return { kind: 'none', more: true };

  const guesses = [
    ...(from ? pick({ dest, role }) : []),
    ...(!mover || !moverSure ? pick({ dest, from }) : []),
    ...(dest ? alike(dest.file!).flatMap((file) => pick({ dest: { file, rank: dest.rank }, from, role })) : []),
  ];
  return decide([], guesses);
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
