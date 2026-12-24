import { plural } from '../../format';
import { hangingOf } from '../../store/hanging';
import { usePick } from '../../store/pick';
import { back, useTypedBack } from './back';

export const fieldOfBoards = () => document.querySelector<HTMLInputElement>('.pill .find-board');

/** The field of the pill while everything is one step back. What the keys do in it is in AllBoards.tsx, with those of the boards. */
export function FindBoard({ phone }: { readonly phone: boolean }) {
  const typed = useTypedBack();
  const count = usePick((space) => hangingOf(space).length);
  // A phone has no room for more.
  const words = count > 1 && !phone ? `Find one of ${plural(count, 'thread')}` : 'Find a board';
  return <input type="text" className="find-board" aria-label="Find a board" placeholder={words} value={typed} maxLength={60} autoComplete="off" spellCheck={false} enterKeyHint="go" onChange={({ target }) => back.type(target.value)} />;
}
