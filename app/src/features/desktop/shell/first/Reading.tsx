// While a new player's games are being read: how far it is, in the words that stand in their first thread; what the newest
// game turned on, as soon as it is known; what costs them most, once there are enough games to see it; and another try at
// an account whose site did not answer. It shows nothing, and has the first words of the coach read out.
import { useEffect, useState } from 'react';

import { api, ApiError } from '@/api/client';
import { canFetch, useSite } from '@/api/site';
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { usePlayer } from '../../drive/data';
import { openThread } from '../../drive/actions';
import { tell, tellWords } from '../../drive/walks';
import { isGoing, lookQuietly, useJobs } from '../../jobs';
import { invalidate, reload } from '../../resource';
import type { Thread } from '../../store/model';
import { besideStanding } from '../../store/standing';
import { boardOf } from '../../store/threads';
import { useWorkspace, workspace } from '../../store/workspace';
import { showToast } from '../../toast';
import { useFirstWords } from './aloud';
import { dayAt } from './from';
import { factsOf, SITE_NAME } from './link';
import { keepSought, readSought } from './sought';
import { AGAIN, COSTS, doingWords, fetchedOf, FEW, FOUND, foundIn, isYours, lookingItem, noGamesItem, PLAY_FIRST, READING, readingItem, readItem, stoppedItem, whatCosts, type News } from './told';

const said = (thread: Thread, id: string) => thread.chat.items.find((item) => item.id === id);
/** The thread in which the games are being read, until it says what costs the player most. */
const waitingIn = (threads: readonly Thread[]) => threads.find((thread) => said(thread, READING) && !said(thread, COSTS)) ?? null;

/** What could not be read is read again after this, because after the last part no other comes that would do it. */
const READ_AGAIN_MS = 10_000;

/** Does it every so often while somebody sees the page. What it gives back ends that. */
function readAgain(read: () => void): () => void {
  const timer = setInterval(() => {
    if (document.visibilityState !== 'hidden') read();
  }, READ_AGAIN_MS);
  return () => clearInterval(timer);
}

const sameWords = (item: TranscriptItem | undefined, next: TranscriptItem) =>
  item?.kind === 'assistant' && next.kind === 'assistant' && item.status === next.status && JSON.stringify(item.parts) === JSON.stringify(next.parts);

const todayOf = ({ time_zone }: { readonly time_zone: string }) => dayAt(Date.now(), time_zone);

/** What the newest of their games that Stockfish has looked at turned on. */
async function lastGame(): Promise<News | null> {
  const { games } = await api.games({ limit: 50 });
  const newest = games.find(({ analysed }) => analysed);
  return newest ? foundIn(await api.game(newest.id)) : null;
}

/** Tells who is somewhere else that there is news in this thread. */
function announce(id: string, words: string) {
  const { active, library } = workspace.get();
  if (active !== id || library !== null) showToast(words, { action: { label: 'Open', run: () => openThread(id) } });
}

function useReading() {
  const thread = waitingIn(useWorkspace().threads);
  const jobs = useJobs();
  const job = jobs.find(({ kind }) => kind === 'first') ?? null;
  const { data: player, kept, error } = usePlayer();
  const { hosted } = useSite();
  const [tries, setTries] = useState(0);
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
    // Once the first game is ready, how many there are is said instead.
    if (id === null || !going || ready > 0 || !player) return;
    const next = readingItem(fetchedOf(player, job, todayOf(player)), doingWords(job), meanwhile);
    if (!sameWords(said(workspace.thread(id)!, READING), next)) tell(id, [next]);
  }, [id, going, ready, job, player, meanwhile]);

  const why = job?.status === 'failed' ? (job.error ?? 'It stopped with an error.') : null;
  // Some of them came before that.
  useEffect(() => {
    if (id !== null && why !== null) invalidate('player');
  }, [id, why]);
  // The work is over, but what is known of the player is from before its end, because reading it once more failed.
  const behind = id !== null && !going && (error !== null || (player !== null && player.job !== null && !jobs.some(isGoing)));
  useEffect(() => (behind ? readAgain(() => reload('player')) : undefined), [behind]);
  const here = player?.games ?? 0;
  useEffect(() => {
    if (id !== null && why !== null) tell(id, [stoppedItem(why, here, hosted)], { choices: besideStanding(workspace.thread(id)!.choices, AGAIN) });
  }, [id, why, here, hosted]);

  // Read before, or in the time this page was closed.
  const over = !going && !kept && player !== null && player.job === null;
  // While the work goes on, a game is here a while before its mistakes are named, and what costs most is wrong until then.
  // `ready` counts those of which everything is known.
  const seen = over ? player.analysed_games : ready;
  const none = over && why === null && player.games === 0;
  useEffect(() => {
    if (id === null || seen === 0) return undefined;
    let left = false;
    let stop: (() => void) | undefined;
    const has = (item: string) => said(workspace.thread(id)!, item) !== undefined;
    const isGone = () => left || workspace.thread(id) === null;
    const look = async () => {
      const [progress, known] = await Promise.all([api.progress(), api.player()]);
      if (isGone()) return;
      // More are here than `ready` says, so the next part is being named. What costs most is told with that part.
      const unnamed = !over && progress.analysed_games > seen;
      if (unnamed && seen >= progress.games_needed) return;
      const report = unnamed ? { ...progress, analysed_games: seen } : progress;
      const costs = whatCosts(report, fetchedOf(known, null, todayOf(known)), known.site, over);
      const stopped = why === null ? null : stoppedItem(why, known.games, hosted);
      if (costs?.item.id === COSTS) {
        // It takes the place of all that was offered before.
        tell(id, [stopped ?? readItem(), costs.item], { choices: { prompt: null, options: costs.options } });
        return announce(id, 'I know what costs you most');
      }
      const last = has(FOUND) ? null : await lastGame();
      if (isGone()) return;
      const news = [last, costs && !has(FEW) ? costs : null].filter((one) => one !== null);
      const more = costs === null && !over && report.analysed_games > 0;
      const { choices } = workspace.thread(id)!;
      const options = news.flatMap((one) => one.options);
      const again = stopped && choices?.options.some(({ begins }) => begins?.kind === 'reading') ? AGAIN : null;
      tell(
        id,
        [stopped ?? (more ? lookingItem(report) : readItem()), ...news.map(({ item }) => item)],
        options.length > 0 ? { choices: besideStanding(besideStanding(last ? null : choices, { prompt: null, options }), again) } : {},
      );
      if (last) announce(id, 'I have looked at your last game');
    };
    look().catch(() => {
      if (!left) stop = readAgain(() => setTries((before) => before + 1));
    });
    return () => {
      left = true;
      stop?.();
    };
  }, [id, seen, over, why, hosted, tries]);
  useEffect(() => {
    if (id === null || !none) return;
    const now = workspace.thread(id)!;
    const reading = said(now, READING);
    if (!said(now, FOUND) && !said(now, FEW)) tell(id, [readItem(none), noGamesItem()], { choices: PLAY_FIRST });
    else if (reading?.kind === 'assistant' && reading.status === 'streaming') tell(id, [readItem(none)]);
  }, [id, none]);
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
