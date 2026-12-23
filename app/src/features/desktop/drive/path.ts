// Beginning something that a step of the player's path opens: a lesson, puzzles, a game against Stockfish or a question.
import type { PathDo, TrainingSetRequest } from '@/api/types';

import { ask, playStockfish, teach } from './actions';

/** What a lesson is called, without the words that say it is one. */
export const lessonName = (label: string) => label.replace(/^The lesson: /, '');

/** Puzzles take a moment to be made, and the page that asks for them shows that: `make` is its own. */
export function begin(what: PathDo, make: (request: TrainingSetRequest) => void) {
  switch (what.kind) {
    case 'walk':
      return teach(what.start, lessonName(what.label), what.start.how);
    case 'puzzles':
      return make(what.start);
    case 'play': {
      const { level, ...game } = what.start;
      return playStockfish({ ...game, opponent: level });
    }
    case 'ask':
      return void ask(what.start.message);
  }
}
