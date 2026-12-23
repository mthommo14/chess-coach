// The answers to press, on top of the text box. They are never the only way: whatever is typed is an answer too.
import { useState } from 'react';

import type { Choices as Offer } from '../store/model';
import { useNumberKeys } from './numberKeys';

export function Choices<One extends Offer>({ choices, onChoose }: { readonly choices: One | null; readonly onChoose: (choice: One['options'][number]) => void }) {
  // What was on show stays while it goes away.
  const [kept, setKept] = useState(choices);
  const [pressed, setPressed] = useState<number | null>(null);
  if (choices && choices !== kept) {
    setKept(choices);
    setPressed(null);
  }
  const press = (index: number) => {
    const option = choices?.options[index];
    if (!option) return;
    setPressed(index);
    onChoose(option);
  };
  useNumberKeys(choices?.options.length ?? 0, press);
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
