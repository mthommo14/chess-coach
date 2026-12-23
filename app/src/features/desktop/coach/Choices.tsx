// The answers to press, on top of the text box. They are never the only way: whatever is typed is an answer too.
import { useEffect, useState } from 'react';

import type { Choices as Offer } from '../store/model';

const isWrittenIn = (target: EventTarget | null) => {
  const text = (target as Partial<HTMLInputElement> | null)?.value;
  return typeof text === 'string' && text !== '';
};

/** Which answer a key is: 1 to 5 when nothing is being typed, and with Alt always. Null for any other key. */
export function answerOfKey(event: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>, count: number): number | null {
  // With Alt some keyboards write another sign, so it goes by the key and not by what it writes.
  const number = Number(/^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1] ?? 0);
  if (number === 0 || number > count || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return event.altKey || !isWrittenIn(event.target) ? number - 1 : null;
}

export function Choices<One extends Offer>({ choices, onChoose }: { readonly choices: One | null; readonly onChoose: (choice: One['options'][number]) => void }) {
  // What was on show stays while it goes away.
  const [kept, setKept] = useState(choices);
  const [pressed, setPressed] = useState<number | null>(null);
  if (choices && choices !== kept) {
    setKept(choices);
    setPressed(null);
  }
  const press = (index: number) => {
    setPressed(index);
    onChoose(choices!.options[index]!);
  };
  useEffect(() => {
    if (!choices) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || document.querySelector(':popover-open, dialog[open]')) return;
      const index = answerOfKey(event, choices.options.length);
      if (index === null) return;
      event.preventDefault();
      setPressed(index);
      onChoose(choices.options[index]!);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [choices, onChoose]);
  if (!kept) return null;
  return (
    <div className={`answers${choices ? '' : ' gone'}`} inert={!choices} onTransitionEnd={() => choices || setKept(null)}>
      <div>
        <div className="ask" role="group" aria-label={kept.prompt ?? 'Answers'}>
          {kept.prompt ? <h3>{kept.prompt}</h3> : null}
          {kept.options.map((option, index) => (
            <button key={index} type="button" className={`opt${pressed === index ? ' pressed' : ''}`} onClick={() => press(index)}>
              <kbd aria-hidden>{index + 1}</kbd>
              <span>
                {option.label}
                {option.detail ? <small>{option.detail}</small> : null}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
