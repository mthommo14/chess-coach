import { useEvaluation } from '../drive/useEvaluation';
import { engine } from '../engine/engine';
import { lineText, scoreText } from '../format';
import { choosePane } from '../store/tabs';
import { conceals } from '../store/status';
import { useTab, workspace } from '../store/workspace';
import { Btn, IconBtn } from '../ui';

/** Stockfish's score and best line for the board on show, whatever else is open. */
export function EngineStrip() {
  const tab = useTab();
  const { fen, cp, lines, status } = useEvaluation();
  const hidden = conceals(tab);
  const [best] = lines;
  const text = best && best.moves.length > 0 ? lineText(fen, best.moves, 8) : null;
  return (
    <div className="stock" role="group" aria-label="Stockfish">
      <div className="sfhead">
        <strong>Stockfish</strong>
        {hidden ? null : <b>{cp === null ? null : scoreText(cp)}</b>}
        <IconBtn icon="sliders" label="Opponent and analysis" onClick={() => workspace.update((space) => choosePane(space, 'engine'))} />
      </div>
      {hidden ? (
        <Btn className="reveal" icon="eye" onClick={() => workspace.change((now) => ({ ...now, revealed: true }))}>
          Reveal line
        </Btn>
      ) : status === 'failed' ? (
        <div className="variant">
          Stopped.{' '}
          <button type="button" className="link" onClick={() => engine.retry()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="variant" title={text ?? undefined}>
          {text ?? (status === 'over' ? 'Game over' : '…')}
        </div>
      )}
    </div>
  );
}
