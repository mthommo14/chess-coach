import { useLayoutEffect, useRef, type MouseEvent } from 'react';

import { Icon } from '../Icon';
import { toBoard } from '../shell/Skips';
import { Btn, IconBtn, MenuBtn } from '../ui';
import { isMeant, type Act, type Control, type ControlRow } from './controlTable';
import { setPen, usePen } from './pen';

/** The buttons under the board. Turning it and drawing on it are always at the right, whatever else there is. */
export function Drive({ row, names, onAct, onTurn }: {
  readonly row: ControlRow;
  /** Who has each side now, for the one who takes the other. Nobody plays against themselves. */
  readonly names: { readonly white: string; readonly black: string } | null;
  readonly onAct: (act: Act) => void;
  readonly onTurn: () => void;
}) {
  const pen = usePen();
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef<Element | null>(null);
  // The button that was pressed is often gone after it, and the keyboard goes on with the one in its place: with the one
  // that goes on, and where there is none on the board, because a move is asked for.
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) (root.current!.querySelector<HTMLElement>('.main, .ink') ?? toBoard())?.focus({ preventScroll: true });
  });
  return (
    <div ref={root} className="drive" role="group" aria-label="The board" onFocus={(event) => (focused.current = event.target)} onBlur={() => (focused.current = null)}>
      {row.left.map((control) => (
        <One key={keyOf(control)} control={control} onAct={onAct} />
      ))}
      <span className="grow" />
      {row.right.map((control) => (
        <One key={keyOf(control)} control={control} names={names} onAct={onAct} />
      ))}
      <IconBtn className="pencil" icon="pencil" label="Draw with your finger" on={pen} onClick={() => setPen(!pen)} />
      <IconBtn className="turn" icon="arrow-down-up" label="Turn the board" hotkey="F" onClick={onTurn} />
    </div>
  );
}

/** Pause, go on and play are one button that changes, so the focus stays on it. */
const keyOf = ({ act, look }: Control) => (look === 'main' ? 'main' : act);

function One({ control, names = null, onAct }: { readonly control: Control; readonly names?: { readonly white: string; readonly black: string } | null; readonly onAct: (act: Act) => void }) {
  const { act, look, label, icon, hotkey, off } = control;
  if (act === 'sides' && !off) {
    return (
      <MenuBtn
        title="From the move on the board"
        className="btn quiet"
        items={[
          { id: 'white', label: 'Play White', more: names ? `against ${names.black}` : undefined, run: () => onAct('white') },
          { id: 'black', label: 'Play Black', more: names ? `against ${names.white}` : undefined, run: () => onAct('black') },
        ].filter(({ id }) => names?.[id === 'white' ? 'black' : 'white'] !== 'You')}
      >
        {icon ? <Icon name={icon} /> : null}
        <span>{label}</span>
      </MenuBtn>
    );
  }
  const press = () => {
    if (!off && act !== 'sides') onAct(act);
  };
  if (look === 'step' || look === 'main') {
    return <IconBtn main={look === 'main'} className={control.far ? 'far' : ''} size={act === 'back' || act === 'on' ? 20 : 18} icon={icon!} label={label} hotkey={hotkey} disabled={off} onClick={press} />;
  }
  const enter = hotkey === 'Enter';
  return (
    <Btn
      look={look}
      icon={icon}
      // Enter is written on the button. Any other key is in its tip.
      hotkey={enter ? hotkey : undefined}
      data-tip={hotkey && !enter ? label : undefined}
      data-key={enter ? undefined : hotkey}
      aria-disabled={off || undefined}
      onClick={(event: MouseEvent) => {
        if (isMeant(act, event.detail)) press();
      }}
    >
      {label}
    </Btn>
  );
}
