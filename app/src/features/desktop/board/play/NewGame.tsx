// A new game: against whom, with which side, and by the clock or not. Mounted while it is open.
import { useId, useState, type ReactNode } from 'react';

import { startGame } from '../../drive/actions';
import { useStrength } from '../../drive/data';
import { closeOver, Over } from '../../shell/Over';
import { isOver, shownFen } from '../../store/line';
import { START_FEN } from '../../store/model';
import { newId, useBoard } from '../../store/workspace';
import { Btn, pickByKey, Segment, SideSquare } from '../../ui';
import { CLOCKS } from './clock';
import { closeForBoard } from './open';
import { againstWhom, boardFor, FIRST_WISHES, isSetUp, type Wishes } from './wishes';

const SIDES = [
  { value: 'white', label: <><SideSquare color="white" />White</> },
  { value: 'black', label: <><SideSquare color="black" />Black</> },
  { value: 'either', label: 'Either' },
] as const;

/** `fen` is a position that was set up for this game. `two` when two people here want to play. */
export function NewGame({ fen, two: forTwo, onClose }: { readonly fen: string | null; readonly two: boolean; readonly onClose: () => void }) {
  const board = useBoard();
  const [wishes, setWishes] = useState<Wishes>(forTwo ? { ...FIRST_WISHES, against: 'person' } : FIRST_WISHES);
  // The position on the board is offered where a game can begin from it.
  const shown = shownFen(board);
  const here = fen ?? (shown.split(' ')[0] === START_FEN.split(' ')[0] || isOver(shown) ? null : shown);
  const [from, setFrom] = useState<'start' | 'here'>(fen || (here && isSetUp(board)) ? 'here' : 'start');
  const opponents = againstWhom(useStrength().data?.level ?? null);
  const at = opponents.findIndex(({ value }) => value === wishes.against);
  const two = wishes.against === 'person';
  const wish = (change: Partial<Wishes>) => setWishes({ ...wishes, ...change });

  const begin = () => {
    startGame(boardFor(newId(), wishes, from === 'here' ? here : null, Math.random()));
    closeForBoard();
  };
  return (
    <Over label="A new game" className="new-game" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          begin();
        }}
        onKeyDown={(event) => {
          // The arrows have chosen already, so Enter goes on from there.
          if (event.key !== 'Enter' || (event.target as HTMLElement).role !== 'radio') return;
          event.preventDefault();
          begin();
        }}
      >
        <h2>A new game</h2>
        <div className="whom" role="radiogroup" aria-label="Against whom" onKeyDown={(event) => pickByKey(event, at, opponents.length, (index) => wish({ against: opponents[index]!.value }))}>
          {opponents.map(({ value, label, detail }) => (
            <button key={value} type="button" role="radio" aria-checked={value === wishes.against} tabIndex={value === wishes.against ? 0 : -1} autoFocus={value === wishes.against} onClick={() => wish({ against: value })}>
              <b>{label}</b>
              <small>{detail}</small>
            </button>
          ))}
        </div>
        <div className="how">
          {two ? (
            <Switch label="Turn the board after each move" on={wishes.turns} onChange={(turns) => wish({ turns })} />
          ) : (
            <Asked label="Your side">
              <Segment label="Your side" value={wishes.side} options={SIDES} onChange={(side) => wish({ side })} />
            </Asked>
          )}
          <Asked label="Minutes each">
            <Segment label="Minutes each" value={wishes.clock} options={CLOCKS} onChange={(clock) => wish({ clock })} />
          </Asked>
          {here ? (
            <Asked label="From">
              <Segment label="From" value={from} options={[{ value: 'start', label: 'The start' }, { value: 'here', label: fen ? 'Your position' : 'This position' }]} onChange={setFrom} />
            </Asked>
          ) : null}
        </div>
        <div className="acts">
          <Btn type="submit" look="ink">Begin</Btn>
          <Btn onClick={closeOver}>Cancel</Btn>
        </div>
      </form>
    </Over>
  );
}

const Asked = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="asked">
    <b>{label}</b>
    {children}
  </div>
);

function Switch({ label, on, onChange }: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="set">
      <span>
        <b id={id}>{label}</b>
      </span>
      <button type="button" className="toggle" role="switch" aria-labelledby={id} aria-checked={on} onClick={() => onChange(!on)} />
    </div>
  );
}
