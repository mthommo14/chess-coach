// While a new player's games are being read: how far it is, in the words that stand in their first thread; what the newest
// game turned on, as soon as it is known; and another try at an account whose site did not answer. It shows nothing, and
// has the first words of the coach read out.
import { useEffect } from 'react';

import { api, ApiError } from '@/api/client';
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { usePlayer } from '../../drive/data';
import { openThread } from '../../drive/actions';
import { tell, tellWords } from '../../drive/walks';
import { isGoing, useJobs } from '../../jobs';
import { invalidate } from '../../resource';
import type { Thread } from '../../store/model';
import { useWorkspace, workspace } from '../../store/workspace';
import { showToast } from '../../toast';
import { useFirstWords } from './aloud';
import { keepSought, readSought } from './sought';
import { AGAIN, doingWords, FOUND, foundIn, isYours, noGamesItem, PLAY_FIRST, READING, readItem, stoppedItem } from './told';
import { factsOf, SITE_NAME } from './visit';

const said = (thread: Thread, id: string) => thread.chat.items.find((item) => item.id === id);
/** The thread in which the games are being read, until it says what was found. */
const waitingIn = (threads: readonly Thread[]) => threads.find((thread) => said(thread, READING) && !said(thread, FOUND)) ?? null;

/** The message about the reading with what is being done now. */
function withDoing(item: TranscriptItem | undefined, doing: string): TranscriptItem | null {
  if (item?.kind !== 'assistant') return null;
  const tool = item.parts.find((part) => part.kind === 'tool');
  if (item.status === 'streaming' && tool?.kind === 'tool' && tool.label === doing) return null;
  const parts = item.parts.filter((part) => part.kind !== 'tool');
  return { ...item, status: 'streaming', parts: [...parts, { kind: 'tool', id: `${READING}:d`, toolId: '', name: 'first', label: doing, status: 'running', summary: null }] };
}

function useReading() {
  const thread = waitingIn(useWorkspace().threads);
  const job = useJobs().find(({ kind }) => kind === 'first') ?? null;
  const player = usePlayer().data;
  const id = thread?.id ?? null;
  const going = job !== null && isGoing(job);

  // Every part that is ready changes what the pages have to show.
  const ready = job?.ready ?? 0;
  useEffect(() => {
    if (ready > 0) for (const kind of ['games', 'player', 'progress', 'path', 'strength', 'sets:training']) invalidate(kind);
  }, [ready]);

  const doing = going ? doingWords(job) : null;
  useEffect(() => {
    if (id === null || doing === null) return;
    const next = withDoing(said(workspace.thread(id)!, READING), doing);
    if (next) tell(id, [next]);
  }, [id, doing]);

  const why = job?.status === 'failed' ? (job.error ?? 'It stopped with an error.') : null;
  useEffect(() => {
    if (id !== null && why !== null) tell(id, [stoppedItem(why)], { choices: AGAIN });
  }, [id, why]);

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
      const { item, choices } = foundIn(await api.game(newest.id));
      if (left) return;
      tell(id, [readItem(), item], { choices });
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
    if (id !== null && none) tell(id, [readItem(none), noGamesItem()], { choices: PLAY_FIRST });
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
    const { site, username } = sought;
    const look = async () => {
      // Nobody is interrupted: the question waits until there is room for its answers.
      const { id, choices, chat } = workspace.active();
      if (choices !== null || chat.turn.status !== 'idle' || document.visibilityState === 'hidden') return;
      try {
        const account = await api.lookUp(site, username);
        const { words, choices: answers } = isYours({ site, username: account.username }, factsOf(account));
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

export function Reading() {
  useReading();
  useSought();
  return <p className="sr-only" aria-live="polite">{useFirstWords()}</p>;
}
