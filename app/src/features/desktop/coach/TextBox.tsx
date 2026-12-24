// The one text box, with what it needs from outside given to it. coach/Composer.tsx joins it to the thread on show.
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { Icon } from '../Icon';
import { isComposing } from '../shell/keymap';

import { MenuBtn, type MenuItem } from '../ui';

const MOST_HEIGHT = 144;

export const focusComposer = () => document.querySelector<HTMLTextAreaElement>('.type textarea')?.focus();

/**
 * Something was said, and the keyboard goes on where the talk does. On a phone it goes away: whoever said it with a finger
 * wants to see what comes of it, and not the keyboard over it.
 */
export function backToText() {
  if (window.matchMedia('(hover: hover)').matches) focusComposer();
  else (document.activeElement as HTMLElement | null)?.blur();
}

export function TextBox({ value, placeholder, state, menu, onWrite, onSend, onLater, onStop, onPaste, children }: {
  readonly value: string;
  readonly placeholder: string;
  /** While the coach answers, sending gives way to stopping, and what is typed waits. */
  readonly state: 'ready' | 'answering' | 'stopping';
  /** Behind "+". */
  readonly menu: readonly MenuItem[];
  readonly onWrite: (words: string) => void;
  readonly onSend: () => void;
  /** Sent while the coach answers. */
  readonly onLater: () => void;
  readonly onStop: () => void;
  /** True when what was pasted went somewhere else than into the text. */
  readonly onPaste: (text: string) => boolean;
  /** What stands on top of it: the answers to press. */
  readonly children?: ReactNode;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const empty = value.trim() === '';
  const send = () => {
    if (state !== 'ready') {
      if (!empty) onLater();
      return;
    }
    if (empty) field.current!.focus();
    else onSend();
  };
  // As tall as what is in it, up to a few lines.
  useLayoutEffect(() => {
    const box = field.current!;
    box.style.height = '';
    if (box.scrollHeight > box.clientHeight) box.style.height = `${Math.min(MOST_HEIGHT, box.scrollHeight)}px`;
  }, [value]);
  return (
    <form
      className="foot"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="box">
        {children}
        <div className="type">
          <MenuBtn title="Add to the talk" label="Add a game or a position" className="ib" bare items={menu}>
            <Icon name="plus" size={18} />
          </MenuBtn>
          <textarea
            ref={field}
            rows={1}
            aria-label="Ask the coach"
            aria-description={placeholder}
            aria-keyshortcuts="/"
            placeholder={placeholder}
            enterKeyHint="send"
            autoComplete="off"
            value={value}
            onChange={(event) => onWrite(event.target.value)}
            onPaste={(event) => {
              // Something pasted into words that are being written is part of them.
              if (empty && onPaste(event.clipboardData.getData('text/plain'))) event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || isComposing(event.nativeEvent)) return;
              // With nothing written there is nothing to send, and it is the page's key to go on. See shell/keymap.ts.
              if (value === '' && state === 'ready') return;
              event.preventDefault();
              send();
            }}
          />
          {/* The focus stays in the text, so on a phone the keyboard stays up for what cannot be sent. */}
          {state === 'ready' ? (
            <button key="send" type="submit" className="send" aria-label="Send" data-tip="Send" data-key="Enter" onPointerDown={(event) => event.preventDefault()}>
              <Icon name="arrow-up" size={18} />
            </button>
          ) : (
            <button key="stop" type="button" className="send" aria-label="Stop" data-tip="Stop" aria-disabled={state === 'stopping' || undefined} onPointerDown={(event) => event.preventDefault()} onClick={state === 'stopping' ? undefined : onStop}>
              <i aria-hidden />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
