// Which desktop screen shows, kept in the page's address so Back, Forward and reload work.
import { useSyncExternalStore } from 'react';

export type View = 'coach' | 'games' | 'ai-games' | 'review' | 'play' | 'puzzles' | 'solve' | 'openings' | 'lesson' | 'progress' | 'appearance';

export interface Route {
  readonly view: View;
  readonly game?: string;
  readonly ply?: number;
  readonly set?: string;
  readonly fen?: string;
  readonly lesson?: string;
  /** A practice game against Stockfish that is under way. */
  readonly sim?: string;
  /** A game between two models. */
  readonly ai?: string;
}

const VIEWS: ReadonlySet<string> = new Set<View>([
  'coach', 'games', 'ai-games', 'review', 'play', 'puzzles', 'solve', 'openings', 'lesson', 'progress', 'appearance',
]);

export function parseRoute(pathname: string, search: string): Route {
  const query = new URLSearchParams(search);
  if (pathname.replace(/\/$/, '') === '/sets') return { view: 'puzzles' };
  const named = query.get('view') ?? 'coach';
  const view = (VIEWS.has(named) ? named : 'coach') as View;
  const plyText = query.get('ply');
  const ply = plyText !== null && /^\d{1,4}$/.test(plyText) ? Number(plyText) : undefined;
  const game = query.get('game') ?? undefined;
  const set = query.get('set') ?? undefined;
  const fen = query.get('fen') ?? undefined;
  const lesson = query.get('lesson') ?? undefined;
  const sim = query.get('sim') ?? undefined;
  const ai = query.get('ai') ?? undefined;
  // A screen about one thing needs to know which one.
  if (view === 'review' && !game) return { view: 'games' };
  if (view === 'play' && !(game && ply) && !fen) return { view: 'games' };
  if (view === 'solve' && !set) return { view: 'puzzles' };
  if (view === 'lesson' && !lesson) return { view: 'openings' };
  return {
    view,
    ...(game ? { game } : {}),
    ...(ply !== undefined ? { ply } : {}),
    ...(set ? { set } : {}),
    ...(fen ? { fen } : {}),
    ...(lesson ? { lesson } : {}),
    ...(sim ? { sim } : {}),
    ...(ai ? { ai } : {}),
  };
}

export function routeUrl(route: Route): string {
  if (route.view === 'coach') return '/';
  const query = new URLSearchParams({ view: route.view });
  if (route.game) query.set('game', route.game);
  if (route.ply !== undefined) query.set('ply', String(route.ply));
  if (route.set) query.set('set', route.set);
  if (route.fen) query.set('fen', route.fen);
  if (route.lesson) query.set('lesson', route.lesson);
  if (route.sim) query.set('sim', route.sim);
  if (route.ai) query.set('ai', route.ai);
  return `/?${query.toString()}`;
}

const listeners = new Set<() => void>();
const HOME: Route = { view: 'coach' };
let current: Route | null = null;

function read(): Route {
  current ??= typeof window === 'undefined' ? HOME : parseRoute(window.location.pathname, window.location.search);
  return current;
}

function emit() {
  for (const listener of listeners) listener();
}

function onPopState() {
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('popstate', onPopState);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('popstate', onPopState);
  };
}

/** Goes to a screen. `replace` is for moving within one, such as stepping through a review. */
export function navigate(route: Route, options: { readonly replace?: boolean } = {}) {
  const url = routeUrl(route);
  if (options.replace) window.history.replaceState(window.history.state, '', url);
  else window.history.pushState(null, '', url);
  current = route;
  emit();
}

export function useRoute(): Route {
  // The snapshot is the value itself, so React (and its compiler) sees every change.
  return useSyncExternalStore(subscribe, read, () => HOME);
}
