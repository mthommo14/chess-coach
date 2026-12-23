// Brings a game that was pasted: it is read first, then one or two things are asked, and then it is on the board with its
// moves while Stockfish looks at it.
import { useState, type FormEvent, type ReactNode } from 'react';

import { api, ApiError } from '@/api/client';
import type { GameResult, ReadGame } from '@/api/types';

import { openGame, openPlayed } from '../../drive/actions';
import { messageOf } from '../../drive/walks';
import { followJob, startJob } from '../../jobs';
import { provide } from '../../resource';
import { closeOver, Over } from '../../shell/Over';
import { colorName, other } from '../../store/model';
import { Btn, Segment } from '../../ui';
import { factsOf, firstAnswers, isAnswered, outcomeOf, playersOf, sideOf, type Answers, type Who } from './add';

/** Mounted while it is open. */
export function AddGame({ onClose }: { readonly onClose: () => void }) {
  const [text, setText] = useState('');
  const [read, setRead] = useState<ReadGame | null>(null);
  const [answers, setAnswers] = useState<Answers>({ who: null, side: 'white', result: null });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** One thing at a time, and what goes wrong is said here. */
  const work = (what: () => Promise<void>) => async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await what();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const look = work(async () => {
    const found = await api.readGame(text.trim());
    if (found.id !== null) {
      await openOwn(found, found.id);
      closeOver();
      return;
    }
    setRead(found);
    setAnswers(firstAnswers(found));
  });
  const keep = work(async () => {
    if (!read || !isAnswered(answers)) return;
    const side = sideOf(answers);
    const { id, job } = await api.keepGame({ pgn: read.pgn, side, yours: answers.who !== 'neither', result: answers.result });
    followJob(job, playersOf(read));
    openPlayed(boardOf(read, id, side, answers.result), read.moves);
    closeOver();
  });

  return (
    <Over label="Paste a game" className="paste add-game" onClose={onClose}>
      {read ? (
        <form onSubmit={keep}>
          <h2>{playersOf(read)}</h2>
          <p>
            {factsOf(read)}.{read.more > 0 ? ` There were ${read.more} more in the text. This is the first.` : ''}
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
            <Btn onClick={() => setRead(null)}>Back</Btn>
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

const boardOf = (read: ReadGame, id: string, side: 'white' | 'black', result: GameResult) => ({
  id,
  time_class: 'rapid' as const,
  outcome: outcomeOf(result, side),
  color: side,
  opponent: read[other(side)] ?? colorName(other(side)),
});

/** One of the player's own games: its review when it is here, and else the game while it is fetched and looked at. */
async function openOwn(read: ReadGame, id: string) {
  try {
    const review = await api.game(id);
    provide(`game:${id}`, review);
    openGame(review);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'not_found') throw error;
    await startJob({ kind: 'game', game: id }, playersOf(read));
    openPlayed(boardOf(read, id, read.yours ?? 'white', read.result ?? '1/2-1/2'), read.moves);
  }
}
