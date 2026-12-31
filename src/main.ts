import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { Chessground } from 'chessground';
import type { Key } from 'chessground/types';
import { Chess, normalizeMove } from 'chessops/chess';
import { chessgroundDests } from 'chessops/compat';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import type { NormalMove, Role } from 'chessops/types';
import { makeSquare, parseSquare, parseUci } from 'chessops/util';
import { Engine, type Level } from './engine';
import { playSound, wakeSound } from './sound';
import { evidence, foreign, scrap, tidy, unclear, understand } from './match';
import { legalMoves, type Heard, type Legal } from './parse';
import { TEXT } from './text';
import { modelIsHere, Voice } from './voice';
import type { Board, Lang } from './words';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
interface TelegramApp { ready(): void; expand(): void; setHeaderColor?(c: string): void; setBackgroundColor?(c: string): void; disableVerticalSwipes?(): void; isVersionAtLeast?(v: string): boolean; HapticFeedback?: { impactOccurred(s: string): void; notificationOccurred(s: string): void }; initDataUnsafe?: { user?: { language_code?: string } } }
let tg: TelegramApp | undefined;

interface Ply { fen: string; san: string; move: NormalMove; voice: boolean; mine: boolean }
const save = (k: string, v: string) => { try { localStorage.setItem('say-chess-' + k, v); } catch { /* private mode */ } };
const load = (k: string) => { try { return localStorage.getItem('say-chess-' + k); } catch { return null; } };

let lang: Lang = (load('lang') as Lang) ?? (/^(ru|uk|be|kk)/.test(navigator.language) ? 'ru' : 'en');
let level: Level = (load('level') as Level) ?? 'easy';
const BOARDS: Board[] = ['sage', 'wood', 'blue', 'gray'], LEVELS: Level[] = ['easy', 'medium', 'hard'];
let board: Board = BOARDS.find((b) => b === load('board')) ?? 'sage';
let t = TEXT[lang];
let pos = Chess.default();
let plies: Ply[] = [];
let thinking = false, turnId = 0, over = '';
let choices: Legal[] = [], guess = false;
let heard = '', live = false, note = '', warn = false;
let knocked = 0, progress = 0, haveModel = false, settle: ReturnType<typeof setTimeout> | undefined;

const engine = new Engine();
const FIGURE: Record<string, string> = { N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔' };
const pretty = (san: string) => san.replace(/[NBRQK]/g, (c) => FIGURE[c]! + '\uFE0E');

const ground = Chessground($('board'), {
  movable: { free: false, color: 'white', showDests: true, events: { after: (from, to) => byHand(from, to) } },
  animation: { duration: 220 }, highlight: { lastMove: true, check: true }, draggable: { showGhost: true }, premovable: { enabled: false }, drawable: { enabled: false, autoShapes: [] },
});

const voice = new Voice({
  onState(s) { if (s === 'listening' && !heard) { note = ''; } render(); void s; },
  onProgress(p) { progress = p; $('mic').style.setProperty('--p', String(p)); label(); },
  onLevel(l) { $('mic').style.setProperty('--l', l.toFixed(2)); },
  onText: onWords,
  onPhrase,
  onError(kind, detail) { console.warn(kind, detail); say(heard, { mic: t.noMic, load: t.noLoad, asr: t.noAsr }[kind], true); },
}, lang);

function say(text: string, message = '', bad = false, isLive = false) { heard = text; note = message; warn = bad; live = isLive; render(); }
const myTurn = () => pos.turn === 'white' && !thinking && !over;

/** Words of the phrase so far: only shown. */
function onWords(text: string) {
  clearTimeout(settle);
  heard = myTurn() ? tidy(text, pos, lang) : text; live = true; warn = false; if (!choices.length) note = '';
  $('heard').textContent = heard; $('heard').className = 'live'; $('note').textContent = note; $('note').className = '';
}

let own: [string[], string, boolean] | null = null;  // what was heard in the language of the game, while the other one is tried
/** The player has paused: play the move, ask, or wait for the rest of the phrase. */
function onPhrase(readings: string[], shown: string, stage: 'early' | 'first' | 'all' | 'other') {
  if (stage === 'other') {
    const other: Lang = lang === 'en' ? 'ru' : 'en', f = foreign(readings, pos, other, choices.length > 0, voice.stats.noise);
    if (f && f.kind !== 'none' && (myTurn() || f.kind === 'command') && !(own?.[2] && f.kind === 'move' && f.move.role === 'pawn')) { clearTimeout(settle); return act(f, readings.find((r) => r) ?? '', other); }
    if (!own) return;
    [readings, shown] = own;
  }
  const faint = !readings.some((r) => r), said = evidence(readings, shown, stage === 'all' || stage === 'other'), text = said.find((r) => r) ?? '';
  if (text) clearTimeout(settle);
  const { heard: h, sure, wait } = understand(said, pos, lang, choices.length > 0, voice.stats.noise);
  const { audio } = voice.stats, part = scrap(h, said, audio, lang);
  if (stage === 'all' ? faint || part || unclear(h, wait, audio, lang) : stage === 'first' && part && sure && !faint) { own = [readings, shown, part]; return voice.other(); }
  if (!myTurn() && h.kind !== 'command') return stage === 'early' ? undefined : voice.listen();
  if (stage === 'early' && (h.kind === 'command' || h.kind === 'pick')) return;  // short words may be the beginning of a move
  if ((!sure || faint || part) && (stage === 'early' || stage === 'first')) return stage === 'first' ? voice.more() : undefined;
  if (h.kind === 'none') {
    if (!text) { if (!choices.length && performance.now() - knocked > 2000) say(live ? '' : heard, t.again); return; }
    onWords(text);
    if (!h.more) voice.listen();  // not about chess: the next phrase starts afresh
    settle = setTimeout(() => { if (voice.state === 'listening') { say('', myTurn() ? t.your : note); if (h.more) voice.listen(); } }, 2500);
    return;
  }
  clearTimeout(settle);
  if (wait) { onWords(text); settle = setTimeout(() => { if (voice.state === 'listening' && myTurn()) act(h, text); }, 1000); return; }
  act(h, text);
}

function act(h: Exclude<Heard, { kind: 'none' }>, text: string, by: Lang = lang) {
  const asking = choices.length > 0;
  voice.listen();
  if (h.kind === 'command') {
    if (h.name === 'undo') return undo();
    if (h.name === 'new') return newGame();
    if (h.name === 'flip') { ground.toggleOrientation(); return render(); }
    if (h.name === 'lang' || h.name === 'lang-en' || h.name === 'lang-ru') { choices = []; setLang(h.name === 'lang-en' ? 'en' : h.name === 'lang-ru' ? 'ru' : lang === 'en' ? 'ru' : 'en'); return say('', t.inLang); }
    if (h.name === 'board' || h.name.startsWith('board-')) { setBoard(BOARDS.find((b) => h.name === 'board-' + b)); return say('', over || (myTurn() ? t.your : t.think)); }
    if (h.name === 'easier' || h.name === 'harder' || LEVELS.includes(h.name as Level)) {
      setLevel(h.name === 'easier' || h.name === 'harder' ? LEVELS[Math.max(0, Math.min(2, LEVELS.indexOf(level) + (h.name === 'harder' ? 1 : -1)))]! : h.name as Level);
      return say(t[level], over || (myTurn() ? t.your : t.think));
    }
    if (h.name === 'yes' && choices.length === 1) return play(choices[0]!, true);
    if (h.name === 'yes' && choices.length) return say(heard, t.which);
    if (h.name === 'no' && asking) choices = [];
    return say('', myTurn() ? t.your : t.think);
  }
  if (h.kind === 'pick') { const m = choices[h.index]; return m ? play(m, true) : render(); }
  if (h.kind === 'move') { voice.keep(h.move.role !== 'pawn', by); return play(h.move, true); }
  if (h.kind === 'choice') { choices = h.moves; guess = h.guess; return say(tidy(text, pos, lang), h.moves.length === 1 ? t.mean : t.which); }
  choices = []; say(tidy(text, pos, lang), t.illegal, true); tg?.HapticFeedback?.notificationOccurred('error');
}

function byHand(from: Key, to: Key) {
  const f = parseSquare(from)!, target = parseSquare(to)!;
  const found = legalMoves(pos).filter((m) => m.move.from === f && (m.land === target || m.move.to === target));
  if (!found.length) return render();
  if (found.length === 1) return play(found[0]!, false);
  $('promo').replaceChildren(...found.map((m) => { const b = document.createElement('button'); b.textContent = { queen: '♕', knight: '♘', rook: '♖', bishop: '♗' }[m.move.promotion as string]! + '\uFE0E'; b.setAttribute('aria-label', m.move.promotion as string); b.onclick = () => { $('promo').hidden = true; play(m, false); }; return b; }));
  $('promo').hidden = false;
}

function play(m: Legal, byVoice: boolean) {
  if (!myTurn()) return;
  clearTimeout(settle);
  const san = apply(m.move, byVoice, true);
  tg?.HapticFeedback?.impactOccurred('medium');
  say(pretty(san), over || t.think);
  if (!over) void reply();
}

function apply(move: NormalMove, byVoice: boolean, mine: boolean): string {
  const san = makeSan(pos, move);
  plies.push({ fen: makeFen(pos.toSetup()), san, move, voice: byVoice, mine });
  pos.play(move);
  choices = [];
  const o = pos.outcome();
  over = pos.isCheckmate() ? (mine ? t.win : t.lose) : o || repeated() || pos.halfmoves >= 100 ? t.draw : '';
  knock(san, mine);
  return san;
}
function repeated() { const key = (f: string) => f.split(' ').slice(0, 4).join(' '), now = key(makeFen(pos.toSetup())); return plies.filter((p) => key(p.fen) === now).length >= 2; }

async function reply() {
  const id = ++turnId, started = performance.now();
  thinking = true; render();
  try {
    const best = parseUci(await engine.bestMove(makeFen(pos.toSetup()), level));
    await new Promise((r) => setTimeout(r, Math.max(0, 500 - (performance.now() - started))));
    if (id !== turnId || !best) return;
    const san = apply(normalizeMove(pos, best) as NormalMove, false, false);
    thinking = false;
    say(pretty(san), over || (pos.isCheck() ? `${t.check} ${t.your}` : t.your));
  } catch (e) { if (id === turnId) { console.warn(e); thinking = false; say('', t.noEngine, true); } }
}

function undo() {
  if (!plies.length) return;
  clearTimeout(settle);
  turnId++; thinking = false; over = ''; choices = [];
  do { pos = Chess.fromSetup(parseFen(plies.pop()!.fen).unwrap()).unwrap(); } while (plies.length && pos.turn !== 'white');
  say('', t.your);
}
function newGame() { clearTimeout(settle); turnId++; thinking = false; over = ''; choices = []; plies = []; pos = Chess.default(); say(t.hello, t.try); }

/** The microphone hears these too: they are too short to be taken for speech (checked with the recordings). */
function knock(san: string, mine: boolean) {
  knocked = performance.now();
  playSound(san.includes('+') ? 'check' : san.includes('x') ? 'capture' : san.startsWith('O') ? 'castle' : mine ? 'move' : 'move2');
  if (over) playSound('end', 0.28);
}

function label() {
  const s = voice.state;
  $('miclabel').textContent = s === 'loading' ? (progress >= 1 ? t.starting : t.loading(Math.floor(progress * 100))) : s === 'listening' ? t.on : s === 'ready' || haveModel ? t.tap : t.getVoice;
}

function render() {
  const last = plies[plies.length - 1];
  ground.set({
    fen: makeFen(pos.toSetup()), turnColor: pos.turn, check: pos.isCheck() ? pos.turn : false,
    lastMove: last ? [makeSquare(last.move.from), makeSquare(last.move.to)] : [],
    movable: { color: myTurn() ? 'white' : undefined, dests: myTurn() ? chessgroundDests(pos) : new Map() },
  });
  ground.setAutoShapes(choices.map((m) => ({ orig: makeSquare(m.move.from), dest: makeSquare(m.land), brush: 'green' })));
  $('heard').textContent = heard; $('heard').className = live ? 'live' : '';
  $('note').textContent = note; $('note').className = warn ? 'warn' : '';
  const chips = choices.map((m, i) => chip(guess && choices.length === 1 ? `${t.yes}, ${pretty(makeSan(pos, m.move))}` : `${choices.length > 1 ? i + 1 + '. ' : ''}${long(m)}`, '', () => play(m, true)));
  if (choices.length && guess) chips.push(chip(t.no, 'no', () => { choices = []; say('', t.your); }));
  $('choices').replaceChildren(...chips);
  $('mic').dataset.s = voice.state; $('mic').setAttribute('aria-label', voice.state === 'listening' ? t.on : t.tap); $('mic').setAttribute('aria-pressed', String(voice.state === 'listening'));
  $<HTMLButtonElement>('undo').disabled = !plies.length;
  $('moves').replaceChildren(...Array.from({ length: Math.ceil(plies.length / 2) }, (_, i) => {
    const li = document.createElement('li'), n = document.createElement('b'); n.textContent = `${i + 1}. `; li.append(n);
    for (const p of plies.slice(i * 2, i * 2 + 2)) { const s = document.createElement('span'); s.textContent = pretty(p.san) + ' '; if (p.voice) s.className = 'v'; li.append(s); }
    return li;
  }));
  $('moves').scrollTo({ left: 1e6, top: 1e6 });
  const mine = plies.filter((p) => p.mine), spoken = mine.filter((p) => p.voice).length;
  $('foot').textContent = over && spoken ? t.byVoice(spoken, mine.length) : t.foot;
  label();
}
const long = (m: Legal) => m.castle ? (m.castle === 'k' ? 'O-O' : 'O-O-O') : `${m.role === 'pawn' ? '' : pretty({ knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' }[m.role as Exclude<Role, 'pawn'>])}${makeSquare(m.move.from)}–${makeSquare(m.land)}`;
function chip(text: string, cls: string, go: () => void) { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = go; return b; }

function words() {
  t = TEXT[lang]; document.documentElement.lang = lang; voice.lang = lang;
  for (const b of $('level').querySelectorAll('button')) { b.textContent = t[b.dataset.v as Level]; b.setAttribute('aria-pressed', String(b.dataset.v === level)); }
  for (const b of $('lang').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === lang));
  $('undo').setAttribute('aria-label', t.undo); $('undo').title = t.undo; $('new').setAttribute('aria-label', t.fresh); $('new').title = t.fresh; $('skin').setAttribute('aria-label', t.board); $('skin').title = t.board;
  if (!plies.length) say(t.hello, t.try); else say('', over || t.your);
  if (voice.state === 'listening') voice.listen();
}

$('mic').onclick = async () => {
  if (voice.state === 'listening') return voice.stop();
  if (voice.state === 'loading') return;
  try { if (voice.state === 'off') { await voice.load(); haveModel = true; if (!navigator.userActivation?.isActive) return render(); } await voice.start(); } catch { /* shown by onError */ }
};
$('undo').onclick = undo; $('new').onclick = newGame;
function setLang(v: Lang) { lang = v; save('lang', v); words(); }
function setLevel(v: Level) { level = v; save('level', v); words(); }
/** Without a name: the next one. */
function setBoard(v: Board = BOARDS[(BOARDS.indexOf(board) + 1) % BOARDS.length]!) { board = v; save('board', v); document.documentElement.dataset.board = v; }
$('lang').onclick = (e) => { const v = (e.target as HTMLElement).dataset.v as Lang; if (v) setLang(v); };
$('level').onclick = (e) => { const v = (e.target as HTMLElement).dataset.v as Level; if (v) setLevel(v); };
$('skin').onclick = () => setBoard();
for (const e of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(e, wakeSound, { capture: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) voice.stop(); });
window.addEventListener('resize', () => ground.redrawAll());
window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); $('mic').click(); } });

setBoard(board);
words();
void modelIsHere().then((yes) => { haveModel = yes; label(); if (yes) void voice.load().catch(() => {}); });

if (/tgWebApp/.test(location.hash)) {
  const s = document.createElement('script');
  s.src = 'https://telegram.org/js/telegram-web-app.js';
  s.onload = () => {
    tg = (window as unknown as { Telegram?: { WebApp?: TelegramApp } }).Telegram?.WebApp;
    if (!tg) return;
    tg.ready(); tg.expand();
    if (tg.isVersionAtLeast?.('6.1')) { tg.setHeaderColor?.('#14181a'); tg.setBackgroundColor?.('#14181a'); }
    if (tg.isVersionAtLeast?.('7.7')) tg.disableVerticalSwipes?.();
    const code = tg.initDataUnsafe?.user?.language_code;
    if (code && !load('lang')) { lang = /^(ru|uk|be|kk)/.test(code) ? 'ru' : 'en'; words(); }
    ground.redrawAll();
  };
  document.head.append(s);
}

if (import.meta.env.DEV) Object.assign(window, { sayChess: { voice, engine, playSound, wakeSound, state: () => ({ fen: makeFen(pos.toSetup()), sans: plies.map((p) => p.san), heard, note, choices: choices.length, thinking, over }), listen: () => voice.listen(), set: (fen: string) => { newGame(); pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap(); say('', t.your); } } });
