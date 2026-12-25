// What a page of the library has to open, whatever it is: each of its things can lie on the board beside the page, has a
// word said about it there, and is begun from there or by a press on its row.
import type { ReactNode } from 'react';

import type { NoteSummary } from '@/api/types';

import { visit } from '../drive/actions';
import type { LibraryView } from '../store/model';
import { Btn, pressed, type Press } from '../ui';
import { UnderBoard } from './Page';
import { pictureSight, useSight, type Sight } from './sight';
import { teachPress } from './teach';

export interface Thing {
  readonly id: string;
  /** What it puts on the board. Null when it has nothing to show. */
  readonly sight: Sight | null;
  /** What is said under the board while it lies there. */
  readonly under: { readonly title: ReactNode; readonly about: ReactNode };
  /** What a press begins. */
  readonly act: Press & { readonly label: string; readonly busy?: boolean };
  /** Where a press on its row goes when that is not what begins it: a place with more about it. */
  readonly open?: () => void;
  /** The note of the encyclopedia about it. */
  readonly note?: string | null;
  /** One more button. */
  readonly also?: ReactNode;
}

/** A note of the encyclopedia: to be taught on the board, or to be read. */
export function noteThing(note: NoteSummary, does: 'teach' | 'read', detail: string = note.about) {
  const { id, title, about, has_board: teaches, board } = note;
  const learn = { label: 'Teach me this', ...teachPress({ note: id }, title, board ?? undefined) };
  const read: Thing['act'] = { label: 'Read it', run: () => visit('encyclopedia', id) };
  return {
    id,
    sight: board ? pictureSight(id, title, board) : null,
    fen: board?.fen,
    flip: board?.orientation === 'black',
    title,
    detail,
    ahead: `note:${id}`,
    under: { title, about },
    act: does === 'teach' && teaches ? learn : read,
    note: does === 'teach' && teaches ? id : null,
    also: does === 'read' && teaches ? <Btn {...pressed(learn)}>{learn.label}</Btn> : null,
  };
}

/** What a thing puts on the board, and the thing as it was then. */
interface Laid extends Sight {
  readonly thing: Thing;
}
const laidBy = (thing: Thing): Laid | null => thing.sight && { ...thing.sight, thing };

/** `next` is what the page begins with, and lies on the board first. Null when there is nothing, and undefined until that is known. */
export function useThings(view: LibraryView, things: readonly Thing[], next: Thing | null | undefined) {
  const { laid, shown, point } = useSight(view, next && laidBy(next), things.map(laidBy));
  const now = things.find(({ id }) => id === (shown ?? next?.id));
  // What the button opens is what the board shows, also when the row has something else by now, or is gone.
  const on = laid && !(now && now.sight?.of === laid.of) ? laid.thing : now;
  return {
    shown,
    /** Rows, entries or boards for some of them: each knows whether it is on the board, and what a press does. */
    choices: <T extends Thing>(some: readonly T[]) => some.map((thing) => ({ ...thing, current: shown === thing.id, ...(thing.open ? { onClick: thing.open } : { onClick: thing.act.run, opens: thing.act.opens }) })),
    see: (id: string) => {
      const thing = things.find((one) => one.id === id);
      const sight = thing && laidBy(thing);
      if (sight) void point(sight);
    },
    /** For `begin` of the page, which a phone shows. */
    begin: next ? <Begin thing={next} /> : undefined,
    under: on ? (
      <UnderBoard title={on.under.title} acts={<Begin thing={on} more />}>
        {on.under.about}
      </UnderBoard>
    ) : null,
  };
}

function Begin({ thing: { act, open, note, also }, more = false }: { readonly thing: Thing; readonly more?: boolean }) {
  return (
    <>
      <Btn look="ink" busy={act.busy} {...pressed(act)}>{act.label}</Btn>
      {more && note ? <Btn onClick={() => visit('encyclopedia', note)}>Read about it</Btn> : null}
      {more && open && open !== act.run ? <Btn onClick={open}>More about it</Btn> : null}
      {also}
    </>
  );
}
