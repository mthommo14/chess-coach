// What the app offers about somebody's games - a look at the newest one, puzzles on what costs them most, more of them,
// whether an account is theirs - is about nothing on the board. It stands until it is answered, whatever is said of a puzzle in the meantime. Pure.
import type { Begins, Choice, Choices, Thread } from './model';

const LASTING: ReadonlySet<Begins['kind']> = new Set(['game', 'practise', 'analysis', 'older', 'reading', 'account', 'nothing']);
/** Each is a question of its own. The others are the answers to one. */
const APART: ReadonlySet<Begins['kind']> = new Set(['game', 'practise', 'analysis', 'older', 'reading']);

const lasts = ({ begins }: Choice): boolean => begins !== undefined && LASTING.has(begins.kind);
const isApart = ({ begins }: Choice): boolean => begins !== undefined && APART.has(begins.kind);

const only = (options: readonly Choice[]): Choices | null => (options.length > 0 ? { prompt: null, options } : null);

/** What is left of the answers to press when the puzzle they came with has gone on. */
export const standing = (choices: Choices | null): Choices | null => (!choices || choices.options.every(lasts) ? choices : only(choices.options.filter(lasts)));

/** A thread whose puzzle has gone on. */
export function goneOn(thread: Thread): Thread {
  const choices = standing(thread.choices);
  return choices === thread.choices ? thread : { ...thread, choices };
}

/** New answers to press, after those that still stand: these belong to the news, which is last in the talk (coach/messages.ts). One that is offered once more is there once. */
export function besideStanding(before: Choices | null, next: Choices | null): Choices | null {
  const still = standing(before);
  if (!still || !next) return next ?? still;
  const others = still.options.filter(({ message }) => !next.options.some((one) => one.message === message));
  return { ...next, options: [...others, ...next.options] };
}

/** What is left once this one has been pressed. Who practises has no more need of being led to why. */
export function leftAfter(choices: Choices | null, pressed: Choice): Choices | null {
  if (!choices || !isApart(pressed)) return null;
  const isMet = ({ begins }: Choice) => pressed.begins?.kind === 'practise' && begins?.kind === 'analysis';
  return only(choices.options.filter((one) => one !== pressed && isApart(one) && !isMet(one)));
}
