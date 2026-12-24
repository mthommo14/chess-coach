import { SmallBoard } from '../../Mini';
import type { HungBoard } from '../../store/hanging';
import type { ThreadState } from '../../store/names';
import { CALLS } from '../Side';

/** Something is to be seen or done there. */
export const Calls = ({ state }: { readonly state: ThreadState | null }) => (CALLS.includes(state) ? <i className="calls" /> : null);

/** Of the board that lies beside the one on show. Who sees them sees it at the edge. */
export const ON_TABLE = 'on the table';

/** What a hanging board is called and what is so with it, for a screen reader too, which sees no dot. */
export const wordsOf = (...words: readonly (string | null)[]): string => [...new Set(words)].filter(Boolean).join(', ');

/**
 * A board as it hangs: the position, and its name on the front edge. While it is down there is room under the name for all
 * of it, for what it is about and for what waits there. `gone` is one that lies on the table, so only its edge is left here.
 */
export function Face({ board, name, about, state, size, gone = false }: {
  readonly board: Pick<HungBoard, 'fen' | 'flip' | 'last'>;
  readonly name: string;
  readonly about: string;
  readonly state: ThreadState | null;
  readonly size: number;
  readonly gone?: boolean;
}) {
  const more = [...new Set([about, state])].filter((words) => words && words !== name);
  return (
    <>
      {gone ? null : (
        <>
          <SmallBoard fen={board.fen} flip={board.flip} last={board.last} size={size} />
          <span className="whole-name" aria-hidden>
            <b>
              <Calls state={state} />
              {name}
            </b>
            {more.map((words) => <small key={words}>{words}</small>)}
          </span>
        </>
      )}
      <span className="lip">
        <Calls state={state} />
        <span className="clip">{name}</span>
      </span>
    </>
  );
}
