// How the app looks and how the coach behaves. Every choice shows on the board beside it at once.
import { evaluationFor, PIECE_SETS, setAppearance, TABLES, useAppearance, wornColor, type PieceSet, type Table } from '../../appearance';
import { PieceImage } from '../../board/pieces';
import { usePlayer } from '../../drive/data';
import { SmallBoard } from '../../Mini';
import { tintOf } from '../../store/threads';
import { useWorkspace } from '../../store/workspace';
import { THREAD_COLORS, type ThreadColor } from '../../threads';
import { Figurine, pickByKey, Segment, Toggle } from '../../ui';
import { Section, Setting } from '../Page';

const TABLE_NAMES: Record<Table, string> = { green: 'Green', slate: 'Slate', oak: 'Oak', paper: 'Paper' };
const PIECE_NAMES: Record<PieceSet, string> = { classic: 'Classic', flat: 'Flat', chessnut: 'Chessnut', celtic: 'Celtic', fantasy: 'Fantasy', spatial: 'Spatial' };
const colorName = (color: ThreadColor) => color[0]!.toUpperCase() + color.slice(1);
/** A position with enough on it to tell two colours apart: the start, one move on. */
const EXAMPLE = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const BOARDS = ['threads', ...THREAD_COLORS] as const;

/** The same move, as it is written with each choice. */
const NOTATIONS = [
  { value: 'pieces', label: <><span className="sr-only">Little pieces</span><span aria-hidden><Figurine piece="N" />f3</span></> },
  { value: 'letters', label: <><span className="sr-only">Letters</span><span aria-hidden>Nf3</span></> },
] as const;

/** How many stand beside one another, which is up to the width of the page. */
const across = (grid: Element) => getComputedStyle(grid).gridTemplateColumns.split(' ').length;

export function Looks() {
  const look = useAppearance();
  const level = usePlayer().data?.level.name ?? null;
  const tableAt = TABLES.indexOf(look.table);
  const boardAt = BOARDS.indexOf(look.board);
  const pieceAt = PIECE_SETS.indexOf(look.pieces);
  // The page has no colour, and pieces are looked at on the squares of the board beside it.
  const worn = wornColor(look, tintOf(useWorkspace()));
  return (
    <>
      <Section title="Table">
        <div className="swatches of-tables" role="radiogroup" aria-label="Table" onKeyDown={(event) => pickByKey(event, tableAt, TABLES.length, (index) => setAppearance({ table: TABLES[index]! }), across(event.currentTarget))}>
          {TABLES.map((table) => (
            <button key={table} type="button" role="radio" aria-checked={table === look.table} tabIndex={table === look.table ? 0 : -1} onClick={() => setAppearance({ table })}>
              <span className="little-table" data-table={table} data-thread={worn}>
                <SmallBoard size={40} fen={EXAMPLE} />
                <i />
              </span>
              {TABLE_NAMES[table]}
            </button>
          ))}
        </div>
        <Setting title="Light or dark" about="Dark is easier at night">
          <Segment
            label="Light or dark"
            value={look.theme ?? 'computer'}
            options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'computer', label: 'As the computer' }]}
            onChange={(theme) => setAppearance({ theme: theme === 'computer' ? null : theme })}
          />
        </Setting>
      </Section>
      <Section title="Boards">
        <Setting title="A colour for each thread" about="Or press one to use it everywhere">
          <Toggle label="A colour for each thread" on={look.board === 'threads'} onChange={(on) => setAppearance({ board: on ? 'threads' : 'blue' })} />
        </Setting>
        <div className="swatches" role="radiogroup" aria-label="One colour everywhere" onKeyDown={(event) => pickByKey(event, boardAt - 1, THREAD_COLORS.length, (index) => setAppearance({ board: THREAD_COLORS[index]! }), across(event.currentTarget))}>
          {THREAD_COLORS.map((color, index) => (
            <button key={color} type="button" role="radio" data-thread={color} aria-checked={look.board === color} tabIndex={index === Math.max(0, boardAt - 1) ? 0 : -1} onClick={() => setAppearance({ board: color })}>
              <SmallBoard size={64} fen={EXAMPLE} />
              {colorName(color)}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Pieces">
        <div className="pieces" role="radiogroup" aria-label="Pieces" onKeyDown={(event) => pickByKey(event, pieceAt, PIECE_SETS.length, (index) => setAppearance({ pieces: PIECE_SETS[index]! }), across(event.currentTarget))}>
          {PIECE_SETS.map((set) => (
            <button key={set} type="button" role="radio" aria-checked={set === look.pieces} tabIndex={set === look.pieces ? 0 : -1} onClick={() => setAppearance({ pieces: set })}>
              <span data-thread={worn}>
                <PieceImage code="wN" set={set} />
                <PieceImage code="bK" set={set} />
              </span>
              {PIECE_NAMES[set]}
            </button>
          ))}
        </div>
      </Section>
      <Section title="On the page">
        <Setting title="Evaluation" about="What Stockfish thinks, beside the board">
          <Segment
            label="Evaluation"
            value={evaluationFor(look, level)}
            options={[{ value: 'numbers', label: 'Numbers' }, { value: 'words', label: 'Words' }, { value: 'off', label: 'Off' }]}
            onChange={(evaluation) => setAppearance({ evaluation })}
          />
        </Setting>
        <Setting title="Moves" about="Little pieces, or letters">
          <Segment
            label="Moves"
            value={look.notation}
            options={NOTATIONS}
            onChange={(notation) => setAppearance({ notation })}
          />
        </Setting>
        <Setting title="Sounds" about="A soft knock for each move">
          <Toggle label="Sounds" on={look.sounds} onChange={(sounds) => setAppearance({ sounds })} />
        </Setting>
      </Section>
      <Section title="The coach">
        {/* Somebody who still loses pieces is told before that happens, and it is the same choice. */}
        <Setting title="Speaks up" about={level === 'new' || level === 'beginner' ? 'With puzzles, and before you lose a piece' : 'With puzzles, and when you have lost a piece'}>
          <Segment
            label="Speaks up"
            value={look.speaksUp ? 'stuck' : 'never'}
            options={[{ value: 'stuck', label: 'When I am stuck' }, { value: 'never', label: 'Never' }]}
            onChange={(when) => setAppearance({ speaksUp: when === 'stuck' })}
          />
        </Setting>
        <Setting title="Plays the moves" about="How long each one stays">
          <Segment
            label="Plays the moves"
            value={look.pace}
            options={[{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }]}
            onChange={(pace) => setAppearance({ pace })}
          />
        </Setting>
      </Section>
      <Section title="Engine">
        <Setting title="Lines shown">
          <Segment label="Lines shown" value={look.lines} options={([1, 2, 3] as const).map((value) => ({ value, label: value }))} onChange={(lines) => setAppearance({ lines })} />
        </Setting>
        <Setting title="Arrows for them" about="On the board">
          <Toggle label="Arrows for them" on={look.arrows} onChange={(arrows) => setAppearance({ arrows })} />
        </Setting>
      </Section>
    </>
  );
}
