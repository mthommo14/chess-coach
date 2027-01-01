// Background work (fetching games, analysing one) followed from any screen and picked up again after a reload.
import { useSyncExternalStore } from 'react';

import { api, ApiError } from '@/api/client';
import type { Job, JobRequest } from '@/api/types';

import { invalidate } from './resource';
import { showToast } from './toast';

const POLL_MS = 1500;
/** Somebody waits for each moment of a game. */
const GAME_POLL_MS = 1000;
/** The server does not answer, or it is not this player's turn yet. */
const SLOW_POLL_MS = 6000;
/** What came first is there: a new player's first game, or the newest games. The others come in parts, minutes apart, and nobody watches them come. */
const PARTS_POLL_MS = 10_000;
/** Nothing goes on until a computer is back. */
const ASLEEP_POLL_MS = 30_000;

/** How long until it is worth asking about a job again. */
export function pollAfter({ kind, ready, ahead, asleep }: Pick<Job, 'kind' | 'ready' | 'ahead' | 'asleep'>): number {
  if (asleep) return ASLEEP_POLL_MS;
  if (kind === 'labels') return PARTS_POLL_MS;
  if (kind !== 'game' && ready) return PARTS_POLL_MS;
  if (ahead) return SLOW_POLL_MS;
  return kind === 'game' ? GAME_POLL_MS : POLL_MS;
}

/** Jobs still going, and failed ones until they are started again. */
let jobs: readonly Job[] = [];
/** Those that a page tells of. The labels of moves come by themselves, some minutes after a review, and nobody is told. */
let shown: readonly Job[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let misses = 0;
const names = new Map<string, string>();
/** Those that nobody asked for. */
const quiet = new Set<string>();
const listeners = new Set<() => void>();

function set(next: readonly Job[]) {
  jobs = next;
  shown = next.filter((job) => job.kind !== 'labels');
  for (const listener of listeners) listener();
}

const going = (job: Job) => job.status === 'queued' || job.status === 'running';
/** Another try at it, or a newer one. Two looks for games can go on at once, for new ones and for older ones. */
const replaces = (job: Job, other: Job) => job.kind === other.kind && job.game_id === other.game_id && !(other.kind === 'refresh' && going(other));

/** It may be worth asking about sooner than all that were waited for. */
function put(job: Job) {
  set([...jobs.filter((other) => other.id !== job.id && !replaces(job, other)), job]);
  reschedule();
}

const renew = (job: Job) => set(jobs.map((other) => (other.id === job.id ? job : other)));

/** What it changed is read again. */
function changed(job: Job) {
  for (const prefix of ['games', 'player', 'progress', 'brilliant', 'sets:training', 'path', 'strength']) invalidate(prefix);
  // A refresh can analyse any game, so none that is kept can be trusted.
  invalidate(job.game_id ? `game:${job.game_id}` : 'game:');
}

const sayReady = (job: Job) => showToast(names.has(job.id) ? `Analysis ready: ${names.get(job.id)}` : 'Analysis ready');

/** News of the labels: how many games have them by now. Whichever review is open may be one of those. */
function labelled(job: Job, before: Job) {
  if (going(job)) renew(job);
  else set(jobs.filter((other) => other.id !== job.id));
  if (job.ready !== before.ready) invalidate('game:');
}

function finished(job: Job, before: Job) {
  set(jobs.filter((other) => other.id !== job.id));
  changed(job);
  // Its games get the labels of their moves next, which is a job that began by itself.
  resumeJobs();
  if (quiet.delete(job.id)) return;
  if (job.kind === 'refresh') showToast(names.get(job.id) ?? 'Your games are up to date');
  // The first of them were ready long ago, and an account without games has none to announce.
  else if (job.kind === 'first') showToast(job.ready ? 'All your newest games are ready' : 'There are no games to read yet');
  else if (!before.ready) sayReady(job);
  names.delete(job.id);
}

/** News of a job that goes on, or that failed. The review of a game grows while it is looked at, and is whole before its puzzles are. */
function went(job: Job, before: Job) {
  if (job.kind === 'refresh' && job.ready !== null && job.ready !== before.ready) changed(job);
  if (job.status === 'failed' && quiet.delete(job.id)) return set(jobs.filter((other) => other.id !== job.id));
  renew(job);
  if (job.kind !== 'game') return;
  if (job.ready && !before.ready) {
    changed(job);
    sayReady(job);
  } else if (job.step !== before.step || job.done !== before.done || job.status !== before.status) invalidate(`game:${job.game_id}`);
}

/**
 * How a job is now, by the server. Several answers about the same one are on their way when somebody comes back to the page:
 * each tells what is new since the one before it, and once a job is over there is nothing more to tell.
 */
function hear(job: Job) {
  const before = jobs.find(({ id }) => id === job.id);
  if (!before) return;
  if (job.kind === 'labels') labelled(job, before);
  else if (job.status === 'done') finished(job, before);
  else went(job, before);
}

async function poll() {
  timer = null;
  const active = jobs.filter(going);
  if (active.length === 0) return;
  const results = await Promise.allSettled(active.map((job) => api.job(job.id)));
  let failed = false;
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') hear(result.value);
    // The server has no such job any more, so there is nothing left to wait for.
    else if (result.reason instanceof ApiError && result.reason.code === 'not_found') set(jobs.filter((job) => job.id !== active[index]!.id));
    else failed = true;
  }
  misses = failed ? misses + 1 : 0;
  schedule();
}

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Nothing is asked for while nobody sees the page. */
function schedule(after?: number) {
  const active = jobs.filter(going);
  if (timer || active.length === 0 || isHidden()) return;
  timer = setTimeout(() => void poll(), after ?? Math.max(misses > 2 ? SLOW_POLL_MS : 0, Math.min(...active.map(pollAfter))));
}

function reschedule(after?: number) {
  if (timer) clearTimeout(timer);
  timer = null;
  schedule(after);
}

/** The page is hidden, or somebody looks at it again and sees at once how far it is. */
function watch() {
  reschedule(0);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', watch);

/** Picks up work that was already going, for example after a reload. */
export function resumeJobs() {
  api.jobs().then(
    (found) => {
      for (const job of found) {
        if (jobs.some(({ id }) => id === job.id)) hear(job);
        else put(job);
      }
      schedule();
    },
    () => undefined,
  );
}

/** Waits for a job that was started another way. `name` is what its toast calls it. */
export function followJob(job: Job, name?: string) {
  if (name) names.set(job.id, name);
  put(job);
  // It was done a moment ago, and is not done again so soon.
  if (job.status === 'done') finished(job, job);
}

/** Looks for new games without anybody having asked for it, and says nothing of it. */
export function lookQuietly() {
  api.startJob({ kind: 'refresh', days: 7 }).then(
    (job) => {
      quiet.add(job.id);
      followJob(job);
    },
    () => undefined,
  );
}

/** Starts a job. `name` is what its toast calls it. */
export function startJob(request: JobRequest, name?: string) {
  return api.startJob(request).then(
    (job) => {
      // It can be the look that nobody asked for until now.
      quiet.delete(job.id);
      followJob(job, name);
    },
    (error: unknown) => {
      showToast(error instanceof ApiError ? error.message : 'That could not be started.', { tone: 'error' });
    },
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useJobs(): readonly Job[] {
  return useSyncExternalStore(subscribe, () => shown, () => shown);
}

export const isGoing = going;
