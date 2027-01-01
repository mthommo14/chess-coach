// Brings a game that was pasted: it is read first, then one or two things are asked, and then it is on the board with its
// moves while Stockfish looks at it.
import { useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { api } from '@/api/client';
import type { GameResult, ReadGame } from '@/api/types';

import { keepRead, openOwn } from '../../drive/keep';
import { messageOf } from '../../drive/walks';
import { closeOver, Over } from '../../shell/Over';
import { colorName } from '../../store/model';
import { Btn, Segment } from '../../ui';
import { factsOf, firstAnswers, isAnswered, playersOf, type Answers, type Who } from './add';

/** Mounted while it is open. */
export function AddGame({ known, onClose }: {
  /** The game when it is read already, and the board it is on. */
  readonly known?: { readonly read: ReadGame; readonly board: string };
  readonly onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [read, setRead] = useState<ReadGame | null>(known?.read ?? null);
  const [answers, setAnswers] = useState<Answers>(known ? firstAnswers(known.read) : { who: null, side: 'white', result: null });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** One thing at a time, and what goes wrong is said here. The window closes when `what` says that all is done. */
  const work = (what: (dialog: HTMLElement | null) => Promise<boolean>) => async (event: FormEvent) => {
    event.preventDefault();
    // The event forgets it as soon as there is something to wait for.
    const { currentTarget } = event;
    setBusy(true);
    setProblem(null);
    try {
      if (await what(currentTarget.closest('dialog'))) closeOver({ currentTarget });
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const look = work(async (dialog) => {
    const found = await api.readGame(text.trim());
    if (found.id !== null && (await openOwn(found, found.id, null))) {
      return true;
    }
    flushSync(() => {
      setRead(found);
      setAnswers(firstAnswers(found));
    });
    // The button that was pressed went with its form, and the first question is the next thing.
    dialog?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus();
    return false;
  });
  const keep = work(async () => {
    if (!read || !isAnswered(answers)) return false;
    await keepRead(read, answers, known?.board ?? null);
    return true;
  });

  return (
    <Over label="Paste a game" className="paste add-game" onClose={onClose}>
      {read ? (
        <form onSubmit={keep}>
          <h2>{playersOf(read)}</h2>
          <p>
            {factsOf(read)}.{read.more > 0 ? ` This is the first of ${read.more + 1} games in the text.` : ''}
          </p>
          <Ask question="Which one were you?" options={[{ value: 'white', label: read.white ?? 'White' }, { value: 'black', label: read.black ?? 'Black' }, { value: 'neither', label: 'Neither' }]} value={answers.who} onChange={(who: Who) => setAnswers({ ...answers, who })} />
          {answers.who === 'neither' ? (
            <Ask question="Whose side shall we take?" options={(['white', 'black'] as const).map((side) => ({ value: side, label: colorName(side) }))} value={answers.side} onChange={(side) => setAnswers({ ...answers, side })} />
          ) : null}
          {read.result === null ? (
            <Ask question="How did it end?" options={RESULTS} value={answers.result} onChange={(result) => setAnswers({ ...answers, result })} />
          ) : null}
          {problem ? <p role="alert">{problem}</p> : null}
          <div className="acts">
            <Btn type="submit" look="ink" busy={busy} disabled={!isAnswered(answers)}>Look at it</Btn>
            {known ? <Btn onClick={closeOver}>Cancel</Btn> : <Btn onClick={() => setRead(null)}>Back</Btn>}
          </div>
        </form>
      ) : (
        <form onSubmit={look}>
          <h2>
            <label htmlFor="pasted-game">Paste a game</label>
          </h2>
          <div className="box">
            <textarea
              id="pasted-game"
              rows={6}
              autoFocus
              spellCheck={false}
              placeholder="1. e4 e5 2. Nf3 Nc6"
              value={text}
              aria-invalid={problem ? true : undefined}
              aria-describedby="pasted-game-about"
              onChange={(event) => {
                setText(event.target.value);
                setProblem(null);
              }}
            />
          </div>
          <p id="pasted-game-about" role={problem ? 'alert' : undefined}>
            {problem ?? 'The moves of a game (PGN), or the address of one on Chess.com or Lichess.'}
          </p>
          <div className="acts">
            <Btn type="submit" look="ink" busy={busy} disabled={text.trim() === ''}>Go on</Btn>
            <Btn onClick={closeOver}>Cancel</Btn>
          </div>
        </form>
      )}
    </Over>
  );
}

const RESULTS: readonly { readonly value: GameResult; readonly label: string }[] = [
  { value: '1-0', label: 'White won' },
  { value: '1/2-1/2', label: 'A draw' },
  { value: '0-1', label: 'Black won' },
];

function Ask<T extends string>({ question, options, value, onChange }: {
  readonly question: string;
  readonly options: readonly { readonly value: T; readonly label: ReactNode }[];
  readonly value: T | null;
  readonly onChange: (value: T) => void;
}) {
  return (
    <div className="asked">
      <b>{question}</b>
      <Segment label={question} value={value} options={options} onChange={onChange} />
    </div>
  );
}
