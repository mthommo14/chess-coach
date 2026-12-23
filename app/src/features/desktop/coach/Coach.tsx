import type { ChatState } from '@/features/chat/chatReducer';

import { dayText } from '../format';
import { Icon } from '../Icon';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import { useTab } from '../store/workspace';
import { IconBtn, MenuBtn } from '../ui';
import { Composer } from './Composer';
import { Feed } from './Feed';
import { newChat, openChat } from './turns';

/** What an earlier conversation was about: the first thing asked. */
function nameOf(chat: ChatState): string {
  const first = chat.items.find((item) => item.kind === 'user');
  return first?.kind === 'user' ? first.text || first.answer?.move || 'Chat' : 'Chat';
}

/** The coach's column. It is always there, and has the only text box. */
export function Coach() {
  const tab = useTab();
  const { chat, past, id } = tab;
  const working = chat.turn.status !== 'idle';
  return (
    <aside aria-label="Coach">
      <div className="heading">
        <strong>
          <Icon name="message-square" />
          Coach
        </strong>
        <span>
          {past.length > 0 && !working ? (
            <MenuBtn
              title="Earlier chats"
              label="Earlier chats"
              className="icon-btn"
              items={past.map((one, index) => ({ id: String(index), label: nameOf(one), more: one.items[0] ? dayText(one.items[0].createdAt) : undefined, run: () => openChat(id, one) }))}
            >
              <Icon name="history" />
            </MenuBtn>
          ) : (
            <IconBtn icon="history" label={working ? 'The coach is answering' : 'No earlier chats'} disabled onClick={() => undefined} />
          )}
          <IconBtn icon="square-pen" label="New chat" disabled={working || chat.items.length === 0} onClick={() => newChat(id)} />
        </span>
      </div>
      <ErrorBoundary key={id}>
        <Feed tab={tab} />
      </ErrorBoundary>
      <Composer tab={tab} />
    </aside>
  );
}
