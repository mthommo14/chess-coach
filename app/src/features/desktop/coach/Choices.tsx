// The answers to press, on top of the text box. They are never the only way: whatever is typed is an answer too.
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import type { Choices as Offer } from '../store/model';
import { useNumberKeys } from './numberKeys';

/** How many letters the longer line has when these words stand in two, as even as they go. */
export function halfOf(words: string): number {
  const ends = [...words.matchAll(/ /g)].map(({ index }) => index);
  return Math.min(words.length, ...ends.map((end) => Math.max(end, words.length - end - 1)));
}

export function Choices<One extends Offer>({ choices, own = false, question = null, waits = false, opens, onChoose }: {
  readonly choices: One | null;
  /** What the app offers by itself. Nobody was asked anything, so it is one quiet row and not a list to choose from. */
  readonly own?: boolean;
  /** What the coach's words ask when `prompt` does not. It is repeated here on a low phone, where the words may have no room. */
  readonly question?: string | null;
  /** Nothing goes on before one of them is chosen. On a phone other things then make room for the coach's words. */
  readonly waits?: boolean;
  /** The small menu that one of them opens at its place, by its id. Nothing is chosen until something is chosen there. */
  readonly opens?: (choice: One['options'][number]) => string | undefined;
  /** `at` is what was pressed, and `typed` says that it was by its number in the text box, which has to go from there. */
  readonly onChoose: (choice: One['options'][number], at: Element, typed: boolean) => void;
}) {
  // What was on show stays while it goes away.
  const [kept, setKept] = useState(choices);
  const [quiet, setQuiet] = useState(own);
  const [taken, setTaken] = useState<number | null>(null);
  if (choices && choices !== kept) {
    setKept(choices);
    setQuiet(own);
    setTaken(null);
  }
  const row = useRef<HTMLDivElement>(null);
  // Where they are one row that is pushed sideways, new ones begin at the first, and the end fades while there is more behind
  // it. A scroll timeline did that until the app was loaded anew: the row was empty at first, and for Chrome it was at its end
  // from then on.
  useLayoutEffect(() => {
    const line = row.current;
    if (!line) return undefined;
    line.scrollLeft = 0;
    const fade = () => line.style.setProperty('--more', `${Math.min(48, Math.max(0, line.scrollWidth - line.clientWidth - line.scrollLeft))}px`);
    fade();
    line.addEventListener('scroll', fade, { passive: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fade);
    for (const one of [line, ...line.children]) sizes?.observe(one);
    return () => {
      line.removeEventListener('scroll', fade);
      sizes?.disconnect();
    };
  }, [kept]);
  const inBox = useRef(false);
  const press = (index: number, at: Element) => {
    const typed = inBox.current;
    inBox.current = false;
    const option = choices?.options[index];
    if (!option) return;
    if (!opens?.(option)) setTaken(index);
    onChoose(option, at, typed);
  };
  // By its number it is pressed as by hand, so that what it opens does so at its place.
  const aimed = useNumberKeys(choices?.options.map(({ label }) => label) ?? [], (index, typed) => {
    inBox.current = typed;
    (row.current!.children[index] as HTMLElement).click();
  });
  if (!kept) return null;
  return (
    <div className={`answers${choices ? '' : ' gone'}`} data-waits={(waits && choices !== null) || undefined} inert={!choices} onTransitionEnd={() => choices || setKept(null)}>
      <div>
        <div className={quiet ? 'ask own' : 'ask'} role="group" aria-label={kept.prompt ?? question ?? 'Answers'}>
          {kept.prompt ? <h3>{kept.prompt}</h3> : question ? <h3 className="again" aria-hidden>{question}</h3> : null}
          <div ref={row} className="opts">
            {kept.options.map((option, index) => (
              <button key={index} type="button" className={`opt${taken === index || aimed === index ? ' pressed' : ''}`} style={{ '--half': halfOf(option.label) } as CSSProperties} data-tip={quiet ? option.label : undefined} data-key={quiet ? index + 1 : undefined} popoverTarget={opens?.(option)} aria-haspopup={opens?.(option) ? 'menu' : undefined} onClick={(event) => press(index, event.currentTarget)}>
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
