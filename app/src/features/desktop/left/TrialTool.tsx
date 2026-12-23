import { GradeMark } from '../board/GradeMark';
import { playOn, plays, show } from '../drive/actions';
import { triedShow } from '../drive/shows';
import { useEvaluation } from '../drive/useEvaluation';
import { firstSentences } from '../format';
import { gradeName, gradeOf, isBad, worthMarking } from '../reviewModel';
import { tryMove } from '../store/layers';
import { go, moveName } from '../store/line';
import { colorName, turnOf, type Tab, type Trial } from '../store/model';
import { conceals } from '../store/status';
import { workspace } from '../store/workspace';
import { Btn } from '../ui';
import { MoveTable, type TableMove } from './MoveTable';

/** Moves tried out: what Stockfish makes of them, and its best answer to go on with. */
export function TrialTool({ tab, trial }: { readonly tab: Tab; readonly trial: Trial }) {
  const { lines } = useEvaluation();
  const { line, judged, find } = trial;
  const first = line.moves[0];
  const grade = judged ? gradeOf(judged) : null;
  // What was played, then what Stockfish would go on with. Choosing one of its moves plays up to there.
  const ahead = conceals(tab) ? [] : (lines[0]?.moves ?? []).slice(0, 6);
  const at = line.cursor;
  const table: TableMove[] = [
    ...line.moves.slice(0, ahead.length > 0 ? at : undefined).map((move, index) => ({ san: move.san, current: index + 1 === at, onPick: () => workspace.change((now) => go(now, index + 1)) })),
    ...ahead.map((move, index) => ({
      san: move.san,
      muted: true,
      onPick: () => workspace.change((now) => ahead.slice(0, index + 1).reduce((tried, one) => tryMove(tried, one.uci), now)),
    })),
  ];
  return (
    <>
      <div className="meta">Trial</div>
      <h1>
        {grade && worthMarking(grade) ? <GradeMark grade={grade} /> : null}
        {first ? moveName(line.start, first.san) : find ? `${colorName(turnOf(line.start))} to move` : 'Your move, or theirs'} {grade ? <em className={grade}>{gradeName(grade)}</em> : null}
      </h1>
      {/* The coach column says what the move did; a phone shows one of the two at a time. */}
      {judged ? <p className="phone">{firstSentences(judged.comment, 1)}</p> : null}
      {first ? (ahead.length > 0 ? <p>Best reply</p> : null) : <p>{find?.prompt ?? 'Nothing here counts.'}</p>}
      {table.length > 0 ? <MoveTable start={line.start} moves={table} /> : null}
      <div className="actions">
        {judged && grade && isBad(grade) ? (
          <Btn look="primary" icon="play" onClick={() => show(triedShow(tab, judged, plays()))}>
            Why is this bad?
          </Btn>
        ) : null}
        {first ? (
          <Btn look="outline" icon="board" onClick={playOn}>
            Play on
          </Btn>
        ) : null}
      </div>
    </>
  );
}

