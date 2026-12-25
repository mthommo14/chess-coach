// The one Stockfish behind every board: what it is asked to look at, what it has found, and its moves as the opponent.
// It rests while the page is hidden, and remembers the positions it has finished.
import { Chess } from 'chess.js';
import { useSyncExternalStore } from 'react';

import type { StockfishStep } from '@/api/types';

import { barPercent, mateIn } from '../format';
import { turnOf } from '../store/model';
import { EngineClient, type EnginePort, type Search } from './client';
import { keptFound } from './kept';
import { isBeginner, pick, scoreOf, type Seen } from './steps';
import type { EngineLine } from './uci';

/** Its own folder for each version, so a browser can keep the files for good. */
export const ENGINE_URL = '/engine/19.0.1/stockfish-19-lite-single.js';

export const FULL_DEPTH = 18;
/** A step of a line that plays by itself is on show for two seconds, so it gets a shorter look. */
export const STEP_DEPTH = 14;
/** The first looks jump about; nothing is shown before this. */
const FIRST_SHOWN_DEPTH = 10;
const FULL_SKILL = 20;
const REPLY_MS = 5000;
/** So many positions it remembers. It looks at no more of them at one time, or it would forget what it is still asked for and never rest. */
export const REMEMBERED = 300;

export interface Look {
  readonly fen: string;
  readonly lines: number;
  readonly depth: number;
}

export interface Analysis {
  readonly fen: string;
  /** White's score as it is told. It holds still while Stockfish looks deeper: see `steady`. */
  readonly cp: number;
  readonly depth: number;
  readonly lines: readonly EngineLine[];
  /** The depth it was looked at for once Stockfish has finished, which its time may have cut short; 0 until then. */
  readonly finished: number;
}

export interface EngineState {
  readonly status: 'starting' | 'ready' | 'failed';
  readonly found: ReadonlyMap<string, Analysis>;
}

/** What somebody wants a move for. */
export interface Asked {
  readonly fen: string;
  /** The square the other side has just moved to. */
  readonly last: string | null;
  /** Null is all that Stockfish has. */
  readonly step: StockfishStep | null;
}

interface Reply extends Asked {
  readonly id: number;
  readonly done: (uci: string) => void;
}

/** A phone gets less time, and says what it has by then. */
const longest = () => (window.matchMedia('(pointer: coarse)').matches ? 6000 : 12_000);

const key = (look: Pick<Look, 'fen' | 'lines'>) => `${look.lines} ${look.fen}`;

/** So many percent has a chance to be off by before another one is told, as long as Stockfish is still looking. */
const OFF_BY = 3;

/**
 * With each depth the score of a position goes up and down a little, and nobody can read a number that does. So the one that
 * was told first stands until it is wrong. When Stockfish has finished, what it says then is told.
 */
function steady(told: number, now: number): number {
  return mateIn(told) !== mateIn(now) || Math.abs(barPercent(told) - barPercent(now)) >= OFF_BY ? now : told;
}

export class Engine {
  private state: EngineState;
  private looks: readonly Look[] = [];
  /** Everybody who waits for a move, in the order they asked. */
  private replies: readonly Reply[] = [];
  private asked = 0;
  private busyWith: string | null = null;
  private hidden = false;
  private readonly listeners = new Set<() => void>();
  private readonly client: EngineClient;

  /** `found` is what is known already. It stays on show until there is something deeper. */
  constructor(open: () => EnginePort, private readonly most: () => number = longest, found: ReadonlyMap<string, Analysis> = new Map()) {
    this.state = { status: 'starting', found };
    this.client = new EngineClient(open, () => {
      this.busyWith = null;
      this.publish({ ...this.state, status: 'failed' });
    });
  }

  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The positions to look at, the one on the board first. Whatever else was being looked at is dropped at once. */
  look(looks: readonly Look[]) {
    this.looks = looks.slice(0, REMEMBERED);
    this.pump();
  }

  /** Stockfish's move, at a step of its strength or at all of it. It goes before any analysis, and after whoever asked first. */
  play(asked: Asked, done: (uci: string) => void): () => void {
    const reply: Reply = { ...asked, done, id: ++this.asked };
    this.replies = [...this.replies, reply];
    this.pump();
    return () => {
      if (!this.replies.includes(reply)) return;
      this.replies = this.replies.filter((one) => one !== reply);
      this.pump();
    };
  }

  rest(hidden: boolean) {
    this.hidden = hidden;
    this.pump();
  }

  retry() {
    this.client.close();
    this.busyWith = null;
    this.publish({ ...this.state, status: 'starting' });
    this.pump();
  }

  /** Starts it once more when it did not start, at the moments the page reads everything again. One that runs is left alone. */
  wake() {
    if (this.state.status === 'failed') this.retry();
  }

  private publish(state: EngineState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private pump() {
    if (this.state.status === 'failed') return;
    const reply = this.replies[0];
    const look = this.looks.find((one) => !this.finished(one));
    const next = this.hidden ? null : reply ? `play ${reply.id}` : look ? `look ${look.depth} ${key(look)}` : null;
    if (next === this.busyWith) return;
    this.busyWith = next;
    if (next === null) this.client.cancel();
    else this.client.search(reply ? this.replySearch(reply) : this.lookSearch(look!));
  }

  private finished(look: Look): boolean {
    return (this.state.found.get(key(look))?.finished ?? 0) >= look.depth;
  }

  private lookSearch(look: Look): Search {
    const lines: EngineLine[] = [];
    let depth = 0;
    const ready = () => (this.state.status === 'ready' ? null : this.publish({ ...this.state, status: 'ready' }));
    return {
      fen: look.fen,
      turn: turnOf(look.fen),
      limits: { depth: look.depth, ms: this.most() },
      lines: look.lines,
      skill: FULL_SKILL,
      onInfo: (info) => {
        ready();
        lines[info.rank] = { cp: info.cp, moves: info.moves };
        depth = info.depth;
        // A second, deeper look at a position never replaces what is on show with something shallower.
        const shown = this.state.found.get(key(look))?.depth ?? FIRST_SHOWN_DEPTH;
        if (depth >= shown) this.remember(look, { fen: look.fen, depth, lines: lines.filter(Boolean), finished: 0 });
      },
      onDone: () => {
        ready();
        this.busyWith = null;
        // Its time can be over before it is as deep as an earlier look was.
        const known = this.state.found.get(key(look));
        const found = known && known.depth > depth ? known : { fen: look.fen, depth, lines: lines.filter(Boolean) };
        this.remember(look, { ...found, finished: look.depth });
        this.pump();
      },
    };
  }

  private replySearch(reply: Reply): Search {
    const { step, fen, last } = reply;
    const turn = turnOf(fen);
    const beginner = step !== null && isBeginner(step) ? step : null;
    // A beginner looks at every move there is, and does not see all that Stockfish sees in them.
    const seen: Seen[] = [];
    return {
      fen,
      turn,
      limits: { depth: step?.depth ?? STEP_DEPTH, ms: REPLY_MS },
      lines: beginner ? new Chess(fen).moves().length : 1,
      skill: step && !isBeginner(step) ? step.skill : FULL_SKILL,
      onInfo: (info) => {
        if (beginner) seen[info.rank] = { uci: info.moves[0]!, score: scoreOf(turn === 'white' ? info.cp : -info.cp), reply: info.moves[1] ?? null };
      },
      onDone: (best) => {
        this.busyWith = null;
        if (this.state.status !== 'ready') this.publish({ ...this.state, status: 'ready' });
        if (this.replies.includes(reply)) {
          this.replies = this.replies.filter((one) => one !== reply);
          const known = seen.filter(Boolean);
          if (best) reply.done(beginner && known.length > 0 ? pick(fen, last, known, beginner) : best);
        }
        this.pump();
      },
    };
  }

  private remember(look: Look, { finished, ...analysis }: Omit<Analysis, 'cp'>) {
    const found = new Map(this.state.found);
    const [now, told] = [analysis.lines[0]?.cp ?? 0, found.get(key(look))?.cp];
    found.delete(key(look));
    found.set(key(look), { ...analysis, finished, cp: finished > 0 || told === undefined ? now : steady(told, now) });
    if (found.size > REMEMBERED) {
      const wanted = new Set(this.looks.map(key));
      found.delete([...found.keys()].find((one) => !wanted.has(one))!);
    }
    this.publish({ ...this.state, found });
  }
}

export const engine = new Engine(() => new Worker(ENGINE_URL) as EnginePort, longest, keptFound(ENGINE_URL));

export const useEngine = (): EngineState => useSyncExternalStore(engine.subscribe, engine.get, engine.get);

const isDown = () => engine.get().status === 'failed';
/** Whether it did not start, for who has no use for what it finds. */
export const useIsDown = (): boolean => useSyncExternalStore(engine.subscribe, isDown, isDown);

/** What Stockfish has found for a position. Asked by position, so it is never another one's. */
export const analysisOf = (state: EngineState, fen: string, lines = 1): Analysis | null => state.found.get(`${lines} ${fen}`) ?? null;

/** White's score of a position as it is told, from the look for so many lines or else from one for the best. */
export function scoreAt(state: EngineState, fen: string, lines: number): number | null {
  const found = analysisOf(state, fen, lines) ?? analysisOf(state, fen);
  return found && found.lines.length > 0 ? found.cp : null;
}
