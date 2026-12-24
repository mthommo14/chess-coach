// Setting up a position: the leaf beside the big board that it is put together on (board/play/SetBoard.tsx). The pieces lie
// under the board, or on a phone at the top of the leaf, and here is what a position has besides its pieces.
import { use, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance, wornColor } from '../../appearance';
import { take } from '../../board/play/carrying';
import { newGameFrom, fenOnTable } from '../../board/play/open';
import { PieceImage, pieceName } from '../../board/pieces';
import { beginSetting, changed, ready, setSetting, settingGoal, undone, useSetting, type Tool } from '../../board/play/setting';
import { allows, EMPTY, endOf, fenOf, FULL, possible, problemOf, readSetup, RIGHTS, setupFrom, toggle, type Setup } from '../../board/play/setup';
import { flip, leaveLibrary, pasteBoard } from '../../drive/actions';
import { holdOf } from '../../geometry';
import { Icon } from '../../Icon';
import { useViewport } from '../../shell/viewport';
import { colorName, turnOf } from '../../store/model';
import { usePick } from '../../store/pick';
import { positionBoard } from '../../store/play';
import { tintOf } from '../../store/threads';
import { newId, useBoard, workspace } from '../../store/workspace';
import { Btn, Field, Segment, SideSquare, useStops } from '../../ui';
import { Back } from '../Back';
import { Page, Section, Setting, UnderPlace } from '../Page';
import { useSight } from '../sight';

const KINDS = ['K', 'Q', 'R', 'B', 'N', 'P'] as const;
const TURNS = [
  { value: 'white', label: <><SideSquare color="white" />White</> },
  { value: 'black', label: <><SideSquare color="black" />Black</> },
] as const;

const lay = (setup: Setup) => setSetting((now) => changed(now, setup));

export function SetUp() {
  const { setup, past } = useSetting();
  const table = holdOf(useViewport()) === 'table';
  const under = use(UnderPlace);
  const [there] = useState(fenOnTable);
  // Who came by the address, or after the page was loaded again, begins with what is on the board of the thread.
  useLayoutEffect(() => {
    if (Object.keys(setup.pieces).length === 0) beginSetting(there, settingGoal());
    // Only once: an empty board can be what is wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // It lies as whoever is to move sees it, until it is turned. "Your own position" can begin with the start of a game, where
  // White is to move, while Black is in the thread.
  const [orientation] = useState(() => (Object.keys(setup.pieces).length === 0 ? turnOf(there) : setup.turn));
  useSight('play', { id: 'setup', boards: () => [positionBoard(newId(), there, { orientation })] });

  const fen = fenOf(setup);
  const blank = Object.keys(setup.pieces).length === 0;
  const problem = problemOf(setup);
  const ended = problem === null ? endOf(setup) : null;
  const says = blank ? 'Take pieces from the trays, and put them on the board.' : (problem ?? ended ?? `${colorName(setup.turn)} is to move.`);

  const putOnBoard = () => {
    const { orientation } = workspace.onShow();
    leaveLibrary();
    pasteBoard(fen);
    // It is seen from the side it was put together from.
    if (workspace.onShow().orientation !== orientation) flip();
  };
  const toBoard = (look: 'ink' | 'quiet') => <Btn key="board" look={look} disabled={problem !== null} onClick={putOnBoard}>Study it</Btn>;
  const toGame = (look: 'ink' | 'quiet') => <Btn key="game" look={look} disabled={problem !== null || ended !== null} onClick={() => newGameFrom(fen)}>Play from here</Btn>;
  return (
    <>
      {/* On a table they lie under the board. A phone has the board over the page, so there they come first. */}
      {table ? under && createPortal(<Trays />, under) : <Trays />}
      <Back view="play">Play</Back>
      <Page lead="Set up a position" about={<span role="status">{says}</span>} acts={settingGoal() === 'game' ? [toGame('ink'), toBoard('quiet')] : [toBoard('ink'), toGame('quiet')]}>
        <Section title="Begin with">
          <div className="fills">
            <Btn look="quiet" disabled={blank} onClick={() => lay(EMPTY)}>An empty board</Btn>
            <Btn look="quiet" onClick={() => lay(FULL)}>All the pieces</Btn>
            {there.split(' ')[0] === fenOf(FULL).split(' ')[0] ? null : <Btn look="quiet" onClick={() => lay(setupFrom(there))}>The board as it was</Btn>}
            <Btn icon="undo-2" disabled={past.length === 0} onClick={() => setSetting(undone)}>Undo</Btn>
          </div>
        </Section>
        <Section title="The next move">
          <Setting title="Who is to move">
            <Segment label="Who is to move" value={setup.turn} options={TURNS} onChange={(turn) => lay({ ...setup, turn })} />
          </Setting>
          <Rights setup={setup} />
        </Section>
        <AsText fen={fen} />
        {table ? <p className="about keys-of">With the keyboard, go to a square and type the letter of a piece: N is a white knight, and N again a black one. The right mouse button takes a piece away.</p> : null}
      </Page>
    </>
  );
}

/** The pieces to take, as large as those on the board, and what takes one away. */
function Trays() {
  const { tool } = useSetting();
  const { orientation } = useBoard();
  const wood = wornColor(useAppearance(), usePick(tintOf));
  // The far side's lie above, as they do on the board.
  const sides = orientation === 'white' ? (['b', 'w'] as const) : (['w', 'b'] as const);
  return (
    <div
      className="trays"
      data-thread={wood}
      role="group"
      aria-label="Pieces to put on the board"
      onKeyDown={(event) => {
        // The piece that is ready goes back first, and the page only after it.
        if (event.key !== 'Escape' || !tool) return;
        setSetting((now) => ({ ...now, tool: null }));
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {sides.map((side) => <Tray key={side} side={side} tool={tool} />)}
      <button type="button" className="off" aria-pressed={tool === 'none'} onClick={() => setSetting((now) => ready(now, 'none'))}>
        <Icon name="x" size={20} />
        Take away
      </button>
    </div>
  );
}

/** The pieces of one side: one stop of the Tab key, at the piece that is ready to be put down. */
function Tray({ side, tool }: { readonly side: 'w' | 'b'; readonly tool: Tool }) {
  const codes = KINDS.map((kind): PieceCode => `${side}${kind}`);
  const { list, stop } = useStops(codes.length, codes.findIndex((code) => code === tool));
  return (
    <div role="group" aria-label={side === 'w' ? 'White pieces' : 'Black pieces'} {...list}>
      {codes.map((code, index) => (
        <button
          key={code}
          type="button"
          aria-label={pieceName(code)}
          aria-pressed={tool === code}
          onPointerDown={(event) => event.button === 0 && take(event, code, null)}
          // A press with the pointer has been dealt with when it was let go.
          onClick={(event) => event.detail === 0 && setSetting((now) => ready(now, code))}
          onContextMenu={(event) => event.preventDefault()}
          {...stop(index)}
        >
          <PieceImage code={code} />
        </button>
      ))}
    </div>
  );
}

function Rights({ setup }: { readonly setup: Setup }): ReactNode {
  const can = possible(setup);
  return (
    <Setting title="Who can still castle" about={can.length === 0 ? 'Nobody, without a king and a rook at home' : undefined}>
      <div className="rights" role="group" aria-label="Who can still castle">
        {RIGHTS.filter(({ right }) => can.includes(right)).map(({ right, label }) => (
          <button key={right} type="button" role="checkbox" aria-checked={allows(setup, right)} onClick={() => lay(toggle(setup, right))}>
            <i>{allows(setup, right) ? <Icon name="check" size={14} /> : null}</i>
            {label}
          </button>
        ))}
      </div>
    </Setting>
  );
}

/** The position as it is written, for who has one to paste. What is typed goes on the board as soon as it is one. */
function AsText({ fen }: { readonly fen: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const none = typed !== null && typed.trim() !== '' && readSetup(typed) === null;
  return (
    <Section title="As text">
      <Field
        ref={box}
        label="The position as a FEN"
        bare
        value={typed ?? fen}
        problem={none ? 'This is not a position yet.' : null}
        onFocus={() => box.current!.select()}
        onChange={(event) => {
          setTyped(event.target.value);
          const read = readSetup(event.target.value);
          if (read) lay(read);
        }}
        onBlur={() => setTyped(null)}
      />
    </Section>
  );
}
