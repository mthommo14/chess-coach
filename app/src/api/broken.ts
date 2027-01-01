// Tells the server what broke in this browser, so that it can be read later (docs/api.md, "POST /api/errors"). The early
// script of the page has this file in it too (early/draw.ts), so it stays small.
import { fields, text } from '@/lib/check';

import { apiOrigin } from './origin';
import { buildHere } from './server';

/** A place in the script of the app, in the trace of an error. Anything else is no part of it, such as an extension. */
const OURS = /\/_expo\/[^\s:()]*?([\w.-]+\.js:\d+:\d+)/g;

const placesIn = (trace: string) => [...trace.matchAll(OURS)].map(([, place]) => place!).slice(0, 8);

/** What was told already in this visit, with its code: an error can come again at every try to draw something. */
const told = new Map<string, Promise<string | null>>();

/**
 * Keeps an error, and gives the code that the player can send. Null when it could not be kept. What the error says is not
 * sent: it can have a position or something the player wrote in it. `at` is where it was, when its trace does not say.
 */
export function keepError(error: unknown, at = ''): Promise<string | null> {
  const { name, stack } = fields(error);
  const places = placesIn(text(stack) ?? '');
  // Only the first part of the address: after it comes what is open, and the server knows the names of the pages.
  const what = { kind: text(name) ?? 'Error', page: location.pathname.split('/')[1], build: buildHere(), at: places.length > 0 ? places : placesIn(at) };
  const key = JSON.stringify(what);
  const before = told.get(key);
  if (before) return before;
  const code = send(key).catch(() => {
    told.delete(key);
    return null;
  });
  told.set(key, code);
  return code;
}

async function send(body: string): Promise<string | null> {
  // The early script has no `process`, because nothing of Expo is in it.
  const token = typeof process === 'undefined' ? undefined : process.env.EXPO_PUBLIC_CHESS_COACH_TOKEN;
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const response = await fetch(`${apiOrigin()}/api/errors`, { method: 'POST', headers, body });
  if (response.status >= 500) throw new Error('not kept');
  const { code } = (await response.json()) as { readonly code?: unknown };
  return typeof code === 'string' ? code : null;
}

/** What the player reads under what is said about it. The server says it in the same words (engine, errors.py). */
export const codeWords = (code: string) => `If you report this, send the code ${code}.`;

/** What the server refused, and what was given up: nothing in the app broke. */
const NO_FAULT = ['ApiError', 'AbortError'];

/** Whether something in the app broke: it has a place in the script of that. `at` is as for `keepError`. */
export function isFault(error: unknown, at = ''): boolean {
  const { name, stack } = fields(error);
  return !NO_FAULT.includes(text(name) ?? '') && placesIn(`${text(stack) ?? ''}\n${at}`).length > 0;
}

/** What is thrown where nobody draws anything, such as after a press. What broke before the app stood is told by early/draw.ts. */
export function keepWhatBreaks() {
  const keep = (error: unknown, at = '') => {
    if (document.getElementById('root')?.firstElementChild && isFault(error, at)) void keepError(error, at);
  };
  window.addEventListener('error', ({ error, filename, lineno, colno }) => keep(error, `${filename}:${lineno}:${colno}`));
  window.addEventListener('unhandledrejection', ({ reason }) => keep(reason));
}
