import { chooseSide, playForMe, startNewGame } from '../drive/actions';
import { useStrength } from '../drive/data';
import { opponentName } from '../engine/levels';
import { Icon } from '../Icon';
import type { Tab } from '../store/model';
import { canTakeBack, hasBegun, playEnding, share, takeBack } from '../store/play';
import { choosePane } from '../store/tabs';
import { turnText } from '../store/status';
import { workspace } from '../store/workspace';
import { Btn, Seg, Side, Toggle } from '../ui';

export function PlayTool({ tab }: { readonly tab: Tab }) {
  const over = playEnding(tab) !== null;
  const begun = hasBegun(tab);
  const back = canTakeBack(tab);
  const strength = useStrength().data;
  const name = opponentName(tab.opponent);
  return (
    <>
      {over ? <h1>{turnText(tab).text}</h1> : tab.shared ? <h1>{tab.side === 'white' ? 'White' : 'Black'} · You + coach</h1> : null}
      <div className="switchrow">
        Play as
        <Seg
          label="Play as"
          value={tab.side}
          options={[
            { value: 'white', label: <><Side color="white" />White</> },
            { value: 'black', label: <><Side color="black" />Black</> },
          ]}
          onChange={chooseSide}
        />
      </div>
      <div className="switchrow ruled">
        Opponent
        <button type="button" className="value" aria-label={`Opponent: ${name}`} onClick={() => workspace.update((space) => choosePane(space, 'engine'))}>
          {tab.opponent === 'near' && strength?.level == null && strength ? 'Gentle' : name}
          <Icon name="chevron-down" />
        </button>
      </div>
      {tab.shared ? (
        <div className="ruled">
          <Toggle label="Allow coach moves" on onChange={() => workspace.change((now) => share(now, false))} />
        </div>
      ) : null}
      {begun ? (
        <div className={tab.shared ? 'actions flow' : 'actions'}>
          {over ? (
            <Btn look="primary" icon="plus" onClick={startNewGame}>
              New game
            </Btn>
          ) : tab.shared ? (
            <Btn look="outline" icon="play" onClick={playForMe}>
              Play for me
            </Btn>
          ) : null}
          {back ? (
            <Btn look={over || tab.shared ? 'plain' : 'outline'} icon="undo-2" onClick={() => workspace.change(takeBack)}>
              Take back
            </Btn>
          ) : null}
          {over ? null : <Btn onClick={startNewGame}>New game</Btn>}
        </div>
      ) : tab.shared ? (
        <div className="actions">
          <Btn look="outline" icon="play" onClick={playForMe}>
            Play for me
          </Btn>
        </div>
      ) : null}
    </>
  );
}
