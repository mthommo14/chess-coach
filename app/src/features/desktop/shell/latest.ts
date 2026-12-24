// Asks while somebody types: a moment after the last letter, and only the newest question counts.

/** Long enough that somebody who types on is not asked about each letter. */
const PAUSE = 160;

export interface Answer<T> {
  /** The words it answers. */
  readonly words: string;
  readonly data: T;
}

export interface Latest {
  /** Asks about these words soon. Nothing is asked twice in a row, and nothing about no words. */
  readonly type: (words: string) => void;
  readonly stop: () => void;
}

/** `tell` gets each answer that still counts, and null where there is none: nothing typed, or no answer from the server. */
export function latest<T>(ask: (words: string, signal: AbortSignal) => Promise<T>, tell: (answer: Answer<T> | null) => void): Latest {
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | null = null;
  const stop = () => {
    clearTimeout(timer);
    asking?.abort();
    asking = null;
  };
  const start = (words: string) => {
    const mine = new AbortController();
    asking = mine;
    const say = (answer: Answer<T> | null) => {
      if (asking === mine) tell(answer);
    };
    // What the browser knows is found all the same, so a server that does not answer is no error here.
    ask(words, mine.signal).then(
      (data) => say({ words, data }),
      () => say(null),
    );
  };
  return {
    type: (typed) => {
      const words = typed.trim();
      if (words === last) return;
      last = words;
      stop();
      if (words === '') tell(null);
      else timer = setTimeout(() => start(words), PAUSE);
    },
    stop,
  };
}
