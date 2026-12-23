// The row beside the board: who has the pieces, whose turn it is, trying a move, and stepping.
import { goBack, playForMe, stepBy, tryAMove } from '../drive/actions';
import { Icon, type IconName } from '../Icon';
import { pauseShow, playShow, takeOver } from '../store/layers';
import { canStep } from '../store/line';
import { colorName, other, type Tab } from '../store/model';
import { share } from '../store/play';
import { controllerOf, turnText, wayBack, type Controller } from '../store/status';
import { useTab, workspace } from '../store/workspace';
import { Btn, IconBtn, MenuBtn, Side, type MenuItem } from '../ui';

const WHO: Record<Controller, { readonly name: string; readonly icon: IconName }> = {
  you: { name: 'You', icon: 'user' },
  shared: { name: 'Shared', icon: 'users' },
  coach: { name: 'Coach', icon: 'eye' },
};

export const flip = (tab: Tab): Tab => ({ ...tab, orientation: other(tab.orientation) });

export function Controls() {
  const tab = useTab();
  const { show, trial } = tab;
  const turn = turnText(tab);
  const steps = canStep(tab, -1) || canStep(tab, 1);
  return (
    <div className="control">
      <Mode tab={tab} />
      <div className="turn" role="status">
        {turn.side ? <Side color={turn.side} /> : null}
        <span>{turn.text}</span>
        {turn.mine ? <span className="color">{colorName(turn.mine)}</span> : null}
      </div>
      <div className="ctrls">
        {show ? (
          <Btn className="take" icon="user" onClick={() => workspace.change(takeOver)}>
            Take over
          </Btn>
        ) : trial ? (
          <Btn className="take" icon="undo-2" hotkey="Esc" onClick={goBack}>
            {wayBack(tab)}
          </Btn>
        ) : (
          <Btn className="try" icon="git-branch" onClick={tryAMove}>
            Try a move
          </Btn>
        )}
        <div className={`steps${steps ? '' : ' off'}`}>
          <IconBtn icon="chevron-left" label="Back one move" hotkey="←" disabled={!canStep(tab, -1)} onClick={() => stepBy(-1)} />
          {show && show.steps.length > 0 ? (
            show.playing ? (
              <IconBtn className="pause" icon="pause" label="Pause" hotkey="Space" onClick={() => workspace.change(pauseShow)} />
            ) : (
              <IconBtn className="pause" icon="play" label="Play" hotkey="Space" onClick={() => workspace.change(playShow)} />
            )
          ) : null}
          <IconBtn icon="chevron-right" label="Forward one move" hotkey="→" disabled={!canStep(tab, 1)} onClick={() => stepBy(1)} />
        </div>
        <IconBtn className="flip" icon="arrow-down-up" label="Turn the board round" hotkey="F" onClick={() => workspace.change(flip)} />
      </div>
    </div>
  );
}

/** Who can move the player's pieces, and the permission to share them. */
function Mode({ tab }: { readonly tab: Tab }) {
  const who = WHO[controllerOf(tab)];
  const items: MenuItem[] = [
    { id: 'me', label: 'Only me', icon: 'user', on: !tab.shared, run: () => workspace.change((now) => share(now, false)) },
    { id: 'both', label: 'Allow coach moves', icon: 'users', on: tab.shared, run: () => workspace.change((now) => share(now, true)) },
    ...(tab.shared && !tab.show ? [{ id: 'play', label: 'Play for me', icon: 'play' as const, run: playForMe }] : []),
    { id: 'flip', label: 'Turn the board round', icon: 'arrow-down-up', run: () => workspace.change(flip) },
  ];
  return (
    <MenuBtn title="Who moves your pieces" label={`${who.name}: who moves your pieces`} className="mode" items={items}>
      <Icon name={who.icon} />
      <span>{who.name}</span>
      <Icon name="chevron-down" />
    </MenuBtn>
  );
}
