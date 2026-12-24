// The one bar of the app, at the foot under the board: the menu, the buttons of the board with what goes on there between
// them, and at the right the light button, which is the one thing to do next. It is a part of its own around the board, so it
// stays where it is while a page or another thread comes.
import { useLayoutEffect, useRef, type MouseEvent } from 'react';

import { isMeant, type Act, type Control } from '../board/controlTable';
import { setPen, usePen } from '../board/pen';
import { act } from '../drive/acts';
import { flip, leaveLibrary } from '../drive/actions';
import { useAiGame } from '../drive/data';
import { Icon } from '../Icon';
import { GRADE_SYMBOL } from '../reviewModel';
import { usePick } from '../store/pick';
import { useBoard } from '../store/workspace';
import { Btn, IconBtn, MenuBtn, Notation } from '../ui';
import type { PillWords } from './pillWords';
import { toBoard } from './Skips';
import { thing } from './table/things';
import { Toaster } from './Toaster';
import { useSays } from './useSays';

type Names = { readonly white: string; readonly black: string };

export function Pill({ phone, away, menu, onAsk }: {
  readonly phone: boolean;
  /** It is under the keyboard of a phone. */
  readonly away: boolean;
  /** The list of the threads and the library. */
  readonly menu: { readonly open: boolean; readonly onToggle: () => void };
  /** Brings the text box, where there is none in sight. */
  readonly onAsk: (() => void) | null;
}) {
  const onPage = usePick((space) => space.library !== null);
  const board = useBoard();
  const ai = useAiGame(board).data;
  const pen = usePen();
  const { words, refused, row } = useSays();
  const names: Names | null = ai && { white: ai.white.name, black: ai.black.name };

  const all = [...(row?.left ?? []), ...(row?.right ?? [])];
  // The one thing to do next is at the right end, wherever the table of the buttons has it.
  const next = all.findLast(({ look }) => look === 'ink') ?? null;
  // A page has no use for buttons of which none does anything yet.
  const idle = onPage && all.every((one) => one === next || one.off);
  const left = idle ? [] : (row?.left ?? []).filter((one) => one !== next);
  const right = idle ? [] : (row?.right ?? []).filter((one) => one !== next);
  const at = left.findIndex(({ act }) => act === 'on');
  const [before, after] = at < 0 ? [left, []] : [left.slice(0, at), left.slice(at)];
  // A phone says at the head of its sheet what is no move, and a page has its own words for what it shows.
  const told: PillWords | null = refused !== null && !phone ? { kind: 'words', text: refused } : row === null || idle || ((phone || onPage) && words.kind !== 'move') || (phone && onPage) ? null : words;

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
    <footer ref={thing('pill')} className="pill-place" inert={away}>
      <Toaster />
      <div ref={root} className={`pill${next ? ' has-next' : ''}${left.length > 0 ? ' has-steps' : ''}`} data-ground="ebony" role="group" aria-label="The board" onFocus={(event) => (focused.current = event.target)} onBlur={() => (focused.current = null)}>
        <IconBtn className="menu-of" icon="menu" label="Threads and library" hotkey={phone ? undefined : 'Ctrl B'} on={menu.open} onClick={menu.onToggle} />
        {before.map((control) => <One key={keyOf(control)} control={control} />)}
        {told ? <Told words={told} /> : null}
        {after.map((control) => <One key={keyOf(control)} control={control} />)}
        {right.map((control) => <One key={keyOf(control)} control={control} names={names} />)}
        {row ? <IconBtn className="pencil" icon="pencil" label="Draw with your finger" on={pen} onClick={() => setPen(!pen)} /> : null}
        {row ? <IconBtn className="turn" icon="arrow-down-up" label="Turn the board" hotkey="F" onClick={flip} /> : null}
        {onPage ? <Btn className="to-board" look={next ? 'bare' : 'ink'} icon={phone ? undefined : 'undo-2'} aria-label="Back to the board" onClick={leaveLibrary}>{phone ? 'Board' : 'Back to the board'}</Btn> : null}
        {next ? <One key="next" control={next} /> : null}
        {onAsk && !onPage ? <Btn className="to-ask" look={next ? 'bare' : 'ink'} icon="message-square" data-key="/" onClick={onAsk}>Ask</Btn> : null}
      </div>
    </footer>
  );
}

/** What stands between the steps. Moves have one width, so that no button goes anywhere while one steps. */
function Told({ words }: { readonly words: PillWords }) {
  if (words.kind === 'words') return <span className="told"><span className="clip">{words.text}</span></span>;
  const { number, san, grade, bad } = words;
  return (
    <span className={`told move${bad ? ' bad' : ''}`}>
      <span>{number}</span>
      <Notation san={san} />
      {grade ? <span>{GRADE_SYMBOL[grade]}</span> : null}
    </span>
  );
}

/** Pause, go on and play are one button that changes, so the focus stays on it. */
const keyOf = ({ act: what, look }: Control) => (look === 'main' ? 'main' : what);

function One({ control, names = null }: { readonly control: Control; /** Who has each side now, for the one who takes the other. */ readonly names?: Names | null }) {
  const { act: what, look, label, icon, hotkey, off } = control;
  if (what === 'sides' && !off) {
    return (
      <MenuBtn
        title="From the move on the board"
        className="btn quiet"
        items={[
          { id: 'white', label: 'Play White', more: names ? `against ${names.black}` : undefined, run: () => act('white') },
          { id: 'black', label: 'Play Black', more: names ? `against ${names.white}` : undefined, run: () => act('black') },
          // Nobody plays against themselves.
        ].filter(({ id }) => names?.[id === 'white' ? 'black' : 'white'] !== 'You')}
      >
        {icon ? <Icon name={icon} /> : null}
        <span>{label}</span>
      </MenuBtn>
    );
  }
  const press = () => {
    if (!off && what !== 'sides') act(what as Act);
  };
  if (look === 'step' || look === 'main') {
    return <IconBtn main={look === 'main'} className={control.far ? 'far' : ''} size={what === 'back' || what === 'on' ? 20 : 18} icon={icon!} label={label} hotkey={hotkey} disabled={off} onClick={press} />;
  }
  const enter = hotkey === 'Enter';
  return (
    <Btn
      look={look}
      icon={icon}
      // Enter is written on the button. Any other key is in its tip.
      hotkey={enter ? hotkey : undefined}
      aria-label={label}
      data-tip={hotkey && !enter ? label : undefined}
      data-key={enter ? undefined : hotkey}
      aria-disabled={off || undefined}
      onClick={(event: MouseEvent) => {
        if (isMeant(what, event.detail)) press();
      }}
    >
      {label}
    </Btn>
  );
}
