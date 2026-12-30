import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { describe, expect, it } from 'vitest';
import { parseHeard, parseSpeech, uci } from '../src/parse';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const at = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
const say = (text: string, fen = START) => {
  const h = parseSpeech(text, at(fen), true);
  if (h.kind === 'move') return uci(h.move) + (h.move.move.promotion && h.move.move.promotion !== 'queen' ? '=' + h.move.move.promotion : '');
  if (h.kind === 'choice') return (h.guess ? '?' : '') + h.moves.map(uci).sort().join(',');
  if (h.kind === 'command') return '/' + h.name;
  if (h.kind === 'pick') return '#' + h.index;
  return h.kind;
};
const CASTLES = 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1';
const OPEN = '3r2k1/5ppp/8/3n1b2/4P3/2N2N2/5PPP/R4RK1 w - - 0 1';
const PROMO = '8/P6k/8/8/8/8/7K/8 w - - 0 1';

describe('texts TinyASR really wrote', () => {
  it.each([
    ['Конь f3.', START, 'g1f3'], ['Конь на f3.', START, 'g1f3'], ['Е2, ей четыре.', START, 'e2e4'], ['Пешка ей четыре.', START, 'e2e4'],
    ['Д4.', START, 'd2d4'], ['Knight f3.', START, 'g1f3'], ['E4.', START, 'e2e4'],
    ['Короткая рокировка.', CASTLES, 'e1g1'], ['Длинная рокировка.', CASTLES, 'e1c1'], ['Castle King Side.', CASTLES, 'e1g1'], ['Castle kingside.', CASTLES, 'e1g1'],
    ['Конь бьёт Д5, шаг.', OPEN, 'c3d5'], ['Плодья 1D1.', OPEN, 'a1d1,f1d1'], ['Rook 1 to d1.', OPEN, 'a1d1,f1d1'],
    ['Слон С4.', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f1c4'],
    ['Слон Б5.', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f1b5'],
    ['Ферзь H5.', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1h5'],
    ['Ферзь бьёт и f7.', 'rnbqkb1r/pppp1ppp/5n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4', 'h5f7'],
    ['Queen takes f7.', 'rnbqkb1r/pppp1ppp/5n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4', 'h5f7'],
  ])('%s', (text, fen, want) => expect(say(text, fen)).toBe(want));
});

describe('ways to say a move', () => {
  it.each([
    ['e2 e4', START, 'e2e4'], ['e2e4', START, 'e2e4'], ['e2 to e4', START, 'e2e4'], ['e to e four', START, 'e2e4'], ['эфтри', START, 'f2f3'], ['before', START, 'b2b4'],
    ['Конь b1 c3', START, 'b1c3'], ['Ладья a d1', OPEN, 'a1d1'], ['Rook a1 to d1', OPEN, 'a1d1'], ['Knight takes knight', OPEN, 'c3d5'], ['Конь берёт коня', OPEN, 'c3d5'],
    ['e takes d5', OPEN, 'e4d5'], ['e4 бьёт d5', OPEN, 'e4d5'], ['Пешка бьёт слона', OPEN, 'e4f5'], ['король g1', CASTLES, 'e1g1'], ['рокировка', CASTLES, 'e1c1,e1g1'],
    ['a8', PROMO, 'a7a8'], ['a8 queen', PROMO, 'a7a8'], ['a8 конь', PROMO, 'a7a8=knight'], ['Пешка а8, ладья', PROMO, 'a7a8=rook'],
  ])('%s', (text, fen, want) => expect(say(text, fen)).toBe(want));
});

describe('never plays what is not legal or not said', () => {
  it.each([
    ['Конь', START, 'none'], ['Конь f', START, 'none'], ['Привет, как дела?', START, 'none'], ['Hello, how are you?', START, 'none'], ['', START, 'none'],
    ['Ферзь h5', START, 'illegal'], ['e5', START, 'illegal'], ['короткая рокировка', START, 'illegal'], ['e2', START, 'none'],
    ['Конь b3', START, '?'], ['Knight takes the king', START, 'illegal'],
  ])('%s', (text, fen, want) => { const got = say(text, fen); if (want === '?') expect(got.startsWith('?') || got === 'illegal').toBe(true); else expect(got).toBe(want); });
  it('asks when two pieces can go there', () => expect(say('Ладья d1', OPEN)).toBe('a1d1,f1d1'));
  it('asks before a guess', () => expect(say('Слон d4', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')).toBe('?f1c4'));
});

describe('commands', () => {
  it.each([['Назад.', '/undo'], ['Take back.', '/undo'], ['Новая игра!', '/new'], ['Да.', '/yes'], ['Yes', '/yes'], ['Нет', '/no'], ['Второй', '#1'], ['One.', '#0']])('%s', (t, want) => expect(say(t)).toBe(want));
});

describe('two readings of one phrase', () => {
  const two = (full: string, live: string, fen = START) => { const h = parseHeard(full, live, at(fen)).heard; return h.kind === 'move' ? uci(h.move) : h.kind === 'choice' ? '?' + h.moves.map(uci).join(',') : h.kind; };
  it.each([
    ['Конь f3.', 'Конь f3.', 'g1f3'], ['F3.', 'Конь f3.', 'g1f3'], ['Конь З3.', 'Конь С3.', 'b1c3'], ['E4.', '', 'e2e4'], ['', 'e4', 'e2e4'],
    ['E2 to e4.', 'E22E4...', 'e2e4'], ['D4.', 'E4.', '?d2d4,e2e4'], ['F4.', 'Конь f4.', 'illegal'], ['F3.', 'Конь...', '?f2f3'], ['', 'Ко...', 'none'],
  ])('%s / %s', (a, b, want) => expect(two(a, b)).toBe(want));
});
