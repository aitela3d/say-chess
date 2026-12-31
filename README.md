# Say Chess

**[Play in Telegram](https://t.me/SayChessBot?startapp)** · **[Play in the browser](https://aitela3d-say-chess.static.hf.space/)**

![A game played by voice](public/preview.jpg)

Play chess by saying your moves: “knight f3”, “queen takes f7”, «конь эф три», «короткая рокировка».

Speech is recognised on your own device by [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's open speech model, running in the browser as WebAssembly. The audio is not sent anywhere. The first start downloads about 36 MB, most of it the English / Russian / Ukrainian model from Hugging Face; the browser then keeps it.

- The board, the rules and the computer opponent also run in the page. There is no server.
- Works as a web page and as a Telegram Mini App. Moves by hand work too.
- The app plays only legal moves. If a phrase fits two moves, or was not heard clearly, it asks.

## What you can say
| | English | Russian |
|---|---|---|
| Moves | “e4”, “e2 to e4”, “knight f3”, “move my knight to f3”, “knight takes pawn”, “a8 queen” | «е четыре», «е два е четыре», «конь эф три», «хожу конём на эф три», «конь бьёт пешку», «а восемь ферзь» |
| Other names | horse, tower, castle, lady, soldier | лошадь, офицер, тура, башня, дама, дамка, королева, солдат |
| Castling | “castle kingside”, “castle long”, “short castle” | «короткая рокировка», «рокировка в длинную сторону» |
| Letters that sound alike | “knight foxtrot three”, “bravo four” | «конь фокстрот три», «браво четыре» |
| Take back | “undo”, “take that back” | «верни ход», «отмена», «я передумал» |
| New game | “new game”, “play again” | «новая игра», «давай заново» |
| Language | “change language”, “switch to Russian” | «смени язык», «поставь английский» |
| Level | “hard mode”, “make it easier” | «сложный уровень», «сделай полегче» |
| Board | “change the board”, “blue board”, “flip the board” | «смени доску», «деревянная доска», «переверни доску» |

All the words are in `src/words.ts`.

## How a phrase becomes a move
A general speech model finds “e4” hard: it is half a second long and sounds like “he fought”. So the app helps it.

1. While you speak, TinyASR's streaming session shows the words. The model also tells when you have finished, even in a noisy room (`src/asr.worker.ts`).
2. A full-context pass then reads the phrase. It gets hint words (TinyASR's own context biasing: knight, bishop, castle…) and hears your previous move right before the new one, so it already knows your voice and the subject. That recording stays in memory and is replaced as you play.
3. If the result is not clear, the phrase is read again in other ways. In one of them the model hears the phrase three times in a row: a short “e4” that it missed at first is often found the third time.
4. `src/match.ts` compares all readings with the moves that are legal now, by how they sound. A clear match is played, a doubtful one is asked about, and ordinary talk is left alone. Commands are found the same way. `npm test` checks it.
5. If nothing fits, the phrase is read in the other language (English or Russian). Only a clear move or command counts there, so “knight f3” and «конь эф три» usually work without switching. In a loud room the app still mishears about every third move.

## Run it
```bash
npm install
npm run dev
```

## Licence
GPL-3.0-or-later (see `LICENSE`), because the app includes [Stockfish](https://stockfishchess.org) ([stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite), [chessground](https://github.com/lichess-org/chessground) and [chessops](https://github.com/niklasf/chessops). Pieces: Colin M.L. Burnett (cburnett), from chessground. Board sounds: [Stefan Haack](https://github.com/shaack/chess-console), CC BY 4.0, edited (`public/sound/LICENSE.txt`). TinyASR and its model: Apache-2.0 (`public/asr/LICENSE-tinyasr.txt`). Voice detection: [Silero VAD](https://github.com/snakers4/silero-vad), MIT (`public/asr/LICENSE-silero-vad.txt`).

Not affiliated with Telegram.
