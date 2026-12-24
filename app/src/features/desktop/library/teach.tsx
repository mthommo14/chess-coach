// Asking for a lesson on a page of the library: how it should go is asked right there, at what was pressed, and the
// thread begins with the lesson itself. The page keeps its place until the player has chosen.
import { useRef } from 'react';

import { HOW, HOW_ASKED, teach, type LessonSource, type Position } from '../drive/actions';
import { MenuList, type Press } from '../ui';

const ID = 'how-to-teach';

/** What was pressed last. One menu serves every button and row that asks for a lesson. */
let asked: { readonly source: LessonSource; readonly title: string; readonly about?: Position; readonly at: Element } | null = null;

/** `about` is the position it is about. Without one it is what the page has on its board. */
export const teachPress = (source: LessonSource, title: string, about?: Position): Press => ({
  opens: ID,
  run: (at) => {
    asked = { source, title, about, at };
  },
});

export function HowMenu() {
  const list = useRef<HTMLDivElement>(null);
  const items = HOW.map(({ how, label }) => ({ id: how, label, run: () => asked && teach(asked.source, asked.title, how, asked.about) }));
  return <MenuList title={HOW_ASKED} items={items} start id={ID} listRef={list} spot={() => asked!.at.getBoundingClientRect()} />;
}
