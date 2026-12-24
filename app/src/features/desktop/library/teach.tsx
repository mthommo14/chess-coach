// Asking for a lesson, on a page of the library, in the search and at what the coach offers: how it should go is asked right
// there, at what was pressed, and the thread begins with the lesson itself. Everything keeps its place until the player has
// chosen.
import { useRef } from 'react';

import { HOW, HOW_ASKED, teach, type LessonSource, type Position } from '../drive/actions';
import { MenuList, type Press } from '../ui';

/** The menu that asks it, by the name under which a button opens it. */
export const HOW_MENU = 'how-to-teach';

/** What was pressed last, and what begins the lesson. One menu serves every button and row that asks for one. */
let asked: { readonly at: Element; readonly begin: (how: (typeof HOW)[number]['how']) => void } | null = null;

/**
 * `about` is the position it is about. Without one it is what the page has on its board. `around` does what has to be done
 * where it was asked, such as closing the search, when the lesson begins.
 */
export const teachPress = (source: LessonSource, title: string, about?: Position, around = (begin: () => void) => begin()): Press => ({
  opens: HOW_MENU,
  run: (at) => {
    asked = { at, begin: (how) => around(() => teach(source, title, how, about)) };
  },
});

export function HowMenu() {
  const list = useRef<HTMLDivElement>(null);
  const items = HOW.map(({ how, label }) => ({ id: how, label, run: () => asked?.begin(how) }));
  return <MenuList title={HOW_ASKED} items={items} start id={HOW_MENU} listRef={list} spot={() => asked!.at.getBoundingClientRect()} />;
}
