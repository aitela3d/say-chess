// What players call the pieces, the squares and the commands, in English and Russian.
import type { Role } from 'chessops/types';

export type Lang = 'en' | 'ru';
const words = (s: string) => s.split(' ');
/** Lower case, no punctuation, "ё" as "е". */
export function clean(text: string): string {
  return mend(text.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\- ]+/gu, ' ').replace(/(fox|фокс)[ -](trot|трот)(?=[ \d]|$)/g, '$1$2').replace(/\s+/g, ' ')
    .replace(/(\p{L}{3,} )2 ?(?=[a-h] ?[1-8]( |$))/gu, '$1to ')  // "Knight 2F3"
    .replace(/([a-z]{3,} )2([1-8])(?= |$)/g, '$1to e$2').trim());  // "Pawn 24" is "pawn to e four"
}

/** Every name of a piece: how it is written, then its forms and what a general speech model writes instead of it. The first name is the usual one. */
const PIECE: Record<Lang, Record<Role, [title: string, forms: string][]>> = {
  en: {
    knight: [['Knight', 'knight knights night nights nite n'], ['Horse', 'horse horses horsey horsie hoarse']],
    bishop: [['Bishop', 'bishop bishops']],
    rook: [['Rook', 'rook rooks brook brooks rock ruk r'], ['Tower', 'tower towers'], ['Castle', 'castle castles']],
    queen: [['Queen', 'queen queens quinn quin q'], ['Lady', 'lady ladies']],
    king: [['King', 'king kings k']],
    pawn: [['Pawn', 'pawn pawns pan pans pon pond ponds porn prawn prawns spawn paun pound pounds pun puns punt pung'], ['Soldier', 'soldier soldiers']],
  },
  ru: {
    knight: [['Конь', 'конь коня конем коню кони кон'], ['Лошадь', 'лошадь лошади лошадью'], ['Лошадка', 'лошадка лошадку лошадкой лошадки'], ['Скакун', 'скакун скакуна скакуном']],
    bishop: [['Слон', 'слон слона слоном слону слоны'], ['Офицер', 'офицер офицера офицером офицеру']],
    rook: [['Ладья', 'ладья ладью ладьей ладьи ладье ладя лодья лодью'], ['Тура', 'тура туру турой туры'], ['Башня', 'башня башню башней башни']],
    queen: [['Ферзь', 'ферзь ферзя ферзем ферзю ферзи ферз ферс ферсь'], ['Дама', 'дама даму дамой дамы'], ['Дамка', 'дамка дамку дамкой дамки'], ['Королева', 'королева королеву королевой королевы']],
    king: [['Король', 'король короля королем королю']],
    pawn: [['Пешка', 'пешка пешку пешкой пешке пешки пешко пешком пэшка пэшку пэшкой'], ['Пешечка', 'пешечка пешечку пешечкой'], ['Солдат', 'солдат солдата солдатом'], ['Солдатик', 'солдатик солдатика солдатиком']],
  },
};
export interface Named { role: Role; title: string; lang: Lang }
export const PIECES = new Map<string, Named>();
for (const lang of ['en', 'ru'] as Lang[]) for (const role of Object.keys(PIECE[lang]) as Role[]) for (const [title, forms] of PIECE[lang][role]) for (const w of words(forms)) PIECES.set(w, { role, title, lang });

const any = (o: Record<string, string>) => words(Object.values(o).join(' ')).join('|');
const pairs = (o: Record<string, string>) => new Map(Object.entries(o).flatMap(([k, v]) => words(v).map((w) => [w, k] as const)));
/** A square that the model has written as one everyday word: "pawn to d4" -> "Pawn to default". */
const RUN = {
  d4: 'defo defoe default defaults deford defor defore defour deforre differ divor divore', d2: 'dido ditto depot deepo deto dayto ditu', d3: 'defree defrey defresh devri', d5: 'define', c4: 'safer', f3: 'every efri ephraim aifri',
  f4: 'eiffel effort ahefour ahef4', g3: 'jeffrey jefri jifree drify drifree driefree', g2: 'jetu jeto', e2: 'edewe edwa', e1: 'ivan ayon eyon', e4: 'evil',
};
/** What is left of a file's name between the piece and the rank: "pawn day four", "knight sea three". */
const BLUR = { a: 'lay hay', b: 'by', c: 'sea see say save', d: 'de day die they', e: 'me', g: 'jay je jail drive', h: 'age lage lag laged lagged' };
const FIVE = 'fine fire file fame';
const run = pairs(RUN), blur = pairs(BLUR);
const name = [...PIECES].filter(([w, p]) => p.lang === 'en' && w.length > 1).map(([w]) => w).join('|'), before = `((?:^| )(?:${name}) (?:to |takes |on )?)`;
const RUNS = new RegExp(`${before}(${any(RUN)})(?= |$)`, 'g'), ALONE = /^(defoe?|default|deford|defour|efri|jefri|jeffrey|drify|drifree|driefree)$/;
const BLURS = new RegExp(`${before}(${any(BLUR)}) (?=([1-8]|one|two|to|too|three|free|four|for|five|${FIVE.replace(/ /g, '|')}|six|seven|eight)( |$))`, 'g');
const FIVES = new RegExp(`${before}([a-h] )(${FIVE.replace(/ /g, '|')})(?= |$)`, 'g');
/** "Knight a free", "queen there free": the model never writes a3 like this, it is f3. For a pawn it may be e3 as well: then only the rank is left, and the game asks. */
const FREE = /((?:^| )(knight|night|horse|bishop|rook|queen|pawn|pound|pun) (?:to |do )?)(?:as |we |they |is )?(?:a|are|there|air|pair|layer|player|prayer|were|where|play|near) free(?= |$)/g;
/** English words that the model writes for a move said with an accent or too fast. The everyday ones count only right after the name of a piece. */
function mend(s: string): string {
  if (!/[a-z]/.test(s)) return s;
  return s.replace(/(^| )(?:pon|pun|poun|pol|paw)[td](?:o|u|a)(?= )/g, '$1pawn to').replace(/(^| )(knight|bishop|rook|queen|king)t?[ou](?= )/g, '$1$2 to')
    .replace(/(^| )point (?=(to )?[a-h] ?[1-8]( |$))/g, '$1pawn ').replace(/(^| )j ?(?=[1-8]( |$))/g, '$1g').replace(/(^| )i ?(?=[1-8]( |$))/g, '$1e')
    .replace(FREE, (_, a: string, p: string) => (/^p/.test(p) ? ' pawn 3' : `${a}f3`))
    .replace(ALONE, (w) => run.get(w)!).replace(RUNS, (_, a: string, w: string) => a + run.get(w)!).replace(BLURS, (_, a: string, w: string) => `${a}${w === 'day' && /night $/.test(a) ? 'a' : blur.get(w)!} `)  // "knigh-day three"
    .replace(FIVES, (_, a: string, f: string) => `${a}${f}5`);
}
export const titles = (lang: Lang, role: Role) => PIECE[lang][role].map(([t]) => t);

const table = (o: Record<string, string>, key: (k: string) => number) => new Map(Object.entries(o).flatMap(([k, v]) => words(v).map((w) => [w, key(k)] as const)));
const file = (k: string) => 'abcdefgh'.indexOf(k);
/** Spoken names of the files. `WEAK` ones are also ordinary words: they count only right before a rank. */
export const FILES = table({
  a: 'a а', b: 'b б бэ бе bee', c: 'c ц цэ це', d: 'd д дэ де dee', e: 'e э е',
  f: 'f ф эф ef eff', g: 'g ж же жэ г гэ джи gee', h: 'h х аш эйч aitch ш',
}, file);
export const WEAK = table({
  a: 'эй ay hey alpha alfa альфа', b: 'би be в вэ ве bravo браво', c: 'си с see sea she charlie charley чарли', d: 'ди the delta дельта', e: 'ей и ee he йе её echo эхо',
  f: 'if эфф foxtrot fox фокстрот', g: 'жи ге golf гольф', h: 'ха хэ аж age each hotel отель хотел',
}, file);
/** The way the model spells a drawn-out letter name: "бэй" -> «БХ», "эйф" -> "HF". They count only before a rank, too. */
export const SPELT = table({ b: 'бх баи бае бс бж бэй', c: 'ch cg сх са сае саи саг цх цае цаи цей', d: 'дх dh даи дае дэй', f: 'hf af айф аф эйф хф хэф', g: 'жх жаи жэй' }, file);
for (const [w, f] of SPELT) WEAK.set(w, f);
export const RANKS = table({
  1: '1 один одна раз единица единицу one won', 2: '2 два две двойка двойку two too', 3: '3 три тройка тройку three tree free', 4: '4 четыре четыри четверка четверку four for',
  5: '5 пять пятерка пятерку five', 6: '6 шесть шестерка шестерку six', 7: '7 семь семерка семерку seven', 8: '8 восемь восьмерка восьмерку eight ate',
}, (k) => Number(k) - 1);

export const CAPTURE = new Set(words('бьет берет бей бери бить взять взял возьми забирает забери съел съедает съест съешь съесть ест ешь кушает рубит руби срубает захватывает сбивает убивает '
  + 'takes take took taking captures capture captured eats eat kills kill grabs grab beats beat hits hit x'));
/** Words around a move that say nothing about it: "move my knight to…", «хожу конём на…». */
export const FILLER = new Set(words('please move moves moving go goes going put puts place play plays set bring push my the an on onto into in at from with now then okay ok let lets us i want and check checkmate mate promote promotes promotion equals becomes square alright maybe well next first then think '
  + 'пожалуйста ход хожу ходи ходит сходи пойди пойду иди идет идем пошел пошла походи поставь ставь ставлю двигай двигаю двинь передвинь давай мой мою моя моим моей своим на в с из со к и под поле клетку теперь ну так тогда я хочу превращаю шах мат шаг хорошо сейчас значит потом может думаю просто пусть будет'));

export const CASTLE = /рок[иеа]р|ракир|castl|о-о|o-o|0-0/;
export const SHORT = /коротк|маленьк|королевск|сторону короля|king ?s? ?side|castl\p{L}* (on |to )?(the )?king|short|small|little/u;
export const LONG = /длинн|больш|ферзев|сторону (ферзя|королевы|дамы)|queen ?s? ?side|castl\p{L}* (on |to )?(the )?queen|long|big|o-o-o|о-о-о|0-0-0/u;

export type Command = 'undo' | 'new' | 'yes' | 'no' | 'flip' | 'lang' | 'lang-en' | 'lang-ru' | 'easy' | 'medium' | 'hard' | 'easier' | 'harder' | 'board' | `board-${Board}`;
export type Board = 'sage' | 'wood' | 'blue' | 'gray';

const POLITE = new Set(words('please пожалуйста ну а давай давайте можешь можно хочу i want would like can could you let us lets s now hey well'));
const VERB = 'верни|верните|покажи|show|смени|смените|сменить|поменяй|поменяйте|поменять|измени|изменить|переключи|переключись|переключить|переключиться|поставь|поставить|ставь|включи|включить|выбери|выбрать|выставь|установи|сделай|перейди|перейти|переходи|переведи|говори|говорить|говорим|нужен|нужна|нужно|change|switch|set|select|choose|pick|use|turn|put|make|go|speak|talk|play';
const LINK = 'на|в|к|с|to|too|the|a|it|in|into|my|of|from|другой|другую|другая|другое|следующий|следующую|следующая|other|another|different|next|мне|весь';
const only = (s: string, more: string) => new RegExp(`^((${VERB}|${LINK}|${more})( |$))+$`, 'u').test(s);
const has = (s: string, w: string) => new RegExp(`(^| )(${w})( |$)`, 'u').test(s);
const act = (s: string) => has(s, `${VERB}|другой|другую|другая|другое|следующий|следующую|следующая|other|another|different|next`);

const ENGLISH = '(по-)?английск\\p{L}*|инглиш|english', RUSSIAN = '(по-)?русск\\p{L}*|russian', TONGUE = 'язык\\p{L}*|language|languages|languish|интерфейс|голос|voice|речь';
const LEVEL = 'уровень|уровня|сложность|сложности|режим|режиме|игра|игру|level|levels|difficulty|mode|game';
const EASY = 'легк\\p{L}*|прост(ой|ую)|easy|beginner', MEDIUM = 'средн\\p{L}*|medium|normal|intermediate', HARD = 'сложн(о|ый|ая|ую|ом)|трудн\\p{L}*|тяжел\\p{L}*|hard|difficult|expert';
const EASIER = '(по)?легче|(по)?проще|easier', HARDER = '(по)?сложнее|(по)?труднее|(по)?сильнее|harder|stronger';
const BOARD = 'доск\\p{L}*|цвет\\p{L}*|тем[ауы]|стиль|скин\\p{L}*|вид|board|boards|bored|color|colour|colors|theme|skin|style';
const PAINT: [Board, string][] = [['sage', 'зелен\\p{L}*|green'], ['wood', 'деревянн\\p{L}*|коричнев\\p{L}*|wood|wooden|brown'], ['blue', 'син(яя|юю|ий|ие)|голуб\\p{L}*|blue|blew'], ['gray', 'сер(ая|ую|ый|ые)|gray|grey']];
const THAT = '(этот|последний|мой|свой|прошлый|предыдущий|мне|this|that|it|the|my|last|previous|one|a|move|turn)';
const UNDO = new RegExp(`^(назад|отмена|отмен(и|ить|яй|яю|им)( ${THAT})*( ход)?|верн(и|ите|уть|у|ем)( ${THAT})*( ход)?( назад| обратно)?|верн(емся|ись) назад|(на )?(один )?(ход|шаг) назад|откат(и|ить)?( ход)?|(я )?передумал[аи]?|не туда|не тот ход|дай переходить|undo( ${THAT})*|(take|took|bring|put|go|step|move)( ${THAT})* back( ${THAT})*|one (move|step) back|cancel( ${THAT})*)$`);
const NEW = /^((начни|начать|начнем|начинай|старт|start|begin|play|сыграем|сыграть|играем|играть|поиграем) ?)?((a|the|with) )?(новая|новую|нов(ой|ый)|new|another|one more|еще одн[уа]|еще|другую|следующую|next) (игр[ауы]|парти[яюи]|матч|раз|game|games|match|round)$/;
const AGAIN = /^((начни|начать|начнем|начинай|играем|сыграем|давай|давайте) (все )?(игру |партию )?(сначала|с начала|снова|еще( раз)?)|(начни|начать|начнем|начинай|играем|сыграем )?( ?все )?(игру |партию )?заново|рестарт|перезапусти( игру)?|сбрось?( игру)?|restart( the)?( game)?|reset( the)?( game| board)?|(start|begin)( the game| again)? ?(over|again|from the beginning|from scratch)( again)?|play( it)? again)$/;
const FLIP = /^((переверни|поверни|разверни|переверн(уть|и)|flip|rotate|turn)( (the|my|эту))?( (board|доску))( around| over)?|flip|переверни|turn around the board)$/;
const YES = /^(да|ага|угу|верно|правильно|точно|yes|yeah|yep|yup|correct|right)( (да|верно|правильно|yes|please|correct|right))?$/, NO = /^(нет|не то|не тот|неверно|неправильно|не так|no|nope|nah|wrong)( (нет|не то|не так|no|nope|wrong))*$/;
/** Said as an answer to a question. */
const SURE = /^(именно|конечно|хорошо|ладно|ок|окей|ok|okay|sure|exactly|of course|that one|this one|that s (it|right)|(да )?(этот|он|его))$/, NEITHER = /^(не|другой|другая|ни один( из них)?|никакой|отмена|отмени|neither|none( of (them|these))?|cancel|not that|not this)$/;

/** «Поменяй язык», "take that back"… or null. `asking`: a question is on the screen. */
export function command(s: string, asking = false): Command | null {
  if (asking && SURE.test(s)) return 'yes';
  if (asking && NEITHER.test(s)) return 'no';
  if (YES.test(s)) return 'yes';
  if (NO.test(s)) return 'no';
  if (AGAIN.test(s)) return 'new';
  const p = words(s).filter((w) => !POLITE.has(w)).join(' ') || s;
  if (UNDO.test(s) || UNDO.test(p)) return 'undo';
  if (NEW.test(p) || AGAIN.test(p)) return has(p, 'раз') && !/сыграем|играем|сыграть|play/.test(p) ? null : 'new';
  if (FLIP.test(p)) return 'flip';
  if (only(p, `${ENGLISH}|${RUSSIAN}|${TONGUE}`)) {
    const last = words(p).reverse().map((w) => (has(w, ENGLISH) ? 'lang-en' : has(w, RUSSIAN) ? 'lang-ru' : null)).find((w) => w);
    if (last) return last;
    if (has(p, TONGUE) && act(p)) return 'lang';
  }
  if (only(p, `${LEVEL}|${EASY}|${MEDIUM}|${HARD}|${EASIER}|${HARDER}`) && (has(p, LEVEL) || act(p) || act(s))) {
    const l = has(p, EASIER) ? 'easier' : has(p, HARDER) ? 'harder' : has(p, EASY) ? 'easy' : has(p, MEDIUM) ? 'medium' : has(p, HARD) ? 'hard' : null;
    if (l) return l;
  }
  if (only(p, `${BOARD}|${PAINT.map(([, w]) => w).join('|')}`) && has(p, BOARD)) {
    const paint = PAINT.find(([, w]) => has(p, w));
    if (paint) return `board-${paint[0]}`;
    if (act(p)) return 'board';
  }
  return null;
}

const NUMBER = '(номер |вариант |number |option |the |ход )?', ONE = '( (ход|вариант|из них|one|move|option))?';
const PICK = ['1|один|первый|первая|первое|первую|one|won|first|1st', '2|два|второй|вторая|второе|вторую|two|to|too|second|2nd', '3|три|третий|третья|третье|третью|three|third|3rd'].map((w) => new RegExp(`^${NUMBER}(${w})${ONE}$`));
/** Commands to find by sound, as the model may miss a word: «Смыны язык», "Pray again". `foreign`: said in the other language than the one being listened to. */
export const ORDERS: Record<Lang, [string, Command][]> = {
  en: [['change language', 'lang'], ['change the language', 'lang'], ['switch language', 'lang'], ['another language', 'lang'], ['switch to russian', 'lang-ru'], ['change language to russian', 'lang-ru'], ['set the language to russian', 'lang-ru'], ['russian language', 'lang-ru'], ['speak russian', 'lang-ru'], ['choose russian', 'lang-ru'],
    ['take back the move', 'undo'], ['take that move back', 'undo'], ['undo my last move', 'undo'], ['undo last move', 'undo'], ['go back one move', 'undo'], ['start a new game', 'new'], ['new game', 'new'], ['play again', 'new'],
    ['easy level', 'easy'], ['medium level', 'medium'], ['hard level', 'hard'], ['easy mode', 'easy'], ['hard mode', 'hard'], ['make it harder', 'harder'], ['make it easier', 'easier'], ['change the board', 'board'], ['change board color', 'board'], ['another board', 'board'], ['turn the board around', 'flip'], ['flip the board', 'flip'], ['rotate the board', 'flip']],
  ru: [['смени язык', 'lang'], ['поменяй язык', 'lang'], ['измени язык', 'lang'], ['переключи язык', 'lang'], ['другой язык', 'lang'], ['смени язык на английский', 'lang-en'], ['поменяй язык на английский', 'lang-en'], ['поставь английский язык', 'lang-en'], ['поставь английский', 'lang-en'], ['выбери английский', 'lang-en'], ['включи английский', 'lang-en'], ['переключись на английский', 'lang-en'], ['английский язык', 'lang-en'], ['говори по английски', 'lang-en'],
    ['отмени ход', 'undo'], ['верни ход', 'undo'], ['верни ход назад', 'undo'], ['верни последний ход', 'undo'], ['отмени последний ход', 'undo'], ['ход назад', 'undo'], ['шаг назад', 'undo'], ['я передумал', 'undo'], ['новая игра', 'new'], ['новая партия', 'new'], ['новую партию', 'new'], ['начни заново', 'new'], ['начать новую игру', 'new'], ['начни сначала', 'new'], ['сыграем еще раз', 'new'],
    ['легкий уровень', 'easy'], ['средний уровень', 'medium'], ['сложный уровень', 'hard'], ['поставь сложный уровень', 'hard'], ['поставь легкий уровень', 'easy'], ['смени доску', 'board'], ['поменяй доску', 'board'], ['поменяй цвет доски', 'board'], ['другая доска', 'board'], ['переверни доску', 'flip'], ['поверни доску', 'flip'], ['разверни доску', 'flip']],
};
export const FOREIGN: Record<Lang, [string, Command][]> = {
  en: [['смени язык', 'lang-ru'], ['поменяй язык', 'lang-ru'], ['переключи язык', 'lang-ru'], ['смени язык на русский', 'lang-ru'], ['поменяй язык на русский', 'lang-ru'], ['русский язык', 'lang-ru'], ['поставь русский язык', 'lang-ru'], ['поставь русский', 'lang-ru'], ['включи русский', 'lang-ru'], ['выбери русский', 'lang-ru'], ['давай на русском', 'lang-ru'], ['давай по русски', 'lang-ru'], ['говори по русски', 'lang-ru']],
  ru: [['change language', 'lang-en'], ['switch language', 'lang-en'], ['switch to english', 'lang-en'], ['speak english', 'lang-en'], ['english please', 'lang-en'], ['english language', 'lang-en'], ['change language to english', 'lang-en']],
};

/** The number of the answer, from 0, or -1. */
export const picked = (s: string) => PICK.findIndex((re) => re.test(s));
