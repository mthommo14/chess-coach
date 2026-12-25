import { useState } from 'react';

import { whereItStops } from '../coach/pasted';
import { Btn } from '../ui';
import { closeOver, Over } from './Over';
import { toBoard } from './Skips';

/** A game or a position from somewhere else. Mounted while it is open. */
export function Paste({ onPaste, onClose }: {
  /** False when it is neither. */
  readonly onPaste: (text: string) => boolean;
  readonly onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Over label="Paste a game or a position" className="paste" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!onPaste(text.trim())) return setProblem(whereItStops(text) ?? 'I cannot read that as a game or a position. Copy the whole PGN, or the whole FEN.');
          closeOver(event);
          // It goes on at the board that has it, and not at the button that brought this.
          toBoard()?.focus({ preventScroll: true });
        }}
      >
        <h2>
          <label htmlFor="pasted">Paste a game or a position</label>
        </h2>
        <div className="box">
          <textarea
            id="pasted"
            rows={6}
            autoFocus
            spellCheck={false}
            placeholder="1. e4 e5 2. Nf3 Nc6"
            value={text}
            aria-invalid={problem !== null || undefined}
            aria-describedby="pasted-about"
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
          />
        </div>
        <p id="pasted-about" role={problem ? 'alert' : undefined}>
          {problem ?? 'The moves of a game (PGN), or one position (FEN).'}
        </p>
        <div className="acts">
          <Btn type="submit" look="ink" disabled={text.trim() === ''}>Put it on the board</Btn>
          <Btn onClick={closeOver}>Cancel</Btn>
        </div>
      </form>
    </Over>
  );
}
