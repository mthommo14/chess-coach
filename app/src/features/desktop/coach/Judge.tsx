// Under an answer: whether it helped, was not right, or was not what the player asked, with a line of their own words.
// The server keeps it with the question and the answer, and the coach is not told.
import { useEffect, useRef, useState } from 'react';

import type { Heard, Verdict } from '@/api/types';
import type { AssistantItem } from '@/features/chat/chatReducer';

import { Icon } from '../Icon';
import { hasKeys } from '../shell/first/focusBack';
import { isComposing } from '../shell/keymap';
import { Btn, Field, MenuBtn } from '../ui';

/** The server keeps no more of a line. */
const MOST_LETTERS = 300;

const SAYS: Record<Verdict, { readonly pick: string; readonly kept: string; readonly asks: string }> = {
  helped: { pick: 'Yes, it helped', kept: 'It helped', asks: '' },
  wrong: { pick: 'No, it is not right', kept: 'Not right', asks: 'What is not right?' },
  missed: { pick: 'No, I asked something else', kept: 'Not what I asked', asks: 'What did you want to know?' },
};
const VERDICTS = Object.keys(SAYS) as readonly Verdict[];

/** Only what the coach answered: a step of a lesson waits for the player's own answer. */
export const canBeJudged = ({ turn, parts }: AssistantItem): boolean => turn !== undefined && !parts.some((part) => part.kind === 'board' && part.event.walk);

export function Judge({ heard, onSay }: { readonly heard: Heard | null; readonly onSay: (heard: Heard | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false);
  const verdict = heard?.verdict ?? null;
  const words = heard?.words ?? null;
  const pick = (next: Verdict) => {
    if (next !== verdict) onSay({ verdict: next, words: next === 'helped' ? null : words });
    // On a phone the line waits for a press of its own, because the keyboard takes half of the screen.
    setWriting(next !== 'helped' && hasKeys());
  };
  const end = (typed: string) => {
    setWriting(false);
    const line = typed.trim() || null;
    if (verdict && line !== words) onSay({ verdict, words: line });
  };
  const items = VERDICTS.map((one) => ({ id: one, label: SAYS[one].pick, on: one === verdict, run: () => pick(one) }));
  const back = { id: 'back', label: 'Take it back', run: () => onSay(null) };
  return (
    <div
      ref={box}
      className={`heard${verdict ? ' said' : ''}`}
      onKeyDown={(event) => {
        // The arrow keys there are for the line and the menu, not for the talk.
        if ((event.target as Element).closest('form, .menu')) event.stopPropagation();
      }}
    >
      <MenuBtn title="Did this help?" bare start items={verdict ? [...items, back] : items}>
        {verdict === 'helped' ? <Icon name="check" size={14} /> : null}
        {verdict ? SAYS[verdict].kept : 'Did this help?'}
      </MenuBtn>
      {verdict && verdict !== 'helped' && !writing ? (
        <button type="button" aria-label={words ? `Change your line: ${words}` : undefined} onClick={() => setWriting(true)}>
          {words ?? 'Say why'}
        </button>
      ) : null}
      {verdict && writing ? <Why asks={SAYS[verdict].asks} words={words} onEnd={end} onLeave={() => box.current!.querySelector('button')!.focus()} /> : null}
      <span className="sr-only" role="status">{verdict ? 'Kept.' : ''}</span>
    </div>
  );
}

/** The line. Leaving it keeps what is typed, and Escape leaves it as it was. */
function Why({ asks, words, onEnd, onLeave }: {
  readonly asks: string;
  readonly words: string | null;
  readonly onEnd: (typed: string) => void;
  /** Puts the focus back, which ends it. */
  readonly onLeave: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // The keyboard of a phone leaves the talk little room, and the line stays in it.
  useEffect(() => {
    const observer = new ResizeObserver(() => form.current?.scrollIntoView({ block: 'nearest' }));
    observer.observe(form.current!.closest('.scroll')!);
    return () => observer.disconnect();
  }, []);
  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        onLeave();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || isComposing(event.nativeEvent)) return;
        event.currentTarget.reset();
        onLeave();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onEnd(field.current!.value);
      }}
    >
      <Field
        ref={field}
        bare
        label={asks}
        placeholder={asks}
        hint="Kept with this conversation, to make me better."
        defaultValue={words ?? ''}
        maxLength={MOST_LETTERS}
        autoFocus
        spellCheck
        enterKeyHint="done"
        action={<Btn look="quiet" type="submit">Save</Btn>}
      />
    </form>
  );
}
