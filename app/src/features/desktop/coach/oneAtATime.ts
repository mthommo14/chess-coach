// Windows of one browser that ask in the same thread wait for each other, so that every question gets its answer and all
// of them are one conversation. The browser itself lets go when a window is closed in the middle.

export interface MyTurn {
  /** Another window was asking, so the conversation has gone on. */
  readonly waited: boolean;
  /** Lets the next window ask. */
  readonly done: () => void;
}

/** A browser has none where the page is not served safely, and then nobody waits. */
const locks = () => window.navigator?.locks as LockManager | undefined;
const nameOf = (thread: string) => `chess-coach.asking:${thread}`;

/** Takes the lock and gives back what lets go of it. Null when it had to be free, and is not. */
const take = (from: LockManager, thread: string, options: LockOptions) =>
  new Promise<(() => void) | null>((resolve, reject) => {
    from.request(nameOf(thread), options, (lock) => (lock ? new Promise<void>((release) => resolve(release)) : resolve(null))).catch(reject);
  });

/** Waits until no other window is asking in this thread. Fails when `signal` ends the waiting. */
export async function myTurn(thread: string, signal: AbortSignal): Promise<MyTurn> {
  const from = locks();
  if (!from) return { waited: false, done: () => undefined };
  const free = await take(from, thread, { ifAvailable: true });
  if (free) return { waited: false, done: free };
  return { waited: true, done: (await take(from, thread, { signal }))! };
}

/** Whether a window is asking in this thread, or waits to. */
export async function isAsking(thread: string): Promise<boolean> {
  const { held = [], pending = [] } = (await locks()?.query()) ?? {};
  return [...held, ...pending].some((lock) => lock.name === nameOf(thread));
}
