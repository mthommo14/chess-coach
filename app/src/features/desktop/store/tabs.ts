// Opening, closing and naming boards. Pure: every function gives back a new workspace, or the same one when there is
// nothing to change.
import type { GameOutcome, TimeClass } from '@/api/types';

import { freePlay, type LibraryView, type Pane, type Subject, type Tab, type Workspace } from './model';

/** Closed tabs kept for Undo. */
const KEPT_CLOSED = 5;

export const activeTab = (space: Workspace): Tab => space.tabs.find((tab) => tab.id === space.active) ?? space.tabs[0]!;

export const tabOf = (space: Workspace, id: string): Tab | null => space.tabs.find((tab) => tab.id === id) ?? null;

/** Changes one board, wherever it is in the row. */
export function change(space: Workspace, id: string, how: (tab: Tab) => Tab): Workspace {
  const before = tabOf(space, id);
  if (!before) return space;
  const after = how(before);
  return after === before ? space : { ...space, tabs: space.tabs.map((tab) => (tab.id === id ? after : tab)) };
}

/** A board that is not on show plays nothing by itself. */
const pause = (tab: Tab): Tab => (tab.show?.playing ? { ...tab, show: { ...tab.show, playing: false } } : tab);

export function focusTab(space: Workspace, id: string): Workspace {
  if (!tabOf(space, id)) return space;
  if (space.active === id) return space.library ? closeLibrary(space) : space;
  const visits = space.visits + 1;
  return {
    ...space,
    active: id,
    visits,
    library: null,
    tabs: space.tabs.map((tab) => (tab.id === id ? { ...tab, used: visits } : pause(tab))),
  };
}

/** Adds a board at the end of the row and goes to it, or puts it there quietly. */
export function openTab(space: Workspace, tab: Tab, go = true): Workspace {
  const added = { ...space, tabs: [...space.tabs, tab] };
  return go ? focusTab(added, tab.id) : added;
}

const sameSubject = (a: Subject, b: Subject): boolean => a.kind !== 'play' && a.kind === b.kind && a.id === (b as typeof a).id;

/** The board that already has this game, set or lesson. */
export const findTab = (space: Workspace, subject: Subject): Tab | null => space.tabs.find((tab) => sameSubject(tab.subject, subject)) ?? null;

/** Goes to the board with this subject, or opens the one given. */
export function openSubject(space: Workspace, tab: Tab): Workspace {
  const open = findTab(space, tab.subject);
  return open ? focusTab(space, open.id) : openTab(space, tab);
}

/** Closing goes to the board used last; closing the only one leaves a fresh one. */
export function closeTab(space: Workspace, id: string, freshId: string): Workspace {
  const at = space.tabs.findIndex((tab) => tab.id === id);
  if (at === -1) return space;
  const closed = [{ tab: pause(space.tabs[at]!), at }, ...space.closed].slice(0, KEPT_CLOSED);
  const tabs = space.tabs.filter((tab) => tab.id !== id);
  if (tabs.length === 0) return openTab({ ...space, tabs, closed, active: '' }, freePlay(freshId));
  const left = { ...space, tabs, closed };
  if (space.active !== id) return left;
  const last = tabs.reduce((best, tab) => (tab.used > best.used ? tab : best));
  return focusTab(left, last.id);
}

/** Puts the last closed board back where it was. */
export function reopenTab(space: Workspace): Workspace {
  const [last, ...closed] = space.closed;
  if (!last) return space;
  const tabs = [...space.tabs.slice(0, last.at), last.tab, ...space.tabs.slice(last.at)];
  return focusTab({ ...space, tabs, closed }, last.tab.id);
}

export function renameTab(space: Workspace, id: string, name: string): Workspace {
  const clean = name.trim().slice(0, 40);
  return change(space, id, (tab) => ({ ...tab, name: clean || null }));
}

// ---------- names ----------

const SPEED: Record<TimeClass, string> = { rapid: 'Rapid', blitz: 'Blitz', bullet: 'Bullet', daily: 'Daily' };
const RESULT: Record<GameOutcome, string> = { won: 'win', lost: 'loss', drew: 'draw' };

/** "Ponziani" for "Ponziani Opening": what the opening is called when it is spoken of. */
export const shortOpening = (name: string) => name.split(':')[0]!.replace(/ (?:Opening|Game|Defen[cs]e)$/, '');

function ownName({ subject }: Tab): string {
  switch (subject.kind) {
    case 'play':
      return subject.label ?? 'Free play';
    case 'game':
      return `${SPEED[subject.speed]} ${RESULT[subject.outcome]}`;
    case 'puzzles': {
      const { session } = subject;
      if (!session) return 'Puzzles';
      const count = session.set.puzzles.length;
      return session.puzzle ? `Puzzle ${session.index + 1} of ${count}` : session.set.title;
    }
    case 'lesson':
      return subject.name ? shortOpening(subject.name) : 'Lesson';
  }
}

/** The name on each tab, in order. The second with a name is numbered, and so on. */
export function tabNames(tabs: readonly Tab[]): readonly string[] {
  const seen = new Map<string, number>();
  return tabs.map((tab) => {
    const name = tab.name ?? ownName(tab);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${count}`;
  });
}

// ---------- the left pane ----------

/** Browsing never moves the board, so a demonstration waits. */
export const openLibrary = (space: Workspace, library: LibraryView): Workspace =>
  change({ ...space, library }, space.active, (tab) => ({ ...pause(tab), pane: 'tool', coachUp: false }));

export const closeLibrary = (space: Workspace): Workspace => (space.library ? { ...space, library: null } : space);

export const choosePane = (space: Workspace, pane: Pane | 'coach'): Workspace =>
  change(space, space.active, (tab) => (pane === 'coach' ? { ...tab, coachUp: true } : { ...tab, pane, coachUp: false }));
