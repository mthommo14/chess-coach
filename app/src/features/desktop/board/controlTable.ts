// What stands under the board: the table of SPEC section 10 as one function from a board to its buttons. Pure.
import { goesOnAfter } from '@/features/puzzle/setProgress';

import type { IconName } from '../Icon';
import { fenAt, isOver } from '../store/line';
import type { Board, PuzzlesSubject } from '../store/model';
import { canTakeBack } from '../store/play';
import { isBeforeQuestion } from '../store/soFar';
import { isMyAiGame, setOf } from '../store/subjects';

export type Act =
  | 'start' | 'back' | 'on' | 'end' | 'pause' | 'goOn' | 'play' | 'stop' | 'now'
  | 'take' | 'leave' | 'hint' | 'show' | 'skip' | 'keep' | 'better' | 'next' | 'again' | 'takeBack' | 'resign' | 'playAgain' | 'otherColour' | 'through'
  | 'close' | 'white' | 'black' | 'others' | 'reload' | 'follow';

/** `step` is an icon alone and `main` the round one between the steps. `sides` asks which side to take, and `playOut` against whom. */
export interface Control {
  readonly act: Exclude<Act, 'white' | 'black'> | 'sides' | 'playOut';
  readonly look: 'step' | 'main' | 'quiet' | 'bare' | 'ink';
  readonly label: string;
  /** What is written on it where there is little room. It is one half of a choice, so it keeps its words longer than the rest. */
  readonly short?: string;
  readonly icon?: IconName;
  readonly hotkey?: string;
  /** Drawn at 40%, where it is. */
  readonly off?: boolean;
  /** Left out on a phone. */
  readonly far?: boolean;
}

/**
 * Whether a press is meant for this button. What stood here at the first of two quick presses is often gone at the second,
 * and "Next puzzle" pressed twice would ask for a hint in the next one. Only moves are taken back many times in a row.
 */
export const isMeant = (act: Control['act'], clicks: number): boolean => clicks < 2 || act === 'takeBack';

export interface ControlRow {
  readonly left: readonly Control[];
  readonly right: readonly Control[];
}

/** What the controls have to know that is not written on the board. */
export interface Facts {
  /** Where a lesson on the board is (`phaseOf`); null for any other board. */
  readonly phase: 'loading' | 'showing' | 'paused' | 'asking' | 'looking' | 'answered' | 'waiting' | 'done' | null;
  /** What the coach offers first after a lesson that is over (`followsOf`), or what comes after a set (`afterSet`). Undefined while that is not known. */
  readonly follows: string | null | undefined;
  /** "Back to the game", when something is laid over it. */
  readonly back: string | null;
  /** Which steps there are from here. A lesson goes on past the moves on the board, and then `start` and `end` say where those moves end. */
  readonly can: { readonly back: boolean; readonly on: boolean; readonly start?: boolean; readonly end?: boolean };
  /** A game against Stockfish or between two people is over. */
  readonly over: boolean;
  /** The move on the board is a mistake of the player, so it can be tried again. */
  readonly graded: boolean;
  /** There is such a mistake somewhere in the game. */
  readonly slips: boolean;
  /** The moves of a game are being played one after another. */
  readonly playing: boolean;
  /** The server no longer has what the board is about. */
  readonly gone: boolean;
  /** What the board is about could not be read, and can be asked for again. */
  readonly failed: boolean;
  /** The browser's Stockfish did not start. It gives the hints in a game against it. */
  readonly down: boolean;
}

const HINT: Control = { act: 'hint', look: 'quiet', label: 'Hint', icon: 'lightbulb' };
const SHOW: Control = { act: 'show', look: 'bare', label: 'Show me', icon: 'eye' };
const PLAY: Control = { act: 'play', look: 'main', label: 'Play', icon: 'play', hotkey: 'Space' };
const STOP: Control = { act: 'stop', look: 'main', label: 'Pause', icon: 'pause', hotkey: 'Space' };
const PAUSE: Control = { act: 'pause', look: 'main', label: 'Pause', icon: 'pause', hotkey: 'Space' };
const GO_ON: Control = { act: 'goOn', look: 'main', label: 'Go on', icon: 'play', hotkey: 'Space' };
const NOW: Control = { act: 'now', look: 'quiet', label: 'Go to now', icon: 'skip-forward' };

const off = (control: Control, yes: boolean): Control => (yes ? { ...control, off: true } : control);

const stepBack = ({ can }: Facts): Control => off({ act: 'back', look: 'step', label: 'Back one move', icon: 'chevron-left', hotkey: '←' }, !can.back);

const steps = (facts: Facts, main: Control | null, { can } = facts): Control[] => [
  off({ act: 'start', look: 'step', label: 'To the start', icon: 'skip-back', hotkey: 'Home', far: true }, !(can.start ?? can.back)),
  stepBack(facts),
  ...(main ? [main] : []),
  off({ act: 'on', look: 'step', label: 'On one move', icon: 'chevron-right', hotkey: '→' }, !can.on),
  off({ act: 'end', look: 'step', label: 'To the end', icon: 'skip-forward', hotkey: 'End', far: true }, !(can.end ?? can.on)),
];

/** A game that is over is played through, from its start again when it stands at its end. */
const runs = ({ line }: Board, { playing }: Facts): Control => (playing ? STOP : off(PLAY, line.moves.length === 0));

/** Where there is more of what a board was about. */
const OTHERS = { game: 'Other games', puzzles: 'Other puzzles', lesson: 'Other lessons', walk: 'Other lessons', ai: 'Other AI games', play: '', note: '' } as const;

const THROUGH: Control = { act: 'through', look: 'bare', label: 'Go through it' };

/** Out of the game that led to a puzzle. */
const TO_PUZZLE: Control = { act: 'now', look: 'ink', label: 'Back to the puzzle', icon: 'undo-2', hotkey: 'Enter' };
const NEXT: Control = { act: 'next', look: 'ink', label: 'Next puzzle', hotkey: 'Enter' };
/** After a good move that was not the answer. */
const KEEP: Control = { act: 'keep', look: 'ink', label: 'Keep playing', hotkey: 'Enter' };
const BETTER: Control = { act: 'better', look: 'quiet', label: 'Find the better one', short: 'Find it', icon: 'undo-2' };

/** From a set that is over to what comes after it. A narrow bar says "Next step" and leaves out which. */
const onward = ({ follows }: Facts): readonly Control[] => (follows ? [{ act: 'follow', look: 'ink', label: follows, short: follows.split(':')[0]!, hotkey: 'Enter' }] : []);

/** What comes after the puzzle of a set that is on the board. Null for one by itself. */
function nextIn({ session }: PuzzlesSubject): Control | null {
  if (!session) return null;
  const { set, index, progress } = session;
  if (set.endless || goesOnAfter(index, set, progress)) return NEXT;
  return set.puzzles.length === 1 ? null : { ...NEXT, label: 'See how it went' };
}

export function controlsOf(board: Board, facts: Facts): ControlRow {
  const { subject, line, show } = board;

  const right: Control[] = facts.back === null ? [] : [{ act: 'leave', look: 'ink', label: facts.back, icon: 'undo-2', hotkey: 'Esc' }];
  // A move of the game that is tried again can be asked about, like a puzzle.
  if (board.retry !== null && !board.trial && !show) return { left: [HINT, SHOW], right };
  if (facts.back !== null) {
    if (!show || show.steps.length === 0) return { left: steps(facts, null), right };
    return { left: steps(facts, show.playing ? PAUSE : off(GO_ON, show.at === show.steps.length)), right };
  }

  // The moves that are on the board can still be gone through, and the way on is to another one.
  if (facts.gone) return { left: line.moves.length > 0 ? steps(facts, null) : [], right: [{ act: 'others', look: 'ink', label: OTHERS[subject.kind] }] };
  if (facts.failed) return { left: [{ act: 'reload', look: 'quiet', label: 'Try again' }], right: [] };

  switch (subject.kind) {
    case 'walk': {
      const { phase } = facts;
      const looking = phase === 'looking';
      if (phase === 'asking' || looking) return { left: [off(HINT, looking), off(SHOW, looking)], right: [] };
      if (phase === 'showing') return { left: steps(facts, PAUSE), right: [{ act: 'take', look: 'quiet', label: 'Let me play', icon: 'hand' }] };
      // There is nothing to go on with in it any more, only something after it.
      if (phase === 'done') return { left: steps(facts, null), right: facts.follows ? [{ act: 'follow', look: 'ink', label: facts.follows, hotkey: 'Enter' }] : [] };
      return { left: steps(facts, off(GO_ON, phase === 'loading')), right: [] };
    }

    case 'game':
      return {
        left: steps(facts, runs(board, facts)),
        // Pale on every other move. If it came only with a mistake, the step under the mouse would go away from there, and
        // the next press would be for "To the end".
        right: facts.slips ? [off({ act: 'again', look: 'quiet', label: 'Try it again', icon: 'undo-2' }, !facts.graded), off({ act: 'playOut', look: 'quiet', label: 'Play it out', icon: 'swords' }, !facts.graded)] : [],
      };

    case 'puzzles': {
      const { session } = subject;
      const phase = session?.puzzle?.phase;
      if (!session) return { left: [], right: [] };
      // The set has been played through.
      if (!phase && session.set.endless) return { left: [NEXT], right: [] };
      // The same puzzles again are not the thing to do next, unless there is no other.
      if (!phase && facts.follows === null) return { left: [{ act: 'again', look: 'ink', label: 'Once more', hotkey: 'Enter' }], right: [] };
      if (!phase) return { left: [], right: [{ act: 'again', look: 'bare', label: 'Once more', icon: 'rotate-ccw' }, ...onward(facts)] };
      const next = nextIn(subject);
      // How it came about can be looked at, which is no try and gives nothing away.
      if (isBeforeQuestion(board)) return { left: steps(facts, null), right: [TO_PUZZLE] };
      // Nobody has to watch the answer to its end, and the way on is where it will be after it.
      if (phase === 'revealing') return next ? { left: [next], right: [PAUSE] } : { left: [PAUSE], right: [] };
      // There is nothing to play on with where the move has ended the game.
      if (phase === 'choosing') return { left: [{ ...stepBack(facts), far: true }, BETTER, isOver(fenAt(line)) ? { ...KEEP, label: 'Leave it at that' } : KEEP], right: [] };
      if (phase === 'solved' || phase === 'good' || phase === 'failed' || phase === 'skipped') {
        const goes = line.cursor < line.moves.length ? steps(facts, null) : [stepBack(facts)];
        if (!next) return { left: [...goes, { act: 'again', look: 'quiet', label: 'Try it again', icon: 'rotate-ccw' }], right: onward(facts) };
        return { left: [...goes, next], right: [{ act: 'again', look: 'bare', label: 'Try it again', icon: 'rotate-ccw' }] };
      }
      // Pale while a move is looked at, so that each is where it was when the move goes back.
      const looking = phase === 'weighing' || phase === 'refuted';
      return { left: [stepBack(facts), off(HINT, looking), off(SHOW, looking)], right: next ? [off({ act: 'skip', look: 'bare', label: 'Skip' }, looking)] : [] };
    }

    case 'lesson': {
      const { drill } = subject;
      if (!drill) return { left: steps(facts, null), right: [] };
      if (drill.at < drill.line.moves.length) return { left: [HINT, SHOW], right: [] };
      return { left: [{ act: 'playAgain', look: 'ink', label: 'Once more', hotkey: 'Enter' }], right: [] };
    }

    case 'play': {
      const looksBack = line.cursor < line.moves.length;
      const back: Control = off({ act: 'takeBack', look: 'bare', label: 'Take back', icon: 'undo-2' }, looksBack || !canTakeBack(board));
      // Nobody answers: a line to walk along.
      const two = subject.people !== null;
      // A game that goes on from a puzzle has the next one at hand, and that ends the game as well as giving up would.
      const set = setOf(board);
      const next = set && nextIn(set);
      const onward: Control[] = next ? [{ act: 'next', look: 'bare', label: next.label, icon: 'puzzle' }] : [];
      if (board.opponent === null && !two) return { left: steps(facts, null), right: [back] };
      if (facts.over) {
        const again: Control = { act: 'playAgain', look: 'ink', label: 'Again', hotkey: 'Enter' };
        // Who goes through it needs the steps, and gets them where they always are.
        if (looksBack) return { left: steps(facts, null), right: [next ?? again] };
        if (next) return { left: [{ ...again, look: 'quiet', hotkey: undefined }, next], right: [THROUGH] };
        // Two people change places at the board by themselves.
        const swap: Control[] = two ? [] : [{ act: 'otherColour', look: 'bare', label: 'Other colour', icon: 'contrast' }];
        return { left: [again], right: [THROUGH, ...swap] };
      }
      if (looksBack) return { left: steps(facts, null), right: [NOW] };
      // Nothing to take back or to resign before the first move.
      if (line.moves.length === 0) return { left: two ? [] : [off(HINT, facts.down)], right: onward };
      return {
        left: two ? [back] : [off(HINT, subject.warning !== null || facts.down), back],
        right: next ? onward : [{ act: 'resign', look: 'bare', label: 'Resign', icon: 'flag' }],
      };
    }

    case 'ai': {
      const { status } = subject;
      // Nobody can go on from a position that is over.
      const sides: Control = off({ act: 'sides', look: 'quiet', label: 'Take a side', icon: 'hand' }, isOver(fenAt(line)));
      const looksBack = line.cursor < line.moves.length;
      // The two are only drawn once it is known how the game stands.
      if (status === null) return { left: steps(facts, off(PLAY, true)), right: [] };
      if (status === 'done' || status === 'reviewing') return { left: steps(facts, runs(board, facts)), right: [sides] };
      // Nobody thinks while it is the player's own move, so there is nothing to pause.
      const main: Control = status === 'paused' ? { ...GO_ON, label: 'Go on with the game' } : off({ ...PAUSE, label: 'Pause the game' }, status === 'your_move');
      // Whoever plays in it themselves has a side already.
      const mine = isMyAiGame(board);
      return { left: steps(facts, main), right: looksBack ? [NOW] : mine ? [{ act: 'close', look: 'bare', label: 'End it', icon: 'flag' }] : [sides] };
    }

    case 'note':
      if (subject.answer) return { left: [HINT, SHOW], right: [] };
      // A position alone has nothing to go through.
      return { left: line.moves.length > 0 ? steps(facts, null) : [], right: [] };
  }
}

/**
 * What is left of it for the board of a page. That is there to be looked at, and what begins the thing on it stands under
 * it: a hint or "Skip" would be for a puzzle that nobody has begun. Only a note asks something on its page itself.
 */
export function onlyLooks({ subject, show }: Board, { left, right }: ControlRow): ControlRow {
  if (subject.kind === 'note' || show) return { left, right };
  // The one step of a puzzle leads away from its question, and the way back to it is among the others.
  const goes = left.some(({ act }) => act === 'on');
  return { left: left.filter(({ act, look }) => (goes && look === 'step') || act === 'play' || act === 'stop'), right: [] };
}
