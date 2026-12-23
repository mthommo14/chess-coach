// What the workspace reads from the server, each under one name so that every part shares it.
import { api } from '@/api/client';
import type { GameReview, Lesson, PuzzleSet, Strength } from '@/api/types';

import { useResource } from '../resource';
import type { Tab } from '../store/model';

const idOf = (tab: Tab, kind: 'game' | 'puzzles' | 'lesson'): string | null => (tab.subject.kind === kind ? tab.subject.id : null);

/** The review of the game on a board. A null id loads nothing. */
export const useGame = (id: string | null) => useResource<GameReview>(id === null ? null : `game:${id}`, () => api.game(id!));
export const useReview = (tab: Tab) => useGame(idOf(tab, 'game'));

export function useLesson(tab: Tab) {
  const id = idOf(tab, 'lesson');
  return useResource<Lesson>(id === null ? null : `lesson:${id}`, () => api.lesson(id!));
}

export function useSet(tab: Tab) {
  const id = idOf(tab, 'puzzles');
  return useResource<PuzzleSet>(id === null ? null : `set:${id}`, () => api.puzzleSet(id!));
}

export const useStrength = () => useResource<Strength>('strength', () => api.strength());
export const useProgress = () => useResource('progress', () => api.progress());
