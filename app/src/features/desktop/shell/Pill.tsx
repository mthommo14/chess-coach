// The one bar of the app, at the foot under the board: the menu, the buttons of the board with what goes on there between
// them, and at the right the light button, which is the one thing to do next. It is a part of its own around the board, so it
// stays where it is while a page or another thread comes, and the menu and the pages grow out of it (shell/fold/).
import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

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
import { useGrowing } from './fold/grow';
import { menu, useDrawnMenu, useMenu } from './fold/menu';
import type { PillWords } from './pillWords';
import { toBoard } from './Skips';
import { thing } from './table/things';
import { Toaster } from './Toaster';
import { useSays } from './useSays';

type Names = { readonly white: string; readonly black: string };

export function Pill({ phone, away, onAsk }: {
  readonly phone: boolean;
  /** It is under the keyboard of a phone. */
  readonly away: boolean;
  /** Brings the text box, where there is none in sight. */
  readonly onAsk: (() => void) | null;
}) {
  const onPage = usePick((space) => space.library !== null);
  const board = useBoard();
  const ai = useAiGame(board).data;
  const pen = usePen();
  const { words, refused, row } = useSays();
  const names: Names | null = ai && { white: ai.white.name, black: ai.black.name };
  const now = useMenu();
  const open = now !== null;
  const drawn = useDrawnMenu();
  /** While the menu lies over it nothing goes anywhere, whatever is said in the meantime. The sheet of the keys takes all the room, and the button that closes it goes to its corner. */
  const width = now?.what === 'keys' ? '100%' : drawn?.width;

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

  const root = useGrowing();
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
      <div ref={root} className={`pill${next ? ' has-next' : ''}${left.length > 0 ? ' has-steps' : ''}`} data-ground="ebony" data-open={open ? '' : undefined} role="group" aria-label="The board" style={{ width }} onFocus={(event) => (focused.current = event.target)} onBlur={() => (focused.current = null)}>
        <i className="ground" aria-hidden />
        <div className="bar">
          <Burger open={open} />
          <div className="mid" inert={open}>
            {before.map((control) => <One key={keyOf(control)} control={control} />)}
            {told ? <Told words={told} /> : null}
            {after.map((control) => <One key={keyOf(control)} control={control} />)}
            {!told && left.length === 0 ? <Finds phone={phone} /> : null}
          </div>
          <div className="ends" data-end="r" inert={open}>
            {right.map((control) => <One key={keyOf(control)} control={control} names={names} />)}
            {row ? <IconBtn className="pencil" icon="pencil" label="Draw with your finger" on={pen} onClick={() => setPen(!pen)} /> : null}
            {row ? <IconBtn className="turn" icon="arrow-down-up" label="Turn the board" hotkey="F" onClick={flip} /> : null}
            {onPage ? <Btn className="to-board" look={next ? 'bare' : 'ink'} icon={phone ? undefined : 'undo-2'} aria-label="Back to the board" onClick={leaveLibrary}>{phone ? 'Board' : 'Back to the board'}</Btn> : null}
            {next ? <One key="next" control={next} /> : null}
            {onAsk && !onPage ? <Btn className="to-ask" look={next ? 'bare' : 'ink'} icon="message-square" data-key="A" onClick={onAsk}>Ask</Btn> : null}
          </div>
        </div>
      </div>
    </footer>
  );
}

// ---------- the menu ----------

/**
 * What opens the menu. A mouse opens it when it goes down, and can go on to a row and be let go there. A finger may be about
 * to pull, so for that it opens when it is lifted.
 */
function useOpens() {
  const by = useRef('');
  return {
    onPointerDown: ({ pointerType, button }: PointerEvent) => {
      by.current = pointerType;
      if (pointerType !== 'mouse' || button !== 0) return;
      if (menu.now()) return menu.leave();
      menu.open('places');
      document.addEventListener('pointerup', ({ target }) => target instanceof Element && target.closest<HTMLElement>('.unfold button')?.click(), { capture: true, once: true });
    },
    // The field of the menu has the focus by now.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: ({ detail }: MouseEvent) => {
      if (detail > 0 && by.current === 'mouse') return;
      if (menu.now()) menu.leave();
      else menu.open('places', { typing: detail === 0 });
    },
  };
}

/** Three lines that cross while the menu is open. */
function Burger({ open }: { readonly open: boolean }) {
  const opens = useOpens();
  return (
    <button type="button" className="ib menu-of" data-end="l" aria-label={open ? 'Close the menu' : 'Menu and search'} aria-haspopup="dialog" aria-expanded={open} data-tip={open ? undefined : 'Menu and search'} data-key="/" data-ahead="menu" {...opens}>
      <span className="burger" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </button>
  );
}

/** Where the bar has nothing to say it is the field of the menu already, with the same words in the same place. */
function Finds({ phone }: { readonly phone: boolean }) {
  const opens = useOpens();
  return <button type="button" className="find-of" tabIndex={-1} data-ahead="menu" {...opens}>{phone ? 'Find anything' : 'Go anywhere, or find something'}</button>;
}

// ---------- the board ----------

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
