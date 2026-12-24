// Play: a game that begins with a press on a king. What it is like is said in one sentence and chosen under the kings, and
// is the same as last time until somebody wants it otherwise. The board beside the page shows where it begins, and a piece
// that is moved there begins it too.
import { useRef, useState } from 'react';

import type { Color } from '@/api/types';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { setAppearance, useAppearance } from '../appearance';
import { PieceImage } from '../board/pieces';
import { CLOCKS } from '../board/play/clock';
import { fenOnTable, SET_UP, setUpForGame } from '../board/play/open';
import { keepWanted, want, wish, useWanted } from '../board/play/wanted';
import { againstWhom, boardFor, wishWords, type From } from '../board/play/wishes';
import { backToText } from '../coach/TextBox';
import { startGame } from '../drive/actions';
import { useStrength } from '../drive/data';
import { holdOf } from '../geometry';
import { bringBack, putAway } from '../shell/table/sheets';
import { useKept } from '../shell/table/kept';
import { useViewport } from '../shell/viewport';
import { isOver } from '../store/line';
import { colorName, START_FEN, turnOf } from '../store/model';
import { newId, useWorkspace } from '../store/workspace';
import { pickByKey, Segment, SmallBoard, Toggle } from '../ui';
import { useArrival } from './arrive';
import { Page, Section, Setting, UnderBoard } from './Page';
import { SetUp } from './play/SetUp';
import { useSight } from './sight';

export function Play() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  return (
    <div ref={place} className="play-page" {...arrival}>
      {at === SET_UP ? <SetUp /> : <NextGame />}
    </div>
  );
}

const KINGS: readonly { readonly side: Color | 'either'; readonly pieces: readonly PieceCode[]; readonly label: string }[] = [
  { side: 'white', pieces: ['wK'], label: 'White' },
  { side: 'either', pieces: ['wK', 'bK'], label: 'Either' },
  { side: 'black', pieces: ['bK'], label: 'Black' },
];

const placementOf = (fen: string) => fen.split(' ')[0];

/** Where a game can begin: at the start, from the position on the board, or from one that is set up for it. */
function useStarts() {
  const { from, own } = useWanted();
  // It stays what it was when the page was opened, because the page has a board of its own.
  const [here] = useState(fenOnTable);
  const offered = placementOf(here) !== placementOf(START_FEN) && !isOver(here) ? here : null;
  const fens: Readonly<Record<From, string | null>> = { start: START_FEN, here: offered, own };
  const chosen: From = fens[from] ? from : 'start';
  return { fens, from: chosen, fen: fens[chosen]! };
}

const either = (): Color => (Math.random() < 0.5 ? 'white' : 'black');

function NextGame() {
  const { wishes } = useWanted();
  const { fens, from, fen } = useStarts();
  const strength = useStrength().data;
  const two = wishes.against === 'person';
  const turn = turnOf(fen);

  useSight('play', { id: JSON.stringify([wishes, fen]), boards: () => [boardFor(newId(), wishes, turn, fen)] });

  const begin = (side: Color | 'either') => {
    keepWanted();
    startGame(boardFor(newId(), wishes, side === 'either' ? either() : side, fen));
    // The next thing typed is a move. On the board its letters would be those of the pages.
    requestAnimationFrame(backToText);
  };
  const begins = (side: Color) => (two ? 'At the near side' : side === turn ? 'You begin' : 'Stockfish begins');
  return (
    <Page name="Play" lead={wishWords(wishes, from)} about={two ? 'Press the king of whoever sits here, and the game begins.' : 'Press your king, and the game begins.'}>
      <UnderBoard title="Or move a piece">{two ? 'That begins the game as well.' : `That begins the game as well, and you are ${colorName(turn)}.`}</UnderBoard>
      <div className="kings" role="group" aria-label={two ? 'Who sits here' : 'Your pieces'}>
        {KINGS.filter(({ side }) => !two || side !== 'either').map(({ side, pieces, label }) => (
          <button key={side} type="button" className={`king ${side}`} onClick={() => begin(side)}>
            <span>{pieces.map((code) => <PieceImage key={code} code={code} />)}</span>
            <b>{label}</b>
            <small>{side === 'either' ? 'Leave it to chance' : begins(side)}</small>
          </button>
        ))}
      </div>
      <Against confidence={strength} />
      <Section title="From">
        <Starts fens={fens} from={from} fen={fen} />
      </Section>
      <Section title="How">
        <Setting title="Minutes each" about={wishes.clock === 'none' ? 'Take as long as you like' : 'The clock runs from the first move'}>
          <Segment label="Minutes each" value={wishes.clock} options={CLOCKS} onChange={(clock) => wish({ clock })} />
        </Setting>
        {two ? (
          <Setting title="Turn the board after each move" about="So that whoever is to move has their pieces near them">
            <Toggle label="Turn the board after each move" on={wishes.turns} onChange={(turns) => wish({ turns })} />
          </Setting>
        ) : (
          <Coaching />
        )}
      </Section>
    </Page>
  );
}

function Against({ confidence }: { readonly confidence: Parameters<typeof againstWhom>[0] }) {
  const { wishes } = useWanted();
  const opponents = againstWhom(confidence);
  const at = opponents.findIndex(({ value }) => value === wishes.against);
  return (
    <Section title="Against">
      <div className="whom" role="radiogroup" aria-label="Against whom" onKeyDown={(event) => pickByKey(event, at, opponents.length, (index) => wish({ against: opponents[index]!.value }))}>
        {opponents.map(({ value, label, detail }, index) => (
          <button key={value} type="button" role="radio" aria-checked={index === at} tabIndex={index === at ? 0 : -1} onClick={() => wish({ against: value })}>
            <b>{label}</b>
            {/* Its line is there before the words are, so that the name does not go up when they come. */}
            <small>{detail || '\u00a0'}</small>
          </button>
        ))}
      </div>
    </Section>
  );
}

const START_NAMES: Readonly<Record<From, readonly [string, string]>> = {
  start: ['The start', 'All pieces at home'],
  here: ['This position', 'The one on your board'],
  own: ['Your own position', 'Put it together on the board'],
};

function Starts({ fens, from, fen }: ReturnType<typeof useStarts>) {
  const shown = (['start', 'here', 'own'] as const).filter((one) => one !== 'here' || fens.here);
  const choose = (one: From) => {
    // There is something to set up first, and a press on the one that is chosen changes it.
    if (one === 'own' && (from === 'own' || !fens.own)) setUpForGame(fens.own ?? fen);
    else want({ from: one });
  };
  const at = shown.indexOf(from);
  return (
    <div
      className="entries begins-from"
      role="radiogroup"
      aria-label="From"
      // The arrows only go through what is there already.
      onKeyDown={(event) => pickByKey(event, at, fens.own ? shown.length : shown.length - 1, (index) => want({ from: shown[index]! }))}
    >
      {shown.map((one, index) => (
        <button key={one} type="button" role="radio" className={`item${index === at ? ' on' : ''}`} aria-checked={index === at} tabIndex={index === at || (one === 'own' && !fens.own) ? 0 : -1} onClick={() => choose(one)}>
          <SmallBoard size={56} fen={fens[one] ?? EMPTY_BOARD} flip={fens[one] !== null && one !== 'start' && turnOf(fens[one]) === 'black'} />
          <span className="grow">
            <b>{START_NAMES[one][0]}</b>
            <small>{one === 'own' && fens.own ? (from === 'own' ? 'Press again to change it' : 'The one you set up') : START_NAMES[one][1]}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
const EMPTY_BOARD = '8/8/8/8/8/8/8/8 w - - 0 1';

/** The same as "Speaks up" under You, and the coach's sheet goes with it, so that a silent game is a board and its moves. */
function Coaching() {
  const { speaksUp } = useAppearance();
  const open = useKept().talk.open;
  // Only a table has a sheet to put away.
  const table = holdOf(useViewport()) === 'table';
  const quiet = `Says nothing unless you ask${table && !open ? ', and its sheet is put away' : ''}`;
  const choose = (beside: boolean) => {
    setAppearance({ speaksUp: beside });
    if (table && beside !== open) (beside ? bringBack : putAway)('talk');
  };
  return (
    <Setting title="The coach" about={speaksUp ? 'Speaks up when it can help' : quiet}>
      <Segment
        label="The coach"
        // Somebody can have put only the sheet away, or only the words, and then it is neither.
        value={speaksUp && (open || !table) ? 'beside' : speaksUp || (open && table) ? null : 'silent'}
        options={[{ value: 'beside', label: 'Beside you' }, { value: 'silent', label: 'Silent' }]}
        onChange={(choice) => choose(choice === 'beside')}
      />
    </Setting>
  );
}
