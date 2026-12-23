import { useLayoutEffect, useRef } from 'react';

import { Icon } from '../Icon';
import type { Tab } from '../store/model';
import { contextOf } from '../store/status';
import { MenuBtn, type MenuItem } from '../ui';
import { ask, stopTurn, write } from './turns';

const MOST_HEIGHT = 144;

export const focusComposer = () => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus();

/** The one place to write to the coach. Each board keeps what was typed there. */
export function Composer({ tab }: { readonly tab: Tab }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { draft, chat, id } = tab;
  const working = chat.turn.status !== 'idle';
  const empty = draft.trim() === '';
  const send = () => {
    if (!working && !empty) ask(id, draft);
  };
  // As tall as what is in it, up to a few lines.
  useLayoutEffect(() => {
    const box = field.current!;
    box.style.height = 'auto';
    box.style.height = `${Math.min(MOST_HEIGHT, box.scrollHeight)}px`;
  }, [draft]);
  const start = (text: string) => () => {
    write(id, text);
    // The menu gives the focus back to its button first.
    requestAnimationFrame(focusComposer);
  };
  const topics: MenuItem[] = [
    { id: 'position', label: 'This position', icon: 'board', run: start('What should I look for here?') },
    ...(tab.subject.kind === 'game' ? [{ id: 'game', label: 'This game', icon: 'library' as const, run: start('What should I learn from this game?') }] : []),
    { id: 'practise', label: 'What to practise', icon: 'puzzle', run: start('What should I practise next?') },
  ];
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div
        onPointerDown={(event) => {
          // A press on the card's own ground goes to the text.
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          field.current!.focus();
        }}
      >
        <textarea
          ref={field}
          rows={1}
          aria-label="Ask the coach"
          placeholder="Ask the coach…"
          enterKeyHint="send"
          value={draft}
          onChange={(event) => write(id, event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        <footer>
          <MenuBtn title="Ask about" label="Ask about" className="icon-btn" items={topics}>
            <Icon name="plus" />
          </MenuBtn>
          <span className="context">
            <Icon name="board" />
            <span className="clip">{contextOf(tab)}</span>
          </span>
          {working ? (
            <button type="button" className="send" aria-label="Stop" data-tip="Stop" disabled={chat.turn.status === 'stopping'} onClick={() => stopTurn(id)}>
              <Icon name="square" />
            </button>
          ) : (
            <button type="submit" className="send" aria-label="Send" data-tip="Send" data-key="Enter" aria-disabled={empty || undefined}>
              <Icon name="arrow-up" />
            </button>
          )}
        </footer>
      </div>
    </form>
  );
}
