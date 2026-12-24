// The answers to press, on top of the text box. They are never the only way: whatever is typed is an answer too.
import { useLayoutEffect, useRef, useState } from 'react';

import type { Choices as Offer } from '../store/model';
import { useNumberKeys } from './numberKeys';

export function Choices<One extends Offer>({ choices, own = false, question = null, waits = false, onChoose }: {
  readonly choices: One | null;
  /** What the app offers by itself. Nobody was asked anything, so it is one quiet row and not a list to choose from. */
  readonly own?: boolean;
  /** What the coach's words ask when `prompt` does not. It is repeated here on a low phone, where the words may have no room. */
  readonly question?: string | null;
  /** Nothing goes on before one of them is chosen. On a phone other things then make room for the coach's words. */
  readonly waits?: boolean;
  /** `typed` when it was chosen by its number in the text box, which has to go from there. */
  readonly onChoose: (choice: One['options'][number], typed: boolean) => void;
}) {
  // What was on show stays while it goes away.
  const [kept, setKept] = useState(choices);
  const [quiet, setQuiet] = useState(own);
  const [pressed, setPressed] = useState<number | null>(null);
  if (choices && choices !== kept) {
    setKept(choices);
    setQuiet(own);
    setPressed(null);
  }
  const row = useRef<HTMLDivElement>(null);
  // Where they are one row that is pushed sideways, new ones begin at the first.
  useLayoutEffect(() => {
    if (row.current) row.current.scrollLeft = 0;
  }, [kept]);
  const press = (index: number, typed = false) => {
    const option = choices?.options[index];
    if (!option) return;
    setPressed(index);
    onChoose(option, typed);
  };
  const aimed = useNumberKeys(choices?.options.map(({ label }) => label) ?? [], press);
  if (!kept) return null;
  return (
    <div className={`answers${choices ? '' : ' gone'}`} data-waits={(waits && choices !== null) || undefined} inert={!choices} onTransitionEnd={() => choices || setKept(null)}>
      <div>
        <div className={quiet ? 'ask own' : 'ask'} role="group" aria-label={kept.prompt ?? question ?? 'Answers'}>
          {kept.prompt ? <h3>{kept.prompt}</h3> : question ? <h3 className="again" aria-hidden>{question}</h3> : null}
          <div ref={row} className="opts">
            {kept.options.map((option, index) => (
              <button key={index} type="button" className={`opt${pressed === index || aimed === index ? ' pressed' : ''}`} data-tip={quiet ? option.label : undefined} data-key={quiet ? index + 1 : undefined} onClick={() => press(index)}>
                {quiet ? null : <kbd aria-hidden>{index + 1}</kbd>}
                <span>
                  {option.label}
                  {option.detail ? <small>{option.detail}</small> : null}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
