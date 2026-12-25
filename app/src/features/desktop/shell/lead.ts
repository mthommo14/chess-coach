// Carries out what was chosen in the search. What it calls comes from outside, so that a test sees where each row leads.
import type { Color, GameSummary, LessonSummary, Move, PuzzleSetSummary } from '@/api/types';

import type { Scheme } from '../scheme';
import type { LibraryView } from '../store/model';
import { openingName, type Goal } from './find';

/** The parts of drive/actions.ts that a row of the search can need. */
export interface Ways {
  readonly newThread: () => void;
  readonly flip: () => void;
  readonly paste: () => void;
  readonly newGame: () => void;
  readonly setUp: () => void;
  readonly refresh: () => void;
  readonly newGameForTwo: () => void;
  /** Against Stockfish, with the pieces of this colour. */
  readonly against: (color: Color) => void;
  readonly copyGame: () => void;
  readonly copyPosition: () => void;
  readonly savePicture: () => void;
  /** The sheet of all keys. */
  readonly keys: () => void;
  readonly theme: (theme: Scheme) => void;
  readonly sounds: (on: boolean) => void;
  readonly engine: (on: boolean) => void;
  /** Puzzles of one theme. */
  readonly practise: (theme: string) => void;
  readonly visit: (view: LibraryView, at?: string) => void;
  readonly openThread: (id: string) => void;
  readonly play: (moves: readonly Move[], title: string) => void;
  readonly ask: (words: string) => void;
  readonly openGame: (game: GameSummary) => void;
  readonly openSet: (set: PuzzleSetSummary) => void;
  readonly openLesson: (lesson: LessonSummary) => void;
  readonly openWalk: (id: string, title: string) => void;
}

/** What a row leads to, by the name under which `readAhead` in drive/data.ts reads it. Null for what is not plainly read. */
export function aheadOf(goal: Goal): string | null {
  switch (goal.do) {
    case 'visit':
      return `page:${goal.view}`;
    case 'begin':
      return 'page:play';
    case 'thread':
    case 'walk':
    case 'note':
      return `${goal.do}:${goal.id}`;
    case 'game':
      return `game:${goal.game.id}`;
    case 'set':
      return `set:${goal.set.id}`;
    case 'lesson':
      return `lesson:${goal.lesson.id}`;
    default:
      return null;
  }
}

/** A lesson is not among them: it asks at its row how it should go, and begins from there (Search.tsx). */
export function lead(goal: Exclude<Goal, { readonly do: 'teach' }>, ways: Ways): void {
  switch (goal.do) {
    case 'new':
      return ways.newThread();
    case 'turn':
      return ways.flip();
    case 'paste':
      return ways.paste();
    case 'begin':
      return ways.newGame();
    case 'setup':
      return ways.setUp();
    case 'refresh':
      return ways.refresh();
    case 'two':
      return ways.newGameForTwo();
    case 'against':
      return ways.against(goal.color);
    case 'copyGame':
      return ways.copyGame();
    case 'copyPosition':
      return ways.copyPosition();
    case 'picture':
      return ways.savePicture();
    case 'keys':
      return ways.keys();
    case 'theme':
      return ways.theme(goal.theme);
    case 'sounds':
      return ways.sounds(goal.on);
    case 'engine':
      return ways.engine(goal.on);
    case 'practise':
      return ways.practise(goal.theme);
    case 'visit':
      return ways.visit(goal.view);
    case 'thread':
      return ways.openThread(goal.id);
    case 'play':
      return ways.play(goal.opening.moves, openingName(goal.opening.name).short);
    case 'ask':
      return ways.ask(goal.words);
    case 'game':
      return ways.openGame(goal.game);
    case 'set':
      return ways.openSet(goal.set);
    case 'lesson':
      return ways.openLesson(goal.lesson);
    case 'walk':
      return ways.openWalk(goal.id, goal.title);
    case 'note':
      return ways.visit('encyclopedia', goal.id);
  }
}
