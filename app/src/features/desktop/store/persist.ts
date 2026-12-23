// The open boards as they are kept in the browser, so a reload carries on where the player was. Pure.
import { chatReducer, INITIAL_CHAT_STATE, type ChatState } from '@/features/chat/chatReducer';
import { isFinished } from '@/features/puzzle/puzzleMachine';
import { sessionAt } from '@/features/puzzle/session';

import { newTab, newWorkspace, type Subject, type Tab, type Workspace } from './model';

const VERSION = 1;
/** What is kept of a conversation; the server has all of it. */
const MOST_MESSAGES = 60;
const MOST_CHATS = 10;

const trim = (chat: ChatState): ChatState => ({ ...chat, items: chat.items.slice(-MOST_MESSAGES) });
const kept = (tab: Tab): Tab => ({ ...tab, chat: trim(tab.chat), past: tab.past.slice(0, MOST_CHATS).map(trim) });

export const serialise = (space: Workspace) => ({
  version: VERSION,
  tabs: space.tabs.map(kept),
  active: space.active,
  closed: space.closed.map((one) => ({ ...one, tab: kept(one.tab) })),
  library: space.library,
  visits: space.visits,
});

type Stored = Partial<ReturnType<typeof serialise>>;

const KINDS: readonly Subject['kind'][] = ['play', 'game', 'puzzles', 'lesson'];

/** A chat that was being answered when the page closed can only be asked again. */
function reviveChat(chat: ChatState | undefined): ChatState {
  if (!chat || !Array.isArray(chat.items)) return INITIAL_CHAT_STATE;
  return chatReducer(INITIAL_CHAT_STATE, { type: 'hydrate', sessionId: chat.sessionId ?? null, items: chat.items });
}

/** A tab as it was, or null when it cannot be read. A half-solved puzzle starts again, with what already counts. */
function revive(stored: Partial<Tab> | undefined, now: number): Tab | null {
  const { subject, line } = stored ?? {};
  if (!stored?.id || !subject || !KINDS.includes(subject.kind) || !line || !Array.isArray(line.moves)) return null;
  const tab: Tab = {
    ...newTab(stored.id, subject),
    ...stored,
    chat: reviveChat(stored.chat),
    past: (stored.past ?? []).map(reviveChat),
    show: stored.show ? { ...stored.show, playing: false } : null,
  };
  const session = tab.subject.kind === 'puzzles' ? tab.subject.session : null;
  if (!session?.puzzle || isFinished(session.puzzle)) return tab;
  const again = sessionAt(session, session.index, now);
  return {
    ...tab,
    subject: { kind: 'puzzles', id: session.set.id, session: again },
    line: { start: again.puzzle!.startFen, moves: again.puzzle!.played, cursor: again.puzzle!.played.length },
  };
}

export function parseWorkspace(value: unknown, freshId: string, now: number): Workspace {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Stored;
  if (stored.version !== VERSION || !Array.isArray(stored.tabs)) return newWorkspace(freshId);
  const tabs = stored.tabs.map((tab) => revive(tab, now)).filter((tab) => tab !== null);
  if (tabs.length === 0) return newWorkspace(freshId);
  const closed = (Array.isArray(stored.closed) ? stored.closed : []).flatMap((one) => {
    const tab = revive(one?.tab, now);
    return tab ? [{ tab, at: Number(one.at) || 0 }] : [];
  });
  return {
    tabs,
    active: tabs.some((tab) => tab.id === stored.active) ? stored.active! : tabs[0]!.id,
    closed,
    library: stored.library ?? null,
    visits: Number(stored.visits) || 1,
  };
}
