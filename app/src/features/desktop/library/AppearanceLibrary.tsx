import { useEffect, useState, type KeyboardEvent as KeyPress } from 'react';

import { DEFAULT_APPEARANCE, PIECE_SETS, setAppearance, useAppearance, type PieceSet } from '../appearance';
import { PieceImage } from '../board/pieces';
import { Icon } from '../Icon';
import { contrast, MIN_SQUARE_CONTRAST, SWATCHES, swatchName, type BoardColours } from '../palette';
import { useScheme } from '../scheme';
import { closeLibrary } from '../store/tabs';
import { workspace } from '../store/workspace';
import { Btn, pickByKey, Seg } from '../ui';

const ACROSS = 10;
const NAMES: Record<PieceSet, string> = { classic: 'Classic', flat: 'Flat', chessnut: 'Chessnut', celtic: 'Celtic', fantasy: 'Fantasy', spatial: 'Spatial' };
const other = (side: keyof BoardColours) => (side === 'light' ? 'dark' : 'light');
const done = () => workspace.update(closeLibrary);

/** Every choice shows on the board at once. Escape puts back what was there when this opened. */
export function AppearanceLibrary() {
  const look = useAppearance();
  const scheme = useScheme();
  const [before] = useState(look);
  const [side, setSide] = useState<keyof BoardColours>('dark');
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector(':popover-open, dialog[open]')) return;
      event.stopPropagation();
      setAppearance(before);
      done();
    };
    document.addEventListener('keydown', onEscape, true);
    return () => document.removeEventListener('keydown', onEscape, true);
  }, [before]);

  const { board, pieces } = look;
  // Two colours this close would make a board nobody can read.
  const clashes = (colour: string) => contrast(colour, board[other(side)]) < MIN_SQUARE_CONTRAST;
  const pickColour = (colour: string) => {
    if (!clashes(colour)) setAppearance({ board: { ...board, [side]: colour } });
  };
  const at = SWATCHES.findIndex((one) => one.colour === board[side]);
  const pieceAt = PIECE_SETS.indexOf(pieces);
  const moveSwatch = (event: KeyPress<HTMLElement>) => {
    // The focus goes through all of them; only a press or a readable colour changes the board.
    const now = [...event.currentTarget.children].indexOf(document.activeElement!);
    pickByKey(event, now, SWATCHES.length, (index) => pickColour(SWATCHES[index]!.colour), ACROSS);
  };
  return (
    <div className="look">
      <div className="switchrow">
        Theme
        <Seg
          label="Theme"
          value={scheme}
          options={[
            { value: 'light', label: <><Icon name="sun" />Light</> },
            { value: 'dark', label: <><Icon name="moon" />Dark</> },
          ]}
          onChange={(theme) => setAppearance({ theme })}
        />
      </div>
      <h3 className="movesh">Board colours</h3>
      <div className="fields" role="radiogroup" aria-label="Squares to colour" onKeyDown={(event) => pickByKey(event, side === 'light' ? 0 : 1, 2, (index) => setSide(index === 0 ? 'light' : 'dark'))}>
        {(['light', 'dark'] as const).map((one) => (
          <button key={one} type="button" role="radio" aria-checked={one === side} aria-label={`${one === 'light' ? 'Light' : 'Dark'} squares: ${swatchName(board[one])}`} tabIndex={one === side ? 0 : -1} onClick={() => setSide(one)}>
            <i style={{ background: board[one] }} />
            {one === 'light' ? 'Light' : 'Dark'}
          </button>
        ))}
      </div>
      <div className="swatches" role="radiogroup" aria-label={`Colour of the ${side} squares`} onKeyDown={moveSwatch}>
        {SWATCHES.map(({ colour, name }, index) => {
          const on = index === at;
          return (
            <button
              key={colour}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={name}
              data-tip={clashes(colour) ? `${name}: too close to the other squares` : name}
              aria-disabled={clashes(colour) || undefined}
              tabIndex={on || (at === -1 && index === 0) ? 0 : -1}
              style={{ background: colour, color: contrast('#FFFFFF', colour) > 2.5 ? '#FFFFFF' : '#1B1E24' }}
              onClick={() => pickColour(colour)}
            >
              {on ? <Icon name="check" /> : null}
            </button>
          );
        })}
      </div>
      <h3 className="movesh">Pieces</h3>
      <div className="pieces" role="radiogroup" aria-label="Pieces" onKeyDown={(event) => pickByKey(event, pieceAt, PIECE_SETS.length, (index) => setAppearance({ pieces: PIECE_SETS[index]! }), 2)}>
        {PIECE_SETS.map((set) => (
          <button key={set} type="button" role="radio" aria-checked={set === pieces} tabIndex={set === pieces ? 0 : -1} onClick={() => setAppearance({ pieces: set })}>
            <span>
              <PieceImage code="wN" set={set} />
              <PieceImage code="bK" set={set} />
            </span>
            {NAMES[set]}
          </button>
        ))}
      </div>
      <div className="actions">
        <Btn icon="rotate-ccw" onClick={() => setAppearance({ board: DEFAULT_APPEARANCE.board, pieces: DEFAULT_APPEARANCE.pieces })}>
          Restore defaults
        </Btn>
        <Btn look="primary" icon="check" onClick={done}>
          Done
        </Btn>
      </div>
    </div>
  );
}
