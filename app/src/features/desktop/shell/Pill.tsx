// The one bar of the app, at the foot under the board: the menu, the buttons of the board with what goes on there between
// them, and at the right the light button, which is the one thing to do next. It is a part of its own around the board, so it
// stays where it is while a page or another thread comes, and the menu and the pages grow out of it (shell/fold/).
import { useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

import { isMeant, type Act, type Control } from '../board/controlTable';
import { drawnNow } from '../board/hand';
import { isFinger, setPen, usePen } from '../board/pen';
import { useLoss } from '../board/play/loss';
import { act } from '../drive/acts';
import { flip, leaveLibrary, rubOut } from '../drive/actions';
import { useAiGame } from '../drive/data';
import { Icon } from '../Icon';
import { GRADE_SYMBOL } from '../reviewModel';
import { usePick } from '../store/pick';
import { useBoard } from '../store/workspace';
import { holdToast, letToastGo, pressToast, toastAt, useToast } from '../toast';
import { Btn, IconBtn, MenuBtn, Notation } from '../ui';
import { back, useBack } from './boards/back';
import { FindBoard } from './boards/FindBoard';
import { useGrowing, useMakesRoom } from './fold/grow';
import { menu, useDrawnMenu, useMenu } from './fold/menu';
import { usePulledMenu } from './fold/pull';
import { givesFor, labelOf, SHORT_FINDS, SHORT_HOME, type Bar } from './pillFit';
import { fieldWords } from './places';
import { PlayOut } from './PlayOut';
import { sayingOf, type Saying } from './sayings';
import { toBoard } from './Skips';
import { thing } from './table/things';
import { textWidth } from './textWidth';
import { useSays } from './useSays';

const HOME = 'Back to the board';

type Names = { readonly white: string; readonly black: string };

/**
 * A press with the mouse leaves the keyboard where it was. On the button it would take the next typed move, and the Enter
 * after it would press "Take back" once more.
 */
const leaveFocus = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
};

export function Pill({ phone, room, boarded, away, heard, raised, onAsk }: {
  readonly phone: boolean;
  /** How wide its place is. */
  readonly room: number;
  /** The board is in sight. A page of a phone has no room for it, and its buttons would do something that nobody sees. */
  readonly boarded: boolean;
  /** It is under the keyboard of a phone. */
  readonly away: boolean;
  /** The talk is in sight. On a phone it says for itself that a piece was lost. */
  readonly heard: boolean;
  /** The sheet of a phone is up, with its text box right over the bar. */
  readonly raised: boolean;
  /** Brings the text box. */
  readonly onAsk: (() => void) | null;
}) {
  // Only these two, or it is drawn again for every word that the coach writes.
  const library = usePick((space) => space.library);
  const active = usePick((space) => space.active);
  const onPage = library !== null;
  const board = useBoard();
  const ai = useAiGame(board).data;
  const pen = usePen();
  const { words, refused, row: buttons } = useSays(heard);
  /** All boards are in sight, so nothing is said of this one, and there is the field to find another. */
  const stepped = useBack() !== null;
  const row = boarded && !stepped ? buttons : null;
  const toast = useToast();
  const lost = useLoss(board);
  const loss = stepped ? null : lost;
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
  // A phone says at the head of its sheet how the board stands, and a page has its own words for what it shows.
  const stands = row === null || idle || ((phone || onPage) && words.kind === 'words') ? null : words;
  const saying = sayingOf({ refused, toast, loss, words: stands, near: phone && heard });
  // The button beside the words takes the move back, and there is no second one for that.
  const stays = (one: Control) => one !== next && !(saying?.what === 'lost' && one.act === 'takeBack');
  const left = idle ? [] : (row?.left ?? []).filter(stays);
  // A phone has no room for a button that is only pale to keep its place: turning the board stands there until it is needed.
  const right = idle ? [] : (row?.right ?? []).filter((one) => stays(one) && !(phone && one.off && (one.act === 'again' || one.act === 'playOut')));
  const at = left.findIndex(({ act }) => act === 'on');
  const [before, after] = at < 0 ? [left, []] : [left.slice(0, at), left.slice(at)];

  // A finger has no right button to draw with, so there is a pencil where there is room for it. A phone has it in the menu of its sheet too.
  const pencil = row === null ? null : pen ? 'on' : isFinger() ? 'off' : null;
  // A mouse wipes with a press beside the pieces, and has the keyboard beside it.
  const rubs = pencil !== null && drawnNow(board) !== null;
  const finds = saying || left.length + right.length > 0 ? null : fieldWords(phone);
  const onTable = !onPage && !stepped;
  // The way to the text box goes while that is in sight, and leaves its room to the others: nothing else comes or goes for it.
  const bar: Bar = { left, right, next, saying, finds, pencil, rubs, turn: row !== null, home: onTable ? null : HOME, ask: onAsk !== null && onTable, keys: !phone };
  const gives = givesFor(bar, room, textWidth);

  // Before anything is drawn, so that what was said of one thread is never seen in another.
  const place = library ?? active;
  useLayoutEffect(() => toastAt(place), [place]);
  // It cannot be read while something else is said or the menu lies over it, and its time only begins after that.
  const waits = toast !== null && (open || saying?.what !== 'toast');
  const id = toast?.id;
  useEffect(() => {
    if (!waits) return undefined;
    holdToast();
    return letToastGo;
  }, [waits, id]);
  const aloud = saying?.words.kind === 'words' && (saying.what === 'toast' || saying.what === 'lost') ? saying.words.text : '';
  const held = saying?.what === 'toast' ? { onPointerEnter: holdToast, onPointerLeave: letToastGo, onFocus: holdToast, onBlur: letToastGo } : {};

  const pulled = usePulledMenu();
  const root = useGrowing();
  useMakesRoom(root, raised);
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
      {/* Why a piece went back is said at the board, and how the board stands in the talk. */}
      <span className="sr-only" role={toast?.tone === 'error' ? 'alert' : 'status'}>{aloud}</span>
      <div ref={root} className="pill" data-ground="ebony" data-open={open ? '' : undefined} data-gives={[...gives].join(' ')} role="group" aria-label="The board" style={{ width }} {...pulled} onMouseDown={leaveFocus} onFocus={(event) => (focused.current = event.target)} onBlur={() => (focused.current = null)}>
        <i className="ground" aria-hidden />
        <div className="bar">
          <Burger open={open} />
          <div className="mid" inert={open} {...held}>
            {before.map((control) => <One key={keyOf(control)} control={control} label={labelOf(control, bar, gives)} />)}
            {saying ? <Told key={saying.what === 'toast' ? id : saying.what} saying={saying} short={gives.has('short')} /> : null}
            {after.map((control) => <One key={keyOf(control)} control={control} />)}
            {finds === null ? null : stepped ? <FindBoard phone={phone} /> : <Finds words={gives.has('finds') ? SHORT_FINDS : finds} />}
          </div>
          <div className="ends" inert={open}>
            {right.map((control) => <One key={keyOf(control)} control={control} names={names} />)}
            {pencil ? <IconBtn className="pencil" icon="pencil" label="Draw with your finger" on={pen} onClick={() => setPen(!pen)} /> : null}
            {rubs ? <IconBtn className="rubs" icon="eraser" label="Take back the last thing drawn" onClick={rubOut} /> : null}
            {row ? <IconBtn className="flips" icon="arrow-down-up" label="Turn the board" hotkey="F" onClick={flip} /> : null}
            {onTable ? null : <Btn className="to-board" look={next ? 'bare' : 'ink'} icon="undo-2" aria-label={HOME} onClick={stepped ? back.leave : leaveLibrary}>{gives.has('home') ? SHORT_HOME : HOME}</Btn>}
            {next ? <One key="next" control={next} label={labelOf(next, bar, gives)} /> : null}
            {onAsk && onTable && !raised ? <Btn className="to-ask" look={next ? 'bare' : 'ink'} icon="message-square" aria-label="Ask" data-key="A" onClick={onAsk}>Ask</Btn> : null}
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
    <button type="button" className="ib menu-of" aria-label={open ? 'Close the menu' : 'Menu and search'} aria-haspopup="dialog" aria-expanded={open} data-tip={open ? undefined : 'Menu and search'} data-key="/" data-ahead="menu" {...opens}>
      <span className="burger" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </button>
  );
}

/** Where the bar has nothing to say it is the field of the menu already, with the same words in the same place. */
function Finds({ words }: { readonly words: string }) {
  const opens = useOpens();
  return <button type="button" className="find-of" tabIndex={-1} data-ahead="menu" {...opens}>{words}</button>;
}

// ---------- the board ----------

/** What a button beside the words does. What was just done is undone, or shown, and a lost piece is taken back. */
const pressSaid = ({ what }: Saying) => (what === 'toast' ? pressToast() : act('takeBack'));

/** What stands between the steps. Moves have one width, so that no button goes anywhere while one steps. */
function Told({ saying, short }: { readonly saying: Saying; /** It has room for the short words only. */ readonly short: boolean }) {
  const { what, words, button } = saying;
  if (words.kind === 'words') {
    return (
      <>
        <span className={`told${what === 'state' ? '' : ' passes'}`} data-tip={what === 'state' ? undefined : words.text}>
          <span>{(short && words.short) || words.text}</span>
          {words.among?.map((text) => <span key={text} className="unsaid" aria-hidden>{text}</span>)}
        </span>
        {button ? <Btn className="of-said" look="quiet" hotkey={button.hotkey} onClick={() => pressSaid(saying)}>{button.label}</Btn> : null}
      </>
    );
  }
  if (words.kind === 'start') return <span className="told move"><span>Start</span></span>;
  const { number, san, grade, bad } = words;
  return (
    <span className={`told move${grade ? ` ${grade}` : ''}${bad ? ' bad' : ''}`}>
      <span>{number}</span>
      <Notation san={san} />
      {grade ? <em>{GRADE_SYMBOL[grade]}</em> : null}
    </span>
  );
}

/** Pause, go on and play are one button that changes, so the focus stays on it. */
const keyOf = ({ act: what, look }: Control) => (look === 'main' ? 'main' : what);

function One({ control, label: written = control.label, names = null }: { readonly control: Control; /** What is written on it, where there is no room for its name. */ readonly label?: string; /** Who has each side now, for the one who takes the other. */ readonly names?: Names | null }) {
  const { act: what, look, label, icon, hotkey, off } = control;
  if (what === 'sides' && !off) {
    return (
      <MenuBtn
        title="From the move on the board"
        label={label}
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
  if (what === 'playOut' && !off) return <PlayOut label={label} icon={icon!} />;
  const press = () => {
    if (!off && what !== 'sides' && what !== 'playOut') act(what as Act);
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
      {written}
    </Btn>
  );
}
