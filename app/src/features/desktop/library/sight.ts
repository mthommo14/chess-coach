// What a page of the library shows on the board beside it: something of its own at first, and whatever is pointed at.
import { useLayoutEffect, useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Lesson, LessonLine, LessonSummary, Picture, WalkSummary } from '@/api/types';

import { useAppearance, wornColor } from '../appearance';
import { lookAt } from '../drive/actions';
import { openingLine } from '../lessonModel';
import { peek, provide } from '../resource';
import type { Board, LibraryView, Subject } from '../store/model';
import { positionBoard } from '../store/play';
import { chooseBranch, lessonBoard, lessonLoaded, noteBoards } from '../store/subjects';
import { walkBoard, walkStep } from '../store/walk';
import { newId, useWorkspace, workspace } from '../store/workspace';
import type { ThreadColor } from '../threads';

export interface Sight {
  /** The id of the row it belongs to. */
  readonly id: string;
  /** None when there is nothing to show; it fails when the server cannot be asked. */
  readonly boards: () => readonly Board[] | Promise<readonly Board[]>;
}

/**
 * Shows `first` until something else is pointed at. A board comes up only once it is here, so there is never an empty
 * one in between, and only the last thing that was pointed at counts. `shown` is the row the board belongs to.
 */
export function useSight(view: LibraryView, first: Sight | null) {
  const wanted = useRef<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const point = async (sight: Sight) => {
    wanted.current = sight.id;
    let boards;
    try {
      boards = await sight.boards();
    } catch {
      return; // The page itself says what is wrong with the server.
    }
    if (wanted.current !== sight.id || workspace.get().library !== view || boards.length === 0) return;
    lookAt(boards);
    setShown(sight.id);
  };
  const id = first?.id;
  // Before anything is drawn, so that the board of the thread is not seen for a moment.
  useLayoutEffect(() => {
    if (first) void point(first);
    // Only something else to begin with changes the board, and not that the page was drawn again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return { shown, point };
}

/** Reads one thing once. It is under the same name as when a board loads it itself. */
export async function readOne<T>(key: string, load: () => Promise<T>): Promise<T> {
  const known = peek<T>(key);
  if (known) return known;
  const one = await load();
  provide(key, one);
  return one;
}

export const noteSight = (id: string, row = id): Sight => ({ id: row, boards: async () => noteBoards(newId, await readOne(`note:${id}`, () => api.note(id))) });

/** A lesson on the board, where it was left. */
export const walkSight = ({ id }: Pick<WalkSummary, 'id'>): Sight => ({
  id,
  boards: async () => {
    const walk = await readOne(`walk:${id}`, () => api.walk(id));
    return [walkStep(walkBoard(newId(), walk), walk, { plays: false })];
  },
});

export const lessonSight = ({ id }: Pick<LessonSummary, 'id'>): Sight => ({
  id,
  boards: async () => {
    const lesson = await readOne(`lesson:${id}`, () => api.lesson(id));
    return [lessonLoaded(lessonBoard(newId(), lesson), lesson, openingLine(lesson))];
  },
});
/** A line of a lesson, from where it leaves the others. */
export const lineSight = (lesson: Lesson, line: LessonLine): Sight => ({ id: line.id, boards: () => [chooseBranch(lessonLoaded(lessonBoard(newId(), lesson), lesson, line), lesson, line)] });
export const pictureSight = (id: string, name: string, { fen, orientation }: Picture): Sight => ({ id, boards: () => [positionBoard(newId(), fen, { orientation, side: orientation, name })] });

/** The colour of the thread that is about something already, for its row. */
export function useThreadColors(): (kind: Subject['kind'], id: string) => ThreadColor | null {
  const { threads } = useWorkspace();
  const look = useAppearance();
  const colors = new Map<string, ThreadColor>(threads.flatMap(({ boards, color }) => boards.flatMap(({ subject }) => ('id' in subject ? [[`${subject.kind} ${subject.id}`, wornColor(look, color)] as const] : []))));
  return (kind, id) => colors.get(`${kind} ${id}`) ?? null;
}
