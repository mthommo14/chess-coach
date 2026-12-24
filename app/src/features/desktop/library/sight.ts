// What a page of the library shows on the board beside it: something of its own at first, and whatever is pointed at.
import { use, useLayoutEffect, useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Lesson, LessonLine, LessonSummary, Picture, WalkSummary } from '@/api/types';

import { lookAt, lookAway } from '../drive/actions';
import { openingLine } from '../lessonModel';
import { readOnce } from '../resource';
import type { Board, LibraryView } from '../store/model';
import { positionBoard } from '../store/play';
import { chooseBranch, lessonBoard, lessonLoaded, noteBoards } from '../store/subjects';
import { walkBoard, walkStep } from '../store/walk';
import { newId, workspace } from '../store/workspace';
import { Opened } from './Page';

export interface Sight {
  /** The id of the row it belongs to. */
  readonly id: string;
  /** None when there is nothing to show; it fails when the server cannot be asked. */
  readonly boards: () => readonly Board[] | Promise<readonly Board[]>;
}

/**
 * Puts the boards of what was pointed at beside the page of `view`, once they are here, and says whether it did. They
 * are for the place the reader was at when they were asked for: an answer that comes when the reader is somewhere else,
 * also on the same page, is dropped. `still` says whether nothing else was pointed at since.
 */
export async function showSight(view: LibraryView, sight: Sight, still: () => boolean): Promise<boolean> {
  const { at } = workspace.get();
  let boards: readonly Board[] = [];
  try {
    boards = await sight.boards();
  } catch {
    // The page itself says what is wrong with the server.
  }
  const now = workspace.get();
  if (!still() || now.library !== view || now.at !== at) return false;
  if (boards.length === 0) lookAway();
  else lookAt(boards);
  return boards.length > 0;
}

/**
 * Shows `first` until something else is pointed at. A board comes up only once it is here, so there is never an empty
 * one in between, and only the last thing that was pointed at counts. `shown` is the row the board belongs to. `first` is
 * null when the page has nothing to show, and undefined as long as it does not know: until then the board of the page
 * before stays.
 */
export function useSight(view: LibraryView, first: Sight | null | undefined) {
  const wanted = useRef<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const point = async (sight: Sight) => {
    wanted.current = sight.id;
    if (await showSight(view, sight, () => wanted.current === sight.id)) setShown(sight.id);
  };
  const id = first && first.id;
  const opened = use(Opened);
  useLayoutEffect(() => {
    if (!opened) return;
    if (first) void point(first);
    else if (first === null) lookAt([]);
    // Only something else to begin with changes the board, and not that the page was drawn again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, opened]);
  return { shown, point };
}

export const noteSight = (id: string, row = id): Sight => ({ id: row, boards: async () => noteBoards(newId, await readOnce(`note:${id}`, () => api.note(id))) });

/** A lesson on the board, where it was left. */
export const walkSight = ({ id }: Pick<WalkSummary, 'id'>): Sight => ({
  id,
  boards: async () => {
    const walk = await readOnce(`walk:${id}`, () => api.walk(id));
    return [walkStep(walkBoard(newId(), walk), walk, { plays: false })];
  },
});

export const lessonSight = ({ id }: Pick<LessonSummary, 'id'>): Sight => ({
  id,
  boards: async () => {
    const lesson = await readOnce(`lesson:${id}`, () => api.lesson(id));
    return [lessonLoaded(lessonBoard(newId(), lesson), lesson, openingLine(lesson))];
  },
});
/** A line of a lesson, from where it leaves the others. */
export const lineSight = (lesson: Lesson, line: LessonLine): Sight => ({ id: line.id, boards: () => [chooseBranch(lessonLoaded(lessonBoard(newId(), lesson), lesson, line), lesson, line)] });
export const pictureSight = (id: string, name: string, { fen, orientation }: Picture): Sight => ({ id, boards: () => [positionBoard(newId(), fen, { orientation, side: orientation, name })] });