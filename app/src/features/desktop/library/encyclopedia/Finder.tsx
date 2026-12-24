// The box to look something up in, and what was found under it. The first thing found is one press of Enter away.
import '../../styles/encyclopedia.css';

import { useEffect, useRef, type KeyboardEvent } from 'react';

import type { EncyclopediaFound, NoteSummary } from '@/api/types';
import { formatLine } from '@/features/puzzle/moveText';

import { ask, teach } from '../../drive/actions';
import { Icon } from '../../Icon';
import { openingName } from '../../shell/find';
import { isComposing } from '../../shell/keymap';
import { START_FEN } from '../../store/model';
import { Blank, Btn, Failed, Field, IconBtn, Skeleton } from '../../ui';
import { Rows, Section } from '../Page';
import { EXAMPLES, foundWords } from './shelf';
import type { useFinding } from './useFinding';

interface ForNotes {
  /** What stands at the right of a note. */
  readonly endOf: (note: NoteSummary) => string | undefined;
  /** The note that is on the board. */
  readonly shown: string | null;
  readonly onPoint: (note: NoteSummary) => void;
  readonly onNote: (note: NoteSummary) => void;
}

export function Finder({ finding, label, ...notes }: ForNotes & { readonly finding: ReturnType<typeof useFinding>; readonly label: string }) {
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
  return (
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
      {about ? null : (
        <p className="examples">
          Such as{' '}
          {EXAMPLES.map((example, index) => (
            <span key={example}>
              {index === EXAMPLES.length - 1 ? 'or ' : ''}
              <button type="button" onClick={() => put(example)}>{example}</button>
              {index < EXAMPLES.length - 1 ? ', ' : '.'}
            </span>
          ))}
        </p>
      )}
      <span className="sr-only" role="status">{about && answer ? foundWords(answer.data) : ''}</span>
      {about === '' ? null : (
        <div className="results">
          {failed ? <Failed onRetry={again}>The encyclopedia did not answer.</Failed> : answer ? <Found found={answer.data} about={answer.words} {...notes} /> : <Skeleton label="Looking it up" rows={3} />}
        </div>
      )}
    </div>
  );
}

function Found({ found: { notes, openings }, about, endOf, shown, onPoint, onNote }: ForNotes & { readonly found: EncyclopediaFound; readonly about: string }) {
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
      {notes.length > 0 ? (
        <Rows
          label="What was found"
          rows={notes.map((note) => ({ id: note.id, title: note.title, detail: note.about, end: endOf(note), current: note.id === shown, onClick: () => onNote(note) }))}
          onPoint={(id) => onPoint(notes.find((note) => note.id === id)!)}
        />
      ) : null}
      {openings.length > 0 ? (
        <Section title="Openings to learn">
          <Rows
            label="Openings to learn"
            rows={openings.map(({ name, moves }) => {
              const { short, family } = openingName(name);
              return { id: name, title: short, detail: formatLine(START_FEN, moves), label: `${short}${family ? `, ${family}` : ''}`, onClick: () => teach({ opening: name }, short) };
            })}
          />
        </Section>
      ) : null}
    </>
  );
}
