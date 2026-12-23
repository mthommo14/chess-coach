// The end of a first visit: the player is added, what is open becomes theirs, their first thread begins, and the page
// turns into the app without being loaded again.
import { flushSync } from 'react-dom';

import { api } from '@/api/client';
import { setPlayer } from '@/api/site';
import type { Account, LevelName, NewPlayer, PlayerDetails } from '@/api/types';
import { choiceOf } from '@/features/players/usePlayers';
import { localId } from '@/lib/ids';
import { setTimeZone } from '@/lib/time';

import { focusBoard } from '../../board/play/open';
import { backToText } from '../../coach/TextBox';
import { askIn } from '../../coach/turns';
import { isVacant } from '../../drive/begins';
import { startWalk, tell, tellWords } from '../../drive/walks';
import { followJob } from '../../jobs';
import { reducedMotion } from '../../motion';
import { invalidate, provide } from '../../resource';
import { AGAINST } from '../../store/play';
import { setBoard } from '../../store/subjects';
import { boardOf, newThread, putBoard } from '../../store/threads';
import { newId, workspace } from '../../store/workspace';
import { sayFirstWords } from './aloud';
import { keepSought } from './sought';
import { BEGIN_PAWN, doingWords, FIRST_LESSON, laterWords, PLAY_FIRST, PUZZLES_MEANWHILE, readingItem, SUITS, suits, type Sought } from './told';
import { hasPlayed } from './visit';

/** How somebody comes in: what they answered, or what they did instead of answering. */
export type Arrival =
  | { readonly kind: 'learn'; readonly name: string }
  | { readonly kind: 'rules'; readonly name: string; readonly level: LevelName; readonly sought: Sought | null }
  | { readonly kind: 'account'; readonly account: Account }
  | { readonly kind: 'play' }
  | { readonly kind: 'ask'; readonly words: string }
  /** A game or a position was pasted, and is on the board already. */
  | { readonly kind: 'board' };

/** Who asks or plays before saying anything. The coach finds out more, and puts it right. */
const UNKNOWN: LevelName = 'beginner';

/** What the server is told of them. */
export function playerOf(arrival: Arrival, timeZone: string | null): NewPlayer {
  const nobody = { site: null, username: null, name: null, level: UNKNOWN, time_zone: timeZone };
  switch (arrival.kind) {
    case 'learn':
      return { ...nobody, name: arrival.name.trim() || null, level: 'new' };
    case 'rules':
      return { ...nobody, name: arrival.name.trim() || null, level: arrival.level };
    case 'account': {
      const { site, username, level } = arrival.account;
      // Their games say how well they play. Without any, somebody has to.
      return { ...nobody, site, username, level: level === null ? UNKNOWN : null };
    }
    default:
      return nobody;
  }
}

const zoneHere = (): string | null => Intl.DateTimeFormat().resolvedOptions().timeZone || null;

export async function arrive(arrival: Arrival): Promise<void> {
  const player = await api.addPlayer(playerOf(arrival, zoneHere()));
  workspace.handTo(choiceOf(player.id));
  invalidate('');
  provide('player', player);
  if (player.job) followJob(player.job);
  await begin(arrival, player);
  show(player, arrival.kind === 'rules' || arrival.kind === 'account' || arrival.kind === 'ask' ? backToText : focusBoard);
}

/** An empty board in an empty thread. What was begun before the answer keeps a thread of its own. */
function clear(): string {
  workspace.update((space) => newThread(space, { thread: localId('t'), board: newId() }, Date.now()));
  // Stockfish is as strong as suits them from here on.
  workspace.change((board) => ({ ...board, opponent: 'near' }));
  return workspace.active().id;
}

/** Against Stockfish at its gentlest, on the board as it stands. */
const play = () => workspace.change((board) => (board.subject.kind === 'play' ? { ...board, opponent: 1, subject: { ...board.subject, label: board.subject.label ?? AGAINST } } : board));

async function begin(arrival: Arrival, player: PlayerDetails) {
  switch (arrival.kind) {
    case 'learn': {
      const thread = clear();
      if (!(await startWalk(thread, FIRST_LESSON))) tellWords(thread, 'The first lesson is about the pawn.', { choices: BEGIN_PAWN });
      return;
    }
    case 'rules': {
      const { sought, level } = arrival;
      keepSought(sought);
      tellWords(clear(), sought ? `${laterWords(sought)}\n\n${SUITS}` : SUITS, { choices: suits(level) });
      return;
    }
    case 'account': {
      const thread = clear();
      if (!hasPlayed(arrival.account)) return play();
      tell(thread, [readingItem(doingWords(player.job), true)]);
      // They take a moment to be chosen, and the page is there first.
      void meanwhile(thread);
      return;
    }
    case 'play':
      return play();
    case 'ask':
      return void askIn(workspace.active().id, arrival.words);
    case 'board':
  }
}

/** A few puzzles for as long as the games are being read. */
async function meanwhile(id: string) {
  const waiting = () => workspace.thread(id);
  try {
    const set = await api.makeTrainingSet({ count: 5, source: 'library' });
    const thread = waiting();
    if (thread && isVacant(thread)) workspace.update((space) => putBoard(space, id, setBoard(newId(), set.id, set.title)));
    // Whoever has begun something else keeps their board.
    else if (thread && thread.choices === null) workspace.changeThread((now) => ({ ...now, choices: PUZZLES_MEANWHILE }), id);
  } catch {
    const thread = waiting();
    if (thread && boardOf(thread).subject.kind === 'play') workspace.changeThread((now) => ({ ...now, choices: now.choices ?? PLAY_FIRST }), id);
  }
}

/**
 * The app takes the page's place. The board goes to where it stands there, so it is seen to be the same one. What was
 * pressed is gone with the page, so the keyboard goes to what comes next: a move, or an answer.
 */
function show(player: PlayerDetails, goOn: () => void) {
  const open = () => {
    setTimeZone(player.time_zone);
    setPlayer(player);
    requestAnimationFrame(goOn);
    sayFirstWords(workspace.active());
  };
  window.history.replaceState(null, '', '/');
  if (typeof document.startViewTransition !== 'function' || reducedMotion()) return open();
  const page = document.documentElement;
  page.dataset.arriving = '';
  const over = () => delete page.dataset.arriving;
  document.startViewTransition(() => flushSync(open)).finished.then(over, over);
}
