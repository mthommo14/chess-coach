// Background work (fetching games, analysing one) followed from any screen and picked up again after a reload.
import { useSyncExternalStore } from 'react';

import { api, ApiError } from '@/api/client';
import type { Job, JobRequest } from '@/api/types';

import { invalidate } from './resource';
import { showToast } from './toast';

const POLL_MS = 1500;
const SLOW_POLL_MS = 6000;

/** Jobs still going, and failed ones until they are started again. */
let jobs: readonly Job[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let misses = 0;
const names = new Map<string, string>();
const listeners = new Set<() => void>();

function set(next: readonly Job[]) {
  jobs = next;
  for (const listener of listeners) listener();
}

const going = (job: Job) => job.status === 'queued' || job.status === 'running';
const sameWork = (a: Job, b: Job) => a.kind === b.kind && a.game_id === b.game_id;

function put(job: Job) {
  set([...jobs.filter((other) => other.id !== job.id && !sameWork(other, job)), job]);
}

function finished(job: Job) {
  set(jobs.filter((other) => other.id !== job.id));
  for (const prefix of ['games', 'progress', 'patterns', 'path', 'strength']) invalidate(prefix);
  // A refresh can analyse any game, so none that is kept can be trusted.
  invalidate(job.game_id ? `game:${job.game_id}` : 'game:');
  if (job.kind === 'refresh') showToast('Your games are up to date');
  // The first of them were ready long ago, and an account without games has none to announce.
  else if (job.kind === 'first') showToast(job.ready ? 'All your newest games are ready' : 'There are no games to read yet');
  else showToast(names.has(job.id) ? `Analysis ready: ${names.get(job.id)}` : 'Analysis ready');
}

async function poll() {
  timer = null;
  const active = jobs.filter(going);
  if (active.length === 0) return;
  const results = await Promise.allSettled(active.map((job) => api.job(job.id)));
  let failed = false;
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      // The server has no such job any more, so there is nothing left to wait for.
      if (result.reason instanceof ApiError && result.reason.code === 'not_found') set(jobs.filter((job) => job.id !== active[index]!.id));
      else failed = true;
    }
    else if (result.value.status === 'done') finished(result.value);
    else {
      const { game_id: game, step } = result.value;
      put(result.value);
      // A game can be read before the last of its puzzles is checked.
      if (game && step !== active[index]!.step) invalidate(`game:${game}`);
    }
  }
  misses = failed ? misses + 1 : 0;
  schedule();
}

function schedule() {
  if (timer || !jobs.some(going)) return;
  timer = setTimeout(() => void poll(), misses > 2 ? SLOW_POLL_MS : POLL_MS);
}

/** Picks up work that was already going, for example after a reload. */
export function resumeJobs() {
  api.jobs().then(
    (found) => {
      for (const job of found) put(job);
      schedule();
    },
    () => undefined,
  );
}

/** Waits for a job that was started another way. `name` is what its toast calls it. */
export function followJob(job: Job, name?: string) {
  if (name) names.set(job.id, name);
  put(job);
  schedule();
}

/** Starts a job. `name` is what its toast calls it. */
export function startJob(request: JobRequest, name?: string) {
  return api.startJob(request).then(
    (job) => followJob(job, name),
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
  return useSyncExternalStore(subscribe, () => jobs, () => jobs);
}

export const isGoing = going;
