import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { describe, expect, it } from 'vitest';
import { evidence, foreign, scrap, tidy, unclear, understand } from '../src/match';
import { parseSpeech, uci } from '../src/parse';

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

describe('every name of a piece', () => {
  const ROOKS = '4k3/8/8/8/8/2p5/4B3/R3K1N1 w Q - 0 1', TAKE = 'rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3', QUEEN = '4k3/8/8/8/8/8/8/3QK3 w - - 0 1';
  it.each([
    ['Лошадь эф три', START, 'g1f3'], ['Лошадью на f3', START, 'g1f3'], ['Лошадка С3', START, 'b1c3'], ['Хожу конём на F3', START, 'g1f3'], ['Поставь коня на С3', START, 'b1c3'], ['Конь HF3', START, 'g1f3'], ['Пешечка Д4', START, 'd2d4'], ['Солдат е4', START, 'e2e4'],
    ['Тура д1', ROOKS, 'a1d1'], ['Турой на d1', ROOKS, 'a1d1'], ['Башня д1', ROOKS, 'a1d1'], ['Офицер д3', ROOKS, 'e2d3'], ['Дама d4', QUEEN, 'd1d4'], ['Дамка Д4', QUEEN, 'd1d4'], ['Королевой на d4', QUEEN, 'd1d4'], ['Ферзём на d4', QUEEN, 'd1d4'],
    ['Лошадь ест пешку', TAKE, 'f3e5'], ['Конь съедает пешку', TAKE, 'f3e5'], ['Конь рубит е5', TAKE, 'f3e5'], ['a8 дама', PROMO, 'a7a8'], ['а8 лошадь', PROMO, 'a7a8=knight'],
    ['Horse to f3', START, 'g1f3'], ['Knight 2F3', START, 'g1f3'], ['Move my knight to f3', START, 'g1f3'], ['Knight foxtrot three', START, 'g1f3'], ['Knight Charlie 3', START, 'b1c3'], ['Echo four', START, 'e2e4'], ['Bravo 3', START, 'b2b3'], ['Soldier e4', START, 'e2e4'], ['Pan to e4', START, 'e2e4'], ['Pond E4', START, 'e2e4'],
    ['Tower d1', ROOKS, 'a1d1'], ['Castle to d1', ROOKS, 'a1d1'], ['Rock d1', ROOKS, 'a1d1'], ['Lady d4', QUEEN, 'd1d4'], ['Horse takes pawn', TAKE, 'f3e5'], ['Knight captures e5', TAKE, 'f3e5'], ['Knight eats the pawn', TAKE, 'f3e5'],
    ['Castle short', CASTLES, 'e1g1'], ['Short castle', CASTLES, 'e1g1'], ['Castle on the king side', CASTLES, 'e1g1'], ['Castle g1', CASTLES, 'e1g1,h1g1'], ['Castle long', CASTLES, 'e1c1'], ['Castling', CASTLES, 'e1c1,e1g1'],
    ['Рокировка в короткую сторону', CASTLES, 'e1g1'], ['Рокировка на ферзевый фланг', CASTLES, 'e1c1'], ['Рокируюсь', CASTLES, 'e1c1,e1g1'], ['Маленькая рокировка', CASTLES, 'e1g1'],
  ])('%s', (text, fen, want) => expect(say(text, fen)).toBe(want));
});

describe('commands in many words', () => {
  it.each([
    ['Смени язык', '/lang'], ['Поменяй язык', '/lang'], ['Другой язык', '/lang'], ['Поставь английский язык', '/lang-en'], ['Выбери английский', '/lang-en'], ['Переключись на английский', '/lang-en'], ['Давай на английском', '/lang-en'], ['Говори по-английски', '/lang-en'], ['С английского на русский', '/lang-ru'], ['Русский', '/lang-ru'],
    ['Change language', '/lang'], ['Switch to Russian.', '/lang-ru'], ['Set the language to English', '/lang-en'], ['Russian, please.', '/lang-ru'], ['Speak English', '/lang-en'],
    ['Отмени ход', '/undo'], ['Верни последний ход', '/undo'], ['Верни ход назад', '/undo'], ['Я передумал', '/undo'], ['Undo that', '/undo'], ['Take that move back', '/undo'], ['Go back one move', '/undo'],
    ['Давай заново', '/new'], ['Начни сначала', '/new'], ['Сыграем ещё раз', '/new'], ['Новую партию', '/new'], ['Start a new game', '/new'], ['Play again', '/new'], ['Another game', '/new'],
    ['Поставь сложный уровень', '/hard'], ['Лёгкий уровень', '/easy'], ['Hard mode', '/hard'], ['Set difficulty too easy', '/easy'], ['Make it harder', '/harder'],
    ['Смени доску', '/board'], ['Деревянная доска', '/board-wood'], ['Верни зелёную доску', '/board-sage'], ['Blue board', '/board-blue'], ['Change the board', '/board'], ['Поверни доску', '/flip'], ['Turn the board around', '/flip'],
    ['Второй вариант', '#1'], ['The first one', '#0'], ['Номер три', '#2'], ['Отмена', '/no'], ['Okay', '/yes'],
  ])('%s', (text, want) => expect(say(text)).toBe(want));
  it.each(['Сначала', 'Ещё раз', 'Сложно', 'Easy', 'Hard', 'Do you speak English?', 'What language is this?', 'Какой красивый язык', 'One more game after this', 'Ещё одна партия после этой', 'Good game', 'Красивая доска', 'I love this board', 'Это была ошибка', 'Вид'])('is not a command: %s', (text) => { const h = parseSpeech(text, at(START)); expect(h.kind).not.toBe('command'); });
});

describe('a phrase in the other language', () => {
  const three = (t: string) => [t, t, t], heard = (r: string[], l: 'en' | 'ru', asking = false) => { const h = foreign(r, at(START), l, asking); return h?.kind === 'move' ? uci(h.move) : h?.kind === 'command' ? '/' + h.name : h?.kind ?? null; };
  it('takes a clear move or command', () => { expect(heard(three('Конь эф три.'), 'ru')).toBe('g1f3'); expect(heard(three('Knight F3.'), 'en')).toBe('g1f3'); expect(heard(three('Смени язык.'), 'ru')).toBe('/lang'); expect(heard(['Поменяй язык на русский.', '', 'Поменяй язык на русский.'], 'ru')).toBe('/lang-ru'); });
  it('leaves anything else alone', () => { for (const t of ['Он боролся.', 'Конь', 'Какая погода', 'Е', '']) expect(heard(three(t), 'ru')).toBe(null); });
  it('takes yes and no only as an answer', () => { expect(heard(three('Да.'), 'ru')).toBe(null); expect(heard(three('Да.'), 'ru', true)).toBe('/yes'); });
  it('is tried only when the phrase is not understood', () => { const u = (r: string, l: 'en' | 'ru') => { const x = understand(three(r), at(START), l); return unclear(x.heard, x.wait, 1.2, l); }; expect(u('Knight f3.', 'en')).toBe(false); expect(u('Knight', 'en')).toBe(false); expect(u('New game.', 'en')).toBe(false); expect(u('For many years.', 'en')).toBe(true); });
});

it('does not trust a lone square in a long phrase', () => {
  const s = (t: string, sec: number, l: 'en' | 'ru' = 'en') => scrap(understand([t, t, t], at(START), l).heard, [t, t, t], sec, l);
  expect(s('F3.', 2)).toBe(true); expect(s('F3.', 1.4)).toBe(false); expect(s('Pawn to F3.', 2)).toBe(false); expect(s('E2, E4.', 2)).toBe(false); expect(s('Knight F3.', 2)).toBe(false);
});

it.each([['Pawn 24.', 'en', 'e2e4'], ['Pawn 23.', 'en', 'e2e3'], ['Knight 2F3', 'en', 'g1f3']] as [string, 'en' | 'ru', string][])('hears "to" in %s', (t, l, want) => { const h = understand([t, t, t], at(START), l).heard; expect(h.kind === 'move' && uci(h.move)).toBe(want); });
it.each([['Pawn to default.', 'd2d4'], ['Pawn to defo.', 'd2d4'], ['Pound to defo.', 'd2d4'], ['Pound to default...', 'd2d4'], ['Defo.', 'd2d4'], ['Default.', 'd2d4'], ['Ponto de Four.', 'd2d4'], ['Punto J4.', 'g2g4'], ['Point d4.', 'd2d4'], ['Pawn day four.', 'd2d4'], ['Pawn safer.', 'c2c4'], ['Knight every.', 'g1f3'], ['Drify.', 'g2g3'], ['Pawn drive free.', 'g2g3'], ['Knight day three.', 'b1a3'], ['Knight to a free.', 'g1f3'], ['Knight we are free.', 'g1f3'], ['Knight sea free.', 'b1c3']])('hears a square in %s', (t, want) => { const h = understand([t, t, t], at(START), 'en'); expect(h.heard.kind === 'move' && uci(h.heard.move)).toBe(want); expect(h.sure).toBe(true); });
it.each(['It is off by default.', 'The default is fine.', 'I use it every day.', 'I do not differ.', 'That was a good point.', 'Safer to wait.', 'Ivan is here.', 'Ditto.', 'Every one of them.', 'He lost a pound.', 'Jeffrey plays well.'])('leaves talk alone: %s', (t) => { expect(understand([t, t, t], at(START), 'en').heard.kind).toBe('none'); });
it.each([['Pawn to a free.', 'en'], ['Пешка 4.', 'ru'], ['Soldier 4.', 'en'], ['Soldier 4.', 'ru'], ['Конь 3.', 'ru']] as [string, 'en' | 'ru'][])('asks when the letter is lost: %s', (t, l) => { expect(understand([t, t, t], at(START), l).heard.kind).toBe('choice'); });

describe('one reading out of four', () => {
  const kind = (r: string[], noise: number) => understand(r, at(START), 'en', false, noise).heard.kind;
  it('is enough for a pawn in a quiet room, not in a loud one', () => { expect(kind(['', 'A3.', '', ''], .03)).toBe('move'); expect(kind(['', 'A3.', '', ''], .09)).toBe('choice'); expect(kind(['', 'A3.', 'A3.', ''], .09)).toBe('move'); expect(kind(['A3.'], .09)).toBe('move'); });
  it('offers the pawns that sound alike', () => { const h = understand(['', 'D3.', '', ''], at(START), 'en', false, .09).heard; expect(h.kind === 'choice' && h.moves.map(uci)).toContain('d2d3'); expect(h.kind === 'choice' && h.moves.length).toBeGreaterThan(1); });
  it('is checked against the words on the screen', () => { expect(kind(evidence(['', 'A3.', '', ''], 'A3', true), .09)).toBe('move'); expect(evidence(['', 'A3.'], 'A3', false)).toEqual(['', 'A3.']); expect(evidence(['', ''], 'A3', true)).toEqual(['A3']); expect(evidence(['A3.', 'A3.', ''], 'H3', true)).toEqual(['A3.', 'A3.', '']); expect(evidence(['A3.'], 'H3', false)).toEqual(['A3.']); });
  it('is not enough in the other language', () => { expect(foreign(['', 'А3.', ''], at(START), 'ru', false, .09)).toBe(null); });
});

describe('what it sounds like', () => {
  const told = (readings: string[], lang: 'en' | 'ru' = 'en', fen = START) => { const h = understand(readings, at(fen), lang).heard; return h.kind === 'move' ? uci(h.move) : h.kind === 'choice' ? '?' + h.moves.map(uci).join(',') : h.kind === 'none' && h.more ? 'half' : h.kind; };
  it.each([
    [['Night f3.'], 'g1f3'], [['Knight F3.', '', ''], 'g1f3'], [['e4.', 'Before.', 'He fought.'], 'e2e4'], [['He fought.', 'He fought.', 'He fought.'], '?e2e4'], [['83.', '83.', '83.'], '?h2h3,a2a3,e2e3'],
    [['Knight age 3.', 'Knight age 3.', 'Now it is free.'], 'g1h3'], [['Deford.', 'D four.', 'D...'], 'd2d4'], [['Knight.', 'Knight.', 'Knight.'], 'half'], [['Knight at three.', 'Knight at three.', 'Knight at three.'], '?g1h3,g1f3,b1a3'], [['Knight.', 'Knight.', 'Neither.'], 'half'], [['Knight of.', 'Knight of the.', 'Knight.'], 'half'], [['E2.', 'E2.', 'E2.'], 'half'], [['Queen h5.', 'Queen h5.', 'Queen h5.'], 'illegal'],
  ])('en %s', (r, want) => expect(told(r)).toBe(want));
  it.each([
    [['Конь f3.'], 'g1f3'], [['Конь Ц3.', 'Конь СH3.', 'Конь ТС-3.'], 'b1c3'], [['Е4.', 'Эд четыре.', 'Эджи тыры.'], 'e2e4'], [['CH3.', 'С3.', 'CH3.'], 'c2c3'], [['Конь.'], 'half'],
  ])('ru %s', (r, want) => expect(told(r, 'ru')).toBe(want));
  it.each(['Let me think.', 'Okay.', 'Oh no.', 'Hello, how are you?', 'What should I play here?', 'Really?', 'Thank you.', 'She said she would be there.', 'Wow.'])('leaves talk alone: %s', (s) => expect(told([s, s, s])).toBe('none'));
  it.each(['Дай подумать.', 'Ладно.', 'Так.', 'Ой, нет.', 'Очень круто.', 'Спасибо.', 'Привет, как дела?', 'Ого!'])('leaves talk alone: %s', (s) => expect(told([s, s, s], 'ru')).toBe('none'));
  it.each([[['Смыны язык.', 'Смены язык.'], 'ru', 'lang'], [['Вырны последний ход.'], 'ru', 'undo'], [['Нашли сначала.'], 'ru', 'new'], [['Pray again.', 'Clay again.'], 'en', 'new'], [['Undo my last mood.'], 'en', 'undo'], [['Smile Yazek Narutski.'], 'en', 'lang-ru'], [['Smini is ignoruski.'], 'en', 'lang-ru'], [['Russik Yusuk.'], 'en', 'lang-ru'], [['Спик English.'], 'ru', 'lang-en']] as [string[], 'en' | 'ru', string][])('hears the command in %s', (r, lang, want) => { const h = understand(r, at(START), lang).heard; expect(h.kind === 'command' && h.name).toBe(want); });
  it('does not take a named piece for a pawn', () => { expect(told(['Force to F3.', 'Forced to F3.', 'Force to F3.'])).toBe('g1f3'); expect(told(['Дама d4.', 'Дама d4.', 'Дама d4.'], 'ru')).toBe('illegal'); });
  it.each([['Night F3...', 'en', 'Knight f3'], ['Pan', 'en', 'Pawn'], ['Porn to E4', 'en', 'Pawn e4'], ['Rock', 'en', 'Rook'], ['Horse f3', 'en', 'Horse f3'], ['Дамой на', 'ru', 'Дама на'], ['Лошадь эф три', 'ru', 'Лошадь f3'], ['Е2, ей', 'ru', 'e2, ей'], ['Night takes', 'en', 'Knight takes'], ['Night', 'en', 'Knight'], ['Before.', 'en', 'b4'], ['Конь эф три', 'ru', 'Конь f3'], ['Hello', 'en', 'Hello']] as const)('shows %s as %s: %s', (s, lang, want) => expect(tidy(s, at(START), lang)).toBe(want));
});
