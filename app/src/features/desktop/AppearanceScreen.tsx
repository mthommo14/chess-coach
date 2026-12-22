import { useState } from 'react';

import { DEFAULT_APPEARANCE, setAppearance, useAppearance, useAppearanceUnsaved, type PieceSet } from './appearance';
import { DeskBoard } from './DeskBoard';
import { contrast, HARBOUR, MIN_SQUARE_CONTRAST, parseHex, PRESETS, type Scheme } from './palette';
import { useScheme } from './scheme';
import { Btn, Choice, DockHead, IconBtn, pickByKey, Tag, useDesk, Workspace } from './ui';

/** A middle game with captures, an attacked king's side and a move just played: every mark has something to show. */
const PREVIEW = {
  fen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2Q1RK1 w - - 2 7',
  lastMove: { from: 'e8', to: 'g8' },
};
const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: Scheme; label: string }[];

const PIECES = [
  { value: 'flat', label: 'Flat' },
  { value: 'classic', label: 'Classic' },
] as const satisfies readonly { value: PieceSet; label: string }[];

export function AppearanceScreen() {
  const at = useDesk();
  const look = useAppearance();
  const scheme = useScheme();
  const unsaved = useAppearanceUnsaved();
  const [turned, setTurned] = useState(false);
  const [tried, setTried] = useState(false);
  const preset = PRESETS.findIndex((one) => one.id === look.preset);
  const pickPreset = ({ id, light, dark }: (typeof PRESETS)[number]) => setAppearance({ preset: id, board: { light, dark } });
  const alike = contrast(look.board.light, look.board.dark) < MIN_SQUARE_CONTRAST;

  return (
    <Workspace
      dockLabel="Appearance"
      above={
        <>
          <b className="stage-title">Board preview</b>
          <Tag>{PRESETS[preset]?.name ?? 'Custom'}</Tag>
        </>
      }
      board={
        <DeskBoard
          fen={PREVIEW.fen}
          orientation={turned ? 'black' : 'white'}
          size={at.board}
          lastMove={PREVIEW.lastMove}
          interactive
          onTry={() => setTried(true)}
        />
      }
      below={
        <>
          <span className="small">{tried ? 'This is only a preview, so the pieces stay put.' : 'Select a piece to preview its moves.'}</span>
          <IconBtn icon="flip" label="Flip the board" onClick={() => setTurned(!turned)} />
        </>
      }
    >
      <DockHead title="Appearance">
        <Btn look="link" onClick={() => setAppearance({ ...DEFAULT_APPEARANCE, theme: look.theme })}>
          Restore defaults
        </Btn>
      </DockHead>
      <div className="dock-body stack">
        <div className="field">
          <span className="field-label">Theme</span>
          <Choice label="Theme" value={scheme} options={THEMES} onChange={(theme) => setAppearance({ theme })} />
        </div>
        <div className="field">
          <span className="field-label">Pieces</span>
          <Choice label="Pieces" value={look.pieces} options={PIECES} onChange={(pieces) => setAppearance({ pieces })} />
        </div>
        <div className="field">
          <span className="field-label">Board colours</span>
          <div
            className="swatches"
            role="radiogroup"
            aria-label="Board colours"
            onKeyDown={(event) => pickByKey(event, preset, PRESETS.length, (index) => pickPreset(PRESETS[index]!))}
          >
            {PRESETS.map((one, index) => (
              <button
                key={one.id}
                type="button"
                role="radio"
                aria-checked={index === preset}
                // With colours of the player's own none is chosen, and the first can still be reached.
                tabIndex={index === Math.max(0, preset) ? 0 : -1}
                onClick={() => pickPreset(one)}
              >
                <i style={{ background: `linear-gradient(90deg, ${one.light} 50%, ${one.dark} 50%)` }} />
                {one.name}
              </button>
            ))}
          </div>
          <div className="colours">
            <ColourField label="Light squares" value={look.board.light} onChange={(light) => setAppearance({ preset: 'custom', board: { ...look.board, light } })} />
            <ColourField label="Dark squares" value={look.board.dark} onChange={(dark) => setAppearance({ preset: 'custom', board: { ...look.board, dark } })} />
          </div>
          {alike ? (
            <div className="notice" role="status">
              <span>These squares look alike.</span>
              <Btn look="link" onClick={() => setAppearance({ preset: HARBOUR.id, board: { light: HARBOUR.light, dark: HARBOUR.dark } })}>
                Use Harbour
              </Btn>
            </div>
          ) : null}
        </div>
        <div>
          <Check label="Coordinates" on={look.coordinates} onChange={(coordinates) => setAppearance({ coordinates })} />
          <Check label="Highlight the last move" on={look.highlights} onChange={(highlights) => setAppearance({ highlights })} />
          <Check label="Dots on legal moves" on={look.dots} onChange={(dots) => setAppearance({ dots })} />
        </div>
        <div>
          <label className="row" htmlFor="board-size">
            Board size <b>{look.size}%</b>
          </label>
          <input id="board-size" type="range" min={70} max={100} step={5} value={look.size} onChange={(event) => setAppearance({ size: Number(event.target.value) })} />
        </div>
        {unsaved ? <small>Changes apply until you close this tab.</small> : null}
      </div>
    </Workspace>
  );
}

function Check(props: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <label className="between check">
      {props.label}
      <input type="checkbox" checked={props.on} onChange={(event) => props.onChange(event.target.checked)} />
    </label>
  );
}

function ColourField(props: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void }) {
  // Text that is not a colour yet stays in the field and leaves the board alone.
  const [typed, setTyped] = useState<string | null>(null);
  const bad = typed !== null && parseHex(typed) === null;
  const id = `colour-${props.label.split(' ')[0]!.toLowerCase()}`;
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <div className={`colour${bad ? ' colour-bad' : ''}`}>
        <input
          type="color"
          aria-label={`${props.label}, colour picker`}
          value={props.value.toLowerCase()}
          onChange={(event) => {
            setTyped(null);
            props.onChange(event.target.value.toUpperCase());
          }}
        />
        <input
          id={id}
          type="text"
          spellCheck={false}
          maxLength={7}
          value={typed ?? props.value}
          aria-invalid={bad}
          onChange={(event) => {
            const value = parseHex(event.target.value);
            setTyped(event.target.value);
            if (value) props.onChange(value);
          }}
          onBlur={() => setTyped(null)}
        />
      </div>
      {bad ? <small className="bad">Enter six hex digits</small> : null}
    </div>
  );
}
