// Playing an opening line from memory: he plays his side's moves, the other side answers. Pure.
import type { LessonLine } from '@/api/types';

export interface Drill {
  readonly line: LessonLine;
  /** How many of the line's moves are on the board. */
  readonly at: number;
  readonly mistakes: number;
  /** Wrong tries at the move he is on; after two, it is shown. */
  readonly tries: number;
  readonly wrong: string | null;
  /** The first wrong try at each move, by its place in the line; null where the move was asked for first. */
  readonly slips: Readonly<Record<number, string | null>>;
}

export const TRIES_BEFORE_HINT = 2;

export function startDrill(line: LessonLine): Drill {
  return { line, at: 0, mistakes: 0, tries: 0, wrong: null, slips: {} };
}

export type DrillTurn = 'you' | 'opponent' | 'done';

export function drillTurn(drill: Drill): DrillTurn {
  return drill.line.moves[drill.at]?.by ?? 'done';
}

/** His move. A promotion counts by its squares, since every line that ends in one makes a queen. */
export function drillMove(drill: Drill, uci: string): Drill {
  if (drillTurn(drill) !== 'you') return drill;
  const expected = drill.line.moves[drill.at]!;
  if (uci.slice(0, 4) === expected.uci.slice(0, 4)) return { ...drill, at: drill.at + 1, tries: 0, wrong: null };
  return { ...drill, mistakes: drill.mistakes + 1, tries: drill.tries + 1, wrong: uci, slips: { [drill.at]: uci, ...drill.slips } };
}

/** Shows the move without another try. Asking for it counts as a mistake, the same as not finding it. */
export function drillShow(drill: Drill): Drill {
  if (drillTurn(drill) !== 'you' || drill.tries >= TRIES_BEFORE_HINT) return drill;
  return { ...drill, mistakes: drill.mistakes + 1, tries: TRIES_BEFORE_HINT, slips: { [drill.at]: null, ...drill.slips } };
}

/** The other side's answer, played by itself. */
export function drillReply(drill: Drill): Drill {
  return drillTurn(drill) === 'opponent' ? { ...drill, at: drill.at + 1 } : drill;
}

export function drillHint(drill: Drill): { readonly from: string; readonly to: string } | null {
  if (drillTurn(drill) !== 'you' || drill.tries < TRIES_BEFORE_HINT) return null;
  const { uci } = drill.line.moves[drill.at]!;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}
