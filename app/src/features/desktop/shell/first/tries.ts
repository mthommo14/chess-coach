// What the first visit does for somebody, one thing at a time. What failed can be tried again, by hand or by the page
// itself, but never beside a try that has not ended: each arrival adds a player.

interface Told<T> {
  /** What is being done, for the button that was pressed to show it, and null when it has ended. */
  readonly busy: (what: string | null) => void;
  readonly done: (result: T) => void;
  readonly failed: (error: unknown) => void;
}

interface How {
  /** It changes something on the server and cannot be taken back, so nothing goes on until it has ended. */
  readonly waited?: boolean;
}

export interface Tries<T> {
  /** Says whether it was begun: nothing is while another try goes on. */
  readonly go: (what: string, work: () => Promise<T>, how?: How) => boolean;
  /** The last thing once more, and whether it was begun. */
  readonly again: () => boolean;
  /**
   * Somebody wants to go on to something else. What comes of the try then changes nothing, and the next one can begin.
   * False when it has to be waited for.
   */
  readonly drop: () => boolean;
}

export function tries<T>(tell: Told<T>): Tries<T> {
  /** Counts what was begun, so that an answer which somebody did not wait for changes nothing. */
  let run = 0;
  let going: How | null = null;
  let last = () => false;
  const go = (what: string, work: () => Promise<T>, how: How = {}): boolean => {
    if (going) return false;
    going = how;
    const mine = ++run;
    last = () => go(what, work, how);
    tell.busy(what);
    const end = (say: () => void) => {
      if (mine !== run) return;
      going = null;
      tell.busy(null);
      say();
    };
    work().then(
      (result) => end(() => tell.done(result)),
      (error: unknown) => end(() => tell.failed(error)),
    );
    return true;
  };
  return {
    go,
    again: () => last(),
    drop: () => {
      if (going?.waited) return false;
      run += 1;
      going = null;
      last = () => false;
      tell.busy(null);
      return true;
    },
  };
}
