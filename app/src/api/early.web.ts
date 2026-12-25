// The answers that public/index.html asked for while the app was still loading. client.ts takes each of them once, in
// place of asking itself.
import { chosenPlayer } from './player';

declare global {
  interface Window {
    /** For whom the page asked, and what: the answer to each path, without `/api`. */
    early?: { readonly player: string | null; readonly asked: Record<string, Promise<Response>> };
  }
}

/** After this long an answer nobody took is no longer news. */
const FRESH_MS = 15_000;

/** What the page has asked for already. Null when it has not, or when it was about another player or is long ago. */
export function takeEarly(path: string): Promise<Response> | null {
  const early = window.early;
  if (!early) return null;
  if (early.player !== chosenPlayer() || performance.now() > FRESH_MS) {
    dropEarly();
    return null;
  }
  const answer = early.asked[path] ?? null;
  delete early.asked[path];
  return answer;
}

/** Something is being changed, so what was asked for before it is no longer sure. */
export function dropEarly() {
  delete window.early;
}
