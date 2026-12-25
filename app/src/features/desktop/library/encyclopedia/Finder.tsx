// The box to look something up in, and what was found under it. The first thing found is one press of Enter away.
import { Fragment, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { formatLine } from '@/features/puzzle/moveText';

import { endOfLine } from '../../coach/moves';
import { ask } from '../../drive/actions';
import { Icon } from '../../Icon';
import { openingName } from '../../shell/find';
import { isComposing } from '../../shell/keymap';
import { START_FEN } from '../../store/model';
import { Blank, Btn, Failed, Field, IconBtn } from '../../ui';
import { useStepOut } from '../out';
import { Coming, Entries, Section } from '../Page';
import { teachPress } from '../teach';
import { EXAMPLES, foundWords } from './shelf';
import type { useFinding } from './useFinding';

type Finding = Pick<ReturnType<typeof useFinding>, 'words' | 'answer' | 'failed' | 'type' | 'again'>;

/** What was found among the notes, as the page around it opens them. */
interface Notes {
  readonly entries: Parameters<typeof Entries>[0]['entries'];
  readonly onPoint: (id: string) => void;
}

/** `children` is what the page has while nothing is looked up. */
export function Finder({ finding, label, examples = false, onOut = null, children, ...notes }: Notes & {
  readonly finding: Finding;
  readonly label: string;
  /** Says in which words one can ask. */
  readonly examples?: boolean;
  /** The step out of the page it stands on, which has no way back over its title. What is looked up is left before that. */
  readonly onOut?: (() => void) | null;
  readonly children?: ReactNode;
}) {
  const { words, answer, failed, type, again } = finding;
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  /** Enter was pressed before the answer was here. */
  const early = useRef(false);
  const about = words.trim();
  const firstFound = () => root.current?.querySelector<HTMLElement>('.results [data-stop]');
  useEffect(() => {
    if (early.current && answer?.words === about) {
      early.current = false;
      firstFound()?.click();
    }
  }, [answer, about]);
  const write = (typed: string) => {
    early.current = false;
    type(typed);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (about === '' || isComposing(event.nativeEvent)) return;
    if (event.key === 'ArrowDown') firstFound()?.focus();
    else if (event.key === 'Enter') {
      if (answer?.words === about) firstFound()?.click();
      else early.current = true;
    } else if (event.key === 'Escape') {
      write('');
      event.stopPropagation();
    } else return;
    event.preventDefault();
  };
  const put = (typed: string) => {
    write(typed);
    box.current?.focus();
  };
  useStepOut(about ? () => put('') : onOut);
  return (
    <>
      <div ref={root} className="lookup">
        <Field
          ref={box}
          label={label}
          bare
          role="searchbox"
          enterKeyHint="search"
          placeholder={label}
          maxLength={200}
          value={words}
          onChange={(event) => write(event.target.value)}
          onKeyDown={onKeyDown}
          action={about ? <IconBtn icon="x" label="Clear" onClick={() => put('')} /> : <span className="glass"><Icon name="search" size={18} /></span>}
        />
        {about || !examples ? null : (
          <p className="examples">
            Such as{' '}
            {EXAMPLES.map((example, index) => (
              <Fragment key={example}>
                {index === 0 ? null : ' '}
                <span>
                  {index === EXAMPLES.length - 1 ? 'or ' : ''}
                  <button type="button" onClick={() => put(example)}>{example}</button>
                  {index < EXAMPLES.length - 1 ? ',' : '.'}
                </span>
              </Fragment>
            ))}
          </p>
        )}
        <span className="sr-only" role="status">{about && answer ? foundWords(answer.data) : ''}</span>
        {about === '' ? null : (
          <div className="results">
            {failed ? <Failed onRetry={again}>The encyclopedia did not answer.</Failed> : answer ? <Found found={answer.data} about={answer.words} {...notes} /> : <Coming what="entries" count={4} label="Looking it up" />}
          </div>
        )}
      </div>
      {about ? null : children}
    </>
  );
}

function Found({ found: { notes, openings }, about, entries, onPoint }: Notes & { readonly found: NonNullable<Finding['answer']>['data']; readonly about: string }) {
  if (notes.length + openings.length === 0) {
    return (
      <Blank
        title="Nothing here is about that."
        detail="Say it in other words, or ask the coach."
        action={
          <Btn look="ink" onClick={() => ask(about)}>
            Ask the coach
          </Btn>
        }
      />
    );
  }
  return (
    <>
      {entries.length > 0 ? <Entries label="What was found" entries={entries} onPoint={onPoint} /> : null}
      {openings.length > 0 ? (
        <Section title="Openings to learn">
          <Entries
            label="Openings to learn"
            entries={openings.map(({ name, moves }) => {
              const { short, family } = openingName(name);
              const fen = endOfLine({ start: START_FEN, moves });
              const { opens, run } = teachPress({ opening: name }, short, { fen, orientation: 'white' });
              return { id: name, title: short, detail: formatLine(START_FEN, moves), fen, label: `${short}${family ? `, ${family}` : ''}`, opens, onClick: run };
            })}
          />
        </Section>
      ) : null}
    </>
  );
}
