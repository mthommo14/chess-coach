// What the first visit does for somebody, one thing at a time. What failed can be tried again, by hand or by the page
// itself, but never beside a try that has not ended: each arrival adds a player.

interface Told<T> {
  /** What is being done, for the button that was pressed to show it, and null when it has ended. */
  readonly busy: (what: string | null) => void;
  readonly done: (result: T) => void;
  readonly failed: (error: unknown) => void;
}

export interface Tries<T> {
  /** Says whether it was begun: nothing is while another try goes on. */
  readonly go: (what: string, work: () => Promise<T>) => boolean;
  /** The last thing once more, and whether it was begun. */
  readonly again: () => boolean;
  /** Somebody went on to something else: what comes of the try changes nothing, and the next one can begin. */
  readonly drop: () => void;
}

export function tries<T>(tell: Told<T>): Tries<T> {
  /** Counts what was begun, so that an answer which somebody did not wait for changes nothing. */
  let run = 0;
  let going = false;
  let last = () => false;
  const go = (what: string, work: () => Promise<T>): boolean => {
    if (going) return false;
    going = true;
    const mine = ++run;
    last = () => go(what, work);
    tell.busy(what);
    const end = (say: () => void) => {
      if (mine !== run) return;
      going = false;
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
      run += 1;
      going = false;
      tell.busy(null);
    },
  };
}
