// The one Stockfish behind every board: what it is asked to look at, what it has found, and its moves as the opponent.
// It rests while the page is hidden, and remembers the positions it has finished.
import { useSyncExternalStore } from 'react';

import { turnOf } from '../store/model';
import { EngineClient, type EnginePort, type Search } from './client';
import { LEVELS, type Level } from './levels';
import type { EngineLine } from './uci';

/** Its own folder for each version, so a browser can keep the files for good. */
export const ENGINE_URL = '/engine/19.0.1/stockfish-19-lite-single.js';

export const FULL_DEPTH = 18;
/** A step of a line that plays by itself is on show for two seconds, so it gets a shorter look. */
export const STEP_DEPTH = 14;
/** The first few plies jump about; nothing is shown before this. */
const FIRST_SHOWN_DEPTH = 8;
const FULL_SKILL = 20;
const REPLY_MS = 5000;
const REMEMBERED = 300;

export interface Look {
  readonly fen: string;
  readonly lines: number;
  readonly depth: number;
}

export interface Analysis {
  readonly fen: string;
  readonly depth: number;
  readonly lines: readonly EngineLine[];
  /** The depth it was looked at for once Stockfish has finished, which its time may have cut short; 0 until then. */
  readonly finished: number;
}

export interface EngineState {
  readonly status: 'starting' | 'ready' | 'failed';
  readonly found: ReadonlyMap<string, Analysis>;
}

interface Reply {
  readonly fen: string;
  readonly level: Level | null;
  readonly done: (uci: string) => void;
}

/** A phone gets less time, and says what it has by then. */
const longest = () => (window.matchMedia('(pointer: coarse)').matches ? 6000 : 12_000);

const key = (look: Pick<Look, 'fen' | 'lines'>) => `${look.lines} ${look.fen}`;

export class Engine {
  private state: EngineState = { status: 'starting', found: new Map() };
  private looks: readonly Look[] = [];
  private reply: Reply | null = null;
  private busyWith: string | null = null;
  private hidden = false;
  private readonly listeners = new Set<() => void>();
  private readonly client: EngineClient;

  constructor(open: () => EnginePort, private readonly most: () => number = longest) {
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
    this.looks = looks;
    this.pump();
  }

  /** Stockfish's move for `fen` at a step of its strength, or at full strength. It goes before any analysis. */
  play(fen: string, level: Level | null, done: (uci: string) => void): () => void {
    const reply = { fen, level, done };
    this.reply = reply;
    this.pump();
    return () => {
      if (this.reply !== reply) return;
      this.reply = null;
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

  private publish(state: EngineState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private pump() {
    if (this.state.status === 'failed') return;
    const { reply } = this;
    const look = this.looks.find((one) => !this.finished(one));
    const next = this.hidden ? null : reply ? `play ${reply.level} ${reply.fen}` : look ? `look ${look.depth} ${key(look)}` : null;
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
        this.remember(look, { fen: look.fen, depth, lines: lines.filter(Boolean), finished: look.depth });
        this.pump();
      },
    };
  }

  private replySearch(reply: Reply): Search {
    const { skill, depth } = reply.level === null ? { skill: FULL_SKILL, depth: STEP_DEPTH } : LEVELS[reply.level];
    return {
      fen: reply.fen,
      turn: turnOf(reply.fen),
      limits: { depth, ms: REPLY_MS },
      lines: 1,
      skill,
      onDone: (uci) => {
        this.busyWith = null;
        if (this.state.status !== 'ready') this.publish({ ...this.state, status: 'ready' });
        if (this.reply === reply) {
          this.reply = null;
          if (uci) reply.done(uci);
        }
        this.pump();
      },
    };
  }

  private remember(look: Look, analysis: Analysis) {
    const found = new Map(this.state.found);
    found.delete(key(look));
    found.set(key(look), analysis);
    if (found.size > REMEMBERED) found.delete(found.keys().next().value!);
    this.publish({ ...this.state, found });
  }
}

export const engine = new Engine(() => new Worker(ENGINE_URL) as EnginePort);

export const useEngine = (): EngineState => useSyncExternalStore(engine.subscribe, engine.get, engine.get);

/** What Stockfish has found for a position. Asked by position, so it is never another one's. */
export const analysisOf = (state: EngineState, fen: string, lines = 1): Analysis | null => state.found.get(`${lines} ${fen}`) ?? null;
