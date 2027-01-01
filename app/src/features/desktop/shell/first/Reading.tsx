// While a new player's games are being read: how far it is, in the words that stand in their first thread; what the newest
// game turned on, as soon as it is known; and another try at an account whose site did not answer. It shows nothing, and
// has the first words of the coach read out.
import { useEffect } from 'react';

import { api, ApiError } from '@/api/client';
import { canFetch, useSite } from '@/api/site';
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { usePlayer } from '../../drive/data';
import { openThread } from '../../drive/actions';
import { tell, tellWords } from '../../drive/walks';
import { isGoing, lookQuietly, useJobs } from '../../jobs';
import { invalidate } from '../../resource';
import type { Thread } from '../../store/model';
import { boardOf } from '../../store/threads';
import { useWorkspace, workspace } from '../../store/workspace';
import { showToast } from '../../toast';
import { useFirstWords } from './aloud';
import { dayAt } from './from';
import { factsOf, SITE_NAME } from './link';
import { keepSought, readSought } from './sought';
import { AGAIN, doingWords, fetchedOf, FOUND, foundIn, isYours, noGamesItem, noneItem, PLAY_FIRST, READING, readingItem, readItem, saysMore, stoppedItem } from './told';

const said = (thread: Thread, id: string) => thread.chat.items.find((item) => item.id === id);
/** The thread in which the games are being read, until it says what was found. */
const waitingIn = (threads: readonly Thread[]) => threads.find((thread) => said(thread, READING) && !said(thread, FOUND)) ?? null;

/** The one that says others follow, after that. */
const goingOnIn = (threads: readonly Thread[]) => threads.find((thread) => saysMore(said(thread, READING))) ?? null;

const sameWords = (item: TranscriptItem | undefined, next: TranscriptItem) =>
  item?.kind === 'assistant' && next.kind === 'assistant' && item.status === next.status && JSON.stringify(item.parts) === JSON.stringify(next.parts);

const todayOf = ({ time_zone }: { readonly time_zone: string }) => dayAt(Date.now(), time_zone);

function useReading() {
  const { threads } = useWorkspace();
  const thread = waitingIn(threads);
  const further = goingOnIn(threads)?.id ?? null;
  const job = useJobs().find(({ kind }) => kind === 'first') ?? null;
  const player = usePlayer().data;
  const { hosted } = useSite();
  const id = thread?.id ?? null;
  const going = job !== null && isGoing(job);

  // Every part that is ready changes what the pages have to show.
  const ready = job?.ready ?? 0;
  useEffect(() => {
    if (ready > 0) for (const kind of ['games', 'player', 'progress', 'path', 'strength', 'sets:training']) invalidate(kind);
  }, [ready]);

  // They are all fetched before the first of them is looked at.
  const step = job?.step ?? null;
  useEffect(() => {
    if (step !== null) for (const kind of ['games', 'player']) invalidate(kind);
  }, [step]);

  // There are puzzles to solve until then, as soon as they are on the board.
  const meanwhile = thread !== null && boardOf(thread).subject.kind === 'puzzles';
  useEffect(() => {
    if (id === null || !going || !player) return;
    const next = readingItem(fetchedOf(player, job, todayOf(player)), doingWords(job), meanwhile);
    if (!sameWords(said(workspace.thread(id)!, READING), next)) tell(id, [next]);
  }, [id, going, job, player, meanwhile]);

  const why = job?.status === 'failed' ? (job.error ?? 'It stopped with an error.') : null;
  // Some of them came before that.
  useEffect(() => {
    if (id !== null && why !== null) invalidate('player');
  }, [id, why]);
  const here = player?.games ?? 0;
  useEffect(() => {
    if (id !== null && why !== null) tell(id, [stoppedItem(why, here, hosted)], { choices: AGAIN });
  }, [id, why, here, hosted]);

  // Read before, or in the time this page was closed.
  const over = !going && why === null && player !== null && player.job === null;
  const found = ready > 0 || (over && player.analysed_games > 0);
  const none = over && player.games === 0;
  useEffect(() => {
    if (id === null || !found) return undefined;
    let left = false;
    const look = async () => {
      const { games } = await api.games({ limit: 50 });
      const newest = games.find(({ analysed }) => analysed);
      if (!newest || left) return;
      const [review, known] = await Promise.all([api.game(newest.id), api.player()]);
      if (left) return;
      const { items, choices } = foundIn(review, fetchedOf(known, null, todayOf(known)));
      tell(id, [readItem(known, known.job?.kind !== 'first'), ...items], { choices });
      const { active, library } = workspace.get();
      if (active !== id || library !== null) showToast('I have looked at your last game', { action: { label: 'Open', run: () => openThread(id) } });
    };
    // It is tried again with the next part.
    void look().catch(() => undefined);
    return () => {
      left = true;
    };
  }, [id, found, ready]);
  useEffect(() => {
    if (id !== null && none) tell(id, [noneItem(), noGamesItem()], { choices: PLAY_FIRST });
  }, [id, none]);

  // The others are ready too, or stopped short of it. How many there are is known only now.
  const ended = further !== null && !going && player !== null && player.job === null;
  useEffect(() => {
    if (further === null || !ended) return;
    void api.player().then((known) => {
      if (known.job === null) tell(further, [readItem(known, true)]);
    }, () => undefined);
  }, [further, ended]);
}

const LOOK_AGAIN_MS = 5 * 60_000;

/** An account whose site did not answer at the first visit. */
function useSought() {
  const player = usePlayer().data;
  const nobodys = player !== null && player.username === '';
  useEffect(() => {
    const sought = nobodys ? readSought() : null;
    if (!sought) return undefined;
    const { site, username, why } = sought;
    const look = async () => {
      // Nobody is interrupted: the question waits until there is room for its answers.
      const { id, choices, chat } = workspace.active();
      if (choices !== null || chat.turn.status !== 'idle' || document.visibilityState === 'hidden') return;
      try {
        const account = await api.lookUp(site, username);
        const { words, choices: answers } = isYours({ site, username: account.username, why }, factsOf(account));
        tellWords(id, words, { choices: answers });
      } catch (error) {
        const gone = error instanceof ApiError && (error.code === 'not_found' || error.code === 'bad_request');
        if (!gone) return;
        tellWords(id, `${SITE_NAME[site]} answers again, but there is no ${username}. You can add your account on the page about you.`);
      }
      keepSought(null);
      clearInterval(timer);
    };
    const timer = setInterval(() => void look(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [nobodys]);
}

/** Games that were fetched longer ago than this are looked for when somebody comes. */
const OLD_MS = 60 * 60_000;
/** And not again at once where that changed nothing. */
const AT_MOST_MS = 10 * 60_000;
let looked = -Infinity;

/**
 * The hosted copy looks for new games by itself when it is opened, or seen again. On a computer of their own the player
 * has a button for it, and nothing goes on there unasked.
 */
function useFresh() {
  const { data: player, loading, kept } = usePlayer();
  const { hosted, account } = useSite();
  const known = !loading && !kept ? player : null;
  useEffect(() => {
    if (!hosted || !account || !known?.site || !canFetch(hosted, known) || known.job || known.fetched_at === null) return;
    const now = Date.now();
    if (now - Date.parse(known.fetched_at) < OLD_MS || now - looked < AT_MOST_MS) return;
    looked = now;
    lookQuietly();
  }, [hosted, account, known]);
}

export function Reading() {
  useReading();
  useSought();
  useFresh();
  return <p className="sr-only" aria-live="polite">{useFirstWords()}</p>;
}
