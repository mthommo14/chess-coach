// A browser for the tests, with as many windows as they open. Each window has its own copy of the app's modules and its
// own session storage; all of them share the local storage, which tells the others of every change. Use it with fake
// timers: a timer runs in the window that set it, and what a promise brings belongs to the window that ran last.

type Listener = (event: unknown) => void;
type Timer = (what: () => void, ms?: number) => ReturnType<typeof setTimeout>;
interface Change {
  readonly key: string;
  readonly newValue: string | null;
}

interface Page {
  readonly state: unknown;
  readonly url: string;
}

/** The entries of a window's Back and Forward. Going to one takes a moment, and past the first or the last nothing happens. */
class FakeHistory {
  private entries: readonly Page[];
  private at = 0;

  constructor(
    url: string,
    private readonly later: Timer,
    private readonly arrived: () => void,
  ) {
    this.entries = [{ state: null, url }];
  }

  get state() {
    return this.entries[this.at]!.state;
  }
  get url() {
    return this.entries[this.at]!.url;
  }
  pushState = (state: unknown, _: string, url = this.url) => {
    this.entries = [...this.entries.slice(0, ++this.at), { state, url }];
  };
  replaceState = (state: unknown, _: string, url = this.url) => {
    this.entries = this.entries.with(this.at, { state, url });
  };
  go = (steps: number) => {
    this.later(() => {
      if (!this.entries[this.at + steps]) return;
      this.at += steps;
      this.arrived();
    }, 0);
  };
}

type Holding = (lock: object | null) => Promise<void> | void;

/** The locks that the windows of a browser share. Each window asks for them through its own `of`. */
class FakeLocks {
  private readonly held = new Map<string, () => void>();
  private pending: readonly { readonly name: string; readonly owner: object; readonly begin: () => void }[] = [];

  private free(name: string) {
    this.held.delete(name);
    const next = this.pending.find((one) => one.name === name);
    this.pending = this.pending.filter((one) => one !== next);
    next?.begin();
  }

  of(owner: object) {
    const mine = new Set<string>();
    return {
      closed: () => {
        this.pending = this.pending.filter((one) => one.owner !== owner);
        mine.forEach((name) => this.free(name));
      },
      locks: {
        query: async () => ({ held: [...this.held.keys()].map((name) => ({ name })), pending: this.pending }),
        request: (name: string, { ifAvailable, signal }: { readonly ifAvailable?: boolean; readonly signal?: AbortSignal }, holding: Holding) =>
          new Promise<void>((resolve, reject) => {
            const begin = () => {
              mine.add(name);
              const end = () => {
                if (mine.delete(name)) this.free(name);
                resolve();
              };
              this.held.set(name, end);
              void Promise.resolve(holding({ name })).then(end);
            };
            if (!this.held.has(name)) return begin();
            if (ifAvailable) return void Promise.resolve(holding(null)).then(resolve);
            const waiting = { name, owner, begin };
            this.pending = [...this.pending, waiting];
            signal?.addEventListener('abort', () => {
              this.pending = this.pending.filter((one) => one !== waiting);
              reject(new Error('AbortError'));
            });
          }),
      },
    };
  }
}

export interface FakeWindow<App> {
  /** Does something in this window. */
  readonly run: <T>(what: (app: App) => T) => T;
  /** Something happens in it, such as a press. */
  readonly tell: (name: string, event?: unknown) => void;
  /** Another tab is in front of it, or it is there again. */
  readonly show: (visibilityState: 'visible' | 'hidden') => void;
  readonly close: () => void;
}

const NAMES = ['window', 'document', 'localStorage', 'sessionStorage', 'location', 'setTimeout'] as const;
const globals = globalThis as unknown as Record<(typeof NAMES)[number], unknown>;

export class FakeBrowser {
  readonly kept: Map<string, string>;
  /** How many characters fit, as in a real browser: every key and every value counts. */
  room = Number.POSITIVE_INFINITY;
  private readonly locks = new FakeLocks();
  private readonly windows = new Set<(change: Change, from: object) => void>();
  private readonly before = Object.fromEntries(NAMES.map((name) => [name, globals[name]]));
  private readonly later = globals.setTimeout as Timer;

  constructor(kept: Iterable<readonly [string, string]> = []) {
    this.kept = new Map(kept);
  }

  /** Puts back what was there before the first window. */
  end() {
    this.windows.clear();
    Object.assign(globalThis, this.before);
  }

  private storage(map: Map<string, string>, changed: (change: Change) => void) {
    return {
      get length() {
        return map.size;
      },
      key: (at: number) => [...map.keys()][at] ?? null,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, newValue: string) => {
        const others = [...map].reduce((sum, [name, text]) => sum + (name === key ? 0 : name.length + text.length), 0);
        if (others + key.length + newValue.length > this.room) throw new Error('QuotaExceededError');
        if (map.get(key) === newValue) return;
        map.set(key, newValue);
        changed({ key, newValue });
      },
      removeItem: (key: string) => {
        if (map.delete(key)) changed({ key, newValue: null });
      },
    };
  }

  /** Opens a window. `load` requires the modules it uses. */
  open<App>(load: () => App, search = '', pathname = '/'): FakeWindow<App> {
    const listeners = new Map<string, Set<Listener>>();
    const tell = (name: string, event: unknown) => enter(() => listeners.get(name)?.forEach((listener) => listener(event)));
    const addEventListener = (name: string, listener: Listener) => listeners.set(name, (listeners.get(name) ?? new Set()).add(listener));
    const localStorage = this.storage(this.kept, (change) => {
      // The others hear of it a moment later.
      this.later(() => this.windows.forEach((hear) => hear(change, localStorage)), 0);
    });
    const sessionStorage = this.storage(new Map(), () => undefined);
    const history = new FakeHistory(pathname, this.later, () => tell('popstate', { stopImmediatePropagation: () => undefined }));
    const location = { search, replace: jest.fn(), get pathname() { return history.url; } };
    const { locks, closed } = this.locks.of(localStorage);
    let isOpen = true;
    const mine = {
      window: { localStorage, sessionStorage, location, history, navigator: { locks }, addEventListener },
      document: { addEventListener, visibilityState: 'visible' },
      localStorage,
      sessionStorage,
      location,
      // What a page still had to do goes with it.
      setTimeout: (what: () => void, ms?: number) => this.later(() => isOpen && enter(what), ms),
    };
    const enter = <T>(what: () => T): T => {
      Object.assign(globalThis, mine);
      return what();
    };
    const hear = (change: Change, from: object) => {
      if (from !== localStorage) tell('storage', change);
    };
    this.windows.add(hear);
    let app!: App;
    enter(() => jest.isolateModules(() => (app = load())));
    return {
      run: (what) => enter(() => what(app)),
      tell: (name, event = {}) => tell(name, event),
      show: (visibilityState) => {
        mine.document.visibilityState = visibilityState;
        tell('visibilitychange', {});
      },
      close: () => {
        tell('pagehide', {});
        isOpen = false;
        closed();
        this.windows.delete(hear);
      },
    };
  }
}
