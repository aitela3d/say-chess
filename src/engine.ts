// The opponent: Stockfish 19 lite, one thread, a small node limit so that phones stay cool.
export type Level = 'easy' | 'medium' | 'hard';
const LEVELS: Record<Level, { skill: number; go: string }> = {
  easy: { skill: 0, go: 'go depth 1' },
  medium: { skill: 4, go: 'go nodes 4000' },
  hard: { skill: 13, go: 'go nodes 60000' },
};

export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private waiting: { test: (l: string) => boolean; ok: (l: string) => void }[] = [];

  private wait(test: (l: string) => boolean, ms: number): Promise<string> {
    return new Promise((ok, bad) => {
      const w = { test, ok: (l: string) => { clearTimeout(t); ok(l); } };
      const t = setTimeout(() => { this.waiting = this.waiting.filter((o) => o !== w); bad(new Error('The engine does not answer')); }, ms);
      this.waiting.push(w);
    });
  }

  private start(): Promise<void> {
    return this.ready ??= (async () => {
      const w = this.worker = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI));
      w.onmessage = (e) => {
        if (typeof e.data !== 'string') return;
        const i = this.waiting.findIndex((x) => x.test(e.data));
        if (i >= 0) this.waiting.splice(i, 1)[0]!.ok(e.data);
      };
      const ok = this.wait((l) => l === 'uciok', 30_000);
      w.postMessage('uci');
      await ok;
    })().catch((e) => { this.ready = null; this.worker?.terminate(); this.worker = null; throw e; });
  }

  async bestMove(fen: string, level: Level): Promise<string> {
    await this.start();
    const { skill, go } = LEVELS[level], w = this.worker!;
    w.postMessage(`setoption name Skill Level value ${skill}`);
    w.postMessage(`position fen ${fen}`);
    const best = this.wait((l) => l.startsWith('bestmove'), 15_000);
    w.postMessage(go);
    return (await best).split(' ')[1]!;
  }
}
