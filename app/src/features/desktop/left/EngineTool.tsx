import { useStrength } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { levelName, levelOf, OPPONENTS } from '../engine/levels';
import { lineText, plural, scoreText } from '../format';
import { reload } from '../resource';
import { conceals } from '../store/status';
import type { LineCount, Opponent, Tab } from '../store/model';
import { workspace } from '../store/workspace';
import { Seg, Select, Toggle } from '../ui';

const LINES: readonly { readonly value: LineCount; readonly label: string }[] = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
];
const CONFIDENCE = { good: 'Good confidence', fair: 'Fair confidence', low: 'Low confidence' } as const;

/** How hard Stockfish plays, and how much of what it sees is shown. */
export function EngineTool({ tab }: { readonly tab: Tab }) {
  const set = (change: Partial<Pick<Tab, 'opponent' | 'lines' | 'arrows'>>) => workspace.change((now) => ({ ...now, ...change }));
  const { fen, lines } = useEvaluation();
  const shown = tab.lines > 1 && !conceals(tab) && !tab.show ? lines : [];
  return (
    <div className="options">
      <h3>Opponent</h3>
      <Select label="Opponent" value={String(tab.opponent)} onChange={(value) => set({ opponent: OPPONENTS.find((one) => String(one.value) === value)!.value satisfies Opponent })}>
        {OPPONENTS.map((one) => (
          <option key={one.value} value={String(one.value)}>
            {one.label}
          </option>
        ))}
      </Select>
      {tab.opponent === 'near' ? <Near /> : null}
      <div className="sep" />
      <h3>Analysis</h3>
      <p>Always at full strength.</p>
      <div className="switchrow">
        Lines
        <Seg label="Lines" value={tab.lines} options={LINES} onChange={(value) => set({ lines: value })} />
      </div>
      <Toggle label="Arrows" on={tab.arrows} onChange={(arrows) => set({ arrows })} />
      {shown.length > 0 ? (
        <ol className="lines-found">
          {shown.map((line, index) => (
            <li key={index}>
              <b>{scoreText(line.cp)}</b>
              <span className="clip">{lineText(fen, line.moves)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** What the match rests on, never as a rating. */
function Near() {
  const { data, error } = useStrength();
  if (!data) {
    return error ? (
      <p className="small">
        Not measured.{' '}
        <button type="button" className="link" onClick={() => reload('strength')}>
          Retry
        </button>
      </p>
    ) : (
      <p className="small">…</p>
    );
  }
  const level = levelName(levelOf('near', data));
  if (data.level === null || data.confidence === null) return <p className="small">Not enough games yet · {level}</p>;
  return (
    <p className="small">
      {level} · {CONFIDENCE[data.confidence]} · {plural(data.games, 'game')}
    </p>
  );
}
