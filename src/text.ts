import type { Lang } from './words';
const en = {
  easy: 'Easy', medium: 'Medium', hard: 'Hard', undo: 'Take back', fresh: 'New game', flip: 'Flip the board',
  hello: 'Say your move', try: 'For example: “knight f3”', getVoice: 'Turn on voice · 36 MB, once', tap: 'Tap and speak', on: 'Listening. Just say your move',
  loading: (p: number) => `Getting the speech model… ${p}%`, starting: 'Starting…', think: 'My move…', your: 'Your move',
  illegal: 'That move is not possible', again: 'I didn’t catch that. Say it again', which: 'Which one?', mean: 'Did you mean this?', yes: 'Yes', no: 'No', inLang: 'Now in English', board: 'Change the board',
  noMic: 'No access to the microphone. Allow it in settings, or move the pieces by hand', noLoad: 'The speech model did not load. Tap to try again', noAsr: 'Speech stopped working. Tap to start again', noEngine: 'The computer did not answer. Take back and try again',
  win: 'Checkmate. You won!', lose: 'Checkmate. You lost', draw: 'Draw', check: 'Check!', byVoice: (n: number, m: number) => `${n} of ${m} moves by voice`,
  foot: 'Your voice stays on this device. Speech: TinyASR', code: 'Code',
};
const ru: typeof en = {
  easy: 'Легко', medium: 'Средне', hard: 'Сложно', undo: 'Вернуть ход', fresh: 'Новая игра', flip: 'Перевернуть доску',
  hello: 'Скажи свой ход', try: 'Например: «конь эф три»', getVoice: 'Включить голос · 36 МБ, один раз', tap: 'Нажми и говори', on: 'Слушаю. Просто назови ход',
  loading: (p) => `Загружаю модель речи… ${p}%`, starting: 'Запускаю…', think: 'Мой ход…', your: 'Твой ход',
  illegal: 'Так пойти нельзя', again: 'Не расслышал. Повтори ещё раз', which: 'Какой из них?', mean: 'Такой ход?', yes: 'Да', no: 'Нет', inLang: 'Теперь по-русски', board: 'Сменить доску',
  noMic: 'Нет доступа к микрофону. Разреши его в настройках или ходи руками', noLoad: 'Модель речи не загрузилась. Нажми, чтобы повторить', noAsr: 'Распознавание остановилось. Нажми, чтобы начать снова', noEngine: 'Компьютер не ответил. Верни ход и попробуй ещё раз',
  win: 'Мат. Победа!', lose: 'Мат. Ты проиграл', draw: 'Ничья', check: 'Шах!', byVoice: (n, m) => `Голосом: ${n} из ${m}`,
  foot: 'Голос не покидает устройство. Речь: TinyASR', code: 'Код',
};
ru.lose = 'Мат. Победил компьютер';
export const TEXT = { en, ru };
