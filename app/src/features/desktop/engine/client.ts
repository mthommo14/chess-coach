// Stockfish in a worker of its own: one engine, one search at a time. A search that is no longer wanted is stopped, and
// nothing it still says is passed on, so a score or a move can never be taken for another position's.
import type { Color } from '@/api/types';

import { parseBestMove, parseInfo, type EngineInfo } from './uci';

export interface SearchLimits {
  readonly depth: number;
  readonly ms: number;
}

export interface Search {
  readonly fen: string;
  readonly turn: Color;
  readonly limits: SearchLimits;
  /** How many lines to look for. */
  readonly lines: number;
  /** Stockfish's own skill level: 20 is all of it. */
  readonly skill: number;
  readonly onInfo?: (info: EngineInfo) => void;
  /** The search ran to its end. Not called for one that was stopped. */
  readonly onDone: (best: string) => void;
}

export interface EnginePort {
  postMessage(message: string): void;
  terminate(): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

/** The engine has to say it is there within this time. */
const START_MS = 30_000;
/** A search that is this long over its time has died with its worker. */
const OVERDUE_MS = 15_000;
/** A timer that goes off this long after its moment was held up: the computer slept, or a phone had put the page aside. */
const SLEPT_MS = 2_000;

export class EngineClient {
  private port: EnginePort | null = null;
  private ready = false;
  /** What the worker is searching now, wanted or not. */
  private running: Search | null = null;
  private cancelled = false;
  private next: Search | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private set: Readonly<Record<string, number>> = {};

  constructor(
    private readonly open: () => EnginePort,
    private readonly onFail: () => void,
  ) {}

  /** Starts a search in place of any other. */
  search(search: Search) {
    this.next = search;
    this.stopRunning();
    this.advance();
  }

  /** Stops searching. The engine stays ready for the next position. */
  cancel() {
    this.next = null;
    this.stopRunning();
  }

  /** Drops the worker, for starting over after a failure. */
  close() {
    this.watch(null);
    if (this.port) {
      this.port.onmessage = null;
      this.port.onerror = null;
      this.port.terminate();
    }
    this.port = null;
    this.ready = false;
    this.running = null;
    this.next = null;
    this.set = {};
  }

  private stopRunning() {
    if (!this.running || this.cancelled) return;
    this.cancelled = true;
    this.port?.postMessage('stop');
    this.watch(OVERDUE_MS);
  }

  private start() {
    try {
      this.port = this.open();
    } catch {
      this.fail();
      return;
    }
    this.port.onmessage = (event) => this.hear(String(event.data));
    this.port.onerror = () => this.fail();
    this.watch(START_MS);
    this.port.postMessage('uci');
  }

  private hear(message: string) {
    if (message === 'uciok') {
      this.port?.postMessage('isready');
      return;
    }
    if (message === 'readyok') {
      this.ready = true;
      this.watch(null);
      this.advance();
      return;
    }
    const search = this.running;
    if (!search) return;
    const best = parseBestMove(message);
    if (best !== null) {
      const wanted = !this.cancelled;
      this.running = null;
      this.cancelled = false;
      this.watch(null);
      if (wanted) search.onDone(best);
      this.advance();
      return;
    }
    if (this.cancelled) return;
    const info = parseInfo(message, search.turn);
    if (info) search.onInfo?.(info);
  }

  private advance() {
    if (!this.next || this.running) return;
    if (!this.port) {
      this.start();
      return;
    }
    if (!this.ready) return;
    const search = this.next;
    this.next = null;
    this.running = search;
    this.cancelled = false;
    this.option('MultiPV', search.lines);
    this.option('Skill Level', search.skill);
    this.port.postMessage(`position fen ${search.fen}`);
    this.port.postMessage(`go depth ${search.limits.depth} movetime ${search.limits.ms}`);
    this.watch(search.limits.ms + OVERDUE_MS);
  }

  private option(name: string, value: number) {
    if (this.set[name] === value) return;
    this.set = { ...this.set, [name]: value };
    this.port!.postMessage(`setoption name ${name} value ${value}`);
  }

  private watch(ms: number | null) {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    if (ms === null) return;
    const due = Date.now() + ms;
    // The engine slept as well, and has its time once more.
    this.watchdog = setTimeout(() => (Date.now() - due > SLEPT_MS ? this.watch(ms) : this.fail()), ms);
  }

  private fail() {
    this.close();
    this.onFail();
  }
}
