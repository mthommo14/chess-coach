// The talk: what the coach and the player have said, each part beside the position it is about. How it scrolls is in
// follow.ts and following.ts.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useServer } from '@/api/server';
import type { BoardEvent, BoardState, Color, Heard, LessonSummary, PuzzleSetSummary } from '@/api/types';
import type { AssistantItem, ChatState, TurnError, UserItem } from '@/features/chat/chatReducer';

import { strokesFrom } from '../board/hand';
import { plural } from '../format';
import { Icon } from '../Icon';
import type { Choices } from '../store/model';
import { activeThread, boardOf } from '../store/threads';
import { workspace } from '../store/workspace';
import { lastWasKey } from '../shell/Skips';
import { Btn, Dots, IconBtn, Notation, Row as MadeRow, San, SideSquare } from '../ui';
import { drewWith } from './aboutDrawing';
import { aboutByRow, type About } from './context';
import { daysOf } from './days';
import { useDrawn } from './drawn';
import { followTalk, type Following } from './following';
import { canBeJudged, Judge } from './Judge';
import { Markdown } from './Markdown';
import { answerOf, captionOf, soFar, whereOf, type Entry, type Made, type Row, type Spot, type Told } from './messages';
import { endOfLine, type KnownLine } from './moves';
import { rowsLeft } from './places';
import { Plate, Print } from './Plate';
import { placeIn, printedOf } from './printed';
import { useSeconds } from './seconds';
import { SmallWithDrawing } from './SmallWithDrawing';
import { spokenAnswer, spokenChoices, toldSince } from './spoken';
import { troubleText } from './trouble';

/** What pressing something in the talk does. */
export interface Hands {
  readonly show: (spot: Spot) => void;
  /** Goes to the end of a line. */
  readonly play: (line: KnownLine) => void;
  /** Goes to a demonstration of the coach's, after so many of its moves. */
  readonly stand: (event: BoardEvent, at: number) => void;
  /** Lets the coach play it once more. */
  readonly replay: (event: BoardEvent) => void;
  /** The player's side, which says what is good news. */
  readonly side: Color;
  readonly openSet: (set: PuzzleSetSummary) => void;
  readonly openLesson: (lesson: LessonSummary) => void;
  readonly again: () => void;
  /** What the player says about the answer with this number. */
  readonly hear: (turn: number, heard: Heard | null) => void;
}

/** What is the same for every message. */
interface Around {
  /** What the app's own words can be about: the lines of the boards of this thread. */
  readonly lines: readonly KnownLine[];
  /** Whether a position is the one on the board now. */
  readonly onBoard: (spot: Spot) => boolean;
  readonly hands: Hands;
}

/** From so many messages on only those near the window are painted. See `data-long` in styles/talk.css. */
const LONG = 60;

export function Talk({ chat, read, entries, choices, answers, step, phone, ...around }: Around & {
  /** Whether all that was said in this thread is here. */
  readonly read: boolean;
  readonly chat: ChatState;
  /** Everything in the order it stands: what the app says about the board, and the conversation. */
  readonly entries: readonly Entry[];
  /** What the app says of the move the player has just tried, at the end of the talk. Null while there is none. */
  readonly answers: string | null;
  /** The newest thing said in a lesson, which goes on only when the player does something. Null when this is none. */
  readonly step: string | null;
  /** The answers to press, which are read out after the words. */
  readonly choices: Choices | null;
  /** It is in a sheet that has room for a few lines. */
  readonly phone: boolean;
}) {
  const { scroller, list, away, toEnd } = useFollowing(chat.turn.startedAt, chat.items.findLast((item) => item.kind === 'user')?.id ?? null, answers, step);
  const keys = useTalkKeys(list);
  const last = chat.items.at(-1);
  // The message about a new player's games also goes on, and nobody has asked the coach for that.
  const thinks = last?.kind === 'assistant' && last.status === 'streaming' && chat.turn.status !== 'idle';
  const said = useSaid(chat, read, thinks);
  // While ChessBrain is not running the question waits, and the line about that is read out.
  const { away: waits } = useServer();
  const newest = useOnce(!thinks ? said : waits ? '' : 'The coach is thinking.');
  // The app asks by itself how a lesson should go, in a new thread with no words of the coach before that.
  const stands = useStands();
  const offered = useOnce((said || (stands && last?.kind === 'user')) && choices && !thinks ? ` ${spokenChoices(choices)}` : '');
  const told = useOnce(useTold(entries.flatMap((entry) => (entry.kind === 'told' ? [entry.row] : []))));
  const now = nowOf(entries, around.onBoard);
  const abouts = aboutByRow(chat.items, around.lines);
  const days = daysOf(entries);
  const drew = drewWith(chat.items);
  const from = useDrawn(entries, () => {
    const on = entries.findLast((entry) => (entry.kind === 'told' ? isNow(entry.row, now) : entry.item.kind === 'assistant' && answerOf(entry.item).rows.some((row) => isNow(row, now))));
    return [...rowsLeft(workspace.get().active), ...(on ? [on.kind === 'told' ? on.row.id : on.item.id] : [])];
  });
  // The button goes as soon as the end is in sight, and whoever pressed it with a key is there as well.
  const toNewest = () => {
    toEnd();
    if (lastWasKey()) go(list.current!.lastElementChild, { preventScroll: true });
  };
  return (
    <>
      <div ref={scroller} className="scroll" tabIndex={-1}>
        <ol ref={list} className="talk" aria-label="The talk" data-long={entries.length > LONG || undefined} {...keys}>
          {entries.slice(from).map((entry, index) => {
            if (entry.kind === 'told') return <Line key={entry.row.id} row={entry.row} starts now={isNow(entry.row, now)} about={{ lines: [...(entry.row.line ? [entry.row.line] : []), ...around.lines], at: whereOf(entry.row.spot, null) }} hands={around.hands} />;
            const { item } = entry;
            if (item.kind === 'notice') return <li key={item.id} className="aside" data-row={item.id} data-starts>{item.text}</li>;
            if (item.kind === 'user') return <Mine key={item.id} item={item} day={days.get(item.id) ?? null} drew={drew.get(item.id) ?? null} />;
            const before = entries[from + index - 1];
            const question = before?.kind === 'item' && before.item.kind === 'user' ? before.item : null;
            const turn = chat.turn.assistantId === item.id ? chat.turn : null;
            // A clue stands under what the app has said of the try, and does not push that out of the small sheet of a phone.
            const under = phone && before?.kind === 'told' && before.row.tried !== undefined;
            return <Said key={item.id} item={item} question={question} starts={question === null && !under} since={turn?.startedAt ?? null} stopping={turn?.status === 'stopping'} now={now} abouts={abouts} hands={around.hands} />;
          })}
          {chat.error ? <Trouble error={chat.error} onAgain={around.hands.again} /> : null}
        </ol>
      </div>
      {away ? <IconBtn icon="arrow-down" label="To the newest words" className="newest" onClick={toNewest} /> : null}
      <p className="sr-only" aria-live="polite">
        {newest}
        {/* Of its own, so that the words are not read once more when the answers go. */}
        <span>{offered}</span>
      </p>
      <p className="sr-only" aria-live="polite">{told}</p>
    </>
  );
}

/** So long the words to be read out stay in the page. They were taken over when they came. */
const TAKEN_MS = 7000;

/** Words to be read out, gone again after a while, because whoever goes through the page would meet them twice. */
function useOnce(text: string): string {
  const [last, setLast] = useState({ text, taken: false });
  if (last.text !== text) setLast({ text, taken: false });
  useEffect(() => {
    const timer = setTimeout(() => setLast({ text, taken: true }), TAKEN_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return last.taken ? '' : text;
}

/** False for a moment at first, because what a place for words to be read out has in it when it comes is not read out. */
function useStands(): boolean {
  const [stands, setStands] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStands(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return stands;
}

/**
 * What is read out: the newest answer, once, when all of it is there. Not what was there when the thread was opened, or
 * when something else was asked: where no answer comes to that, the one before it would be read again.
 */
function useSaid(chat: ChatState, read: boolean, thinks: boolean): string {
  const done = chat.items.findLast((item): item is AssistantItem => item.kind === 'assistant' && item.status !== 'streaming');
  const [from, setFrom] = useState({ read, id: done?.id });
  // Words that were read from the server are old ones too.
  if (read !== from.read || (thinks && done?.id !== from.id)) setFrom({ read, id: done?.id });
  return done && done.id !== from.id ? spokenAnswer(done) : '';
}

/** The same for what the app says by itself: why a try was wrong, how a puzzle or a game went. */
function useTold(rows: readonly Told[]): string {
  const [heard, setHeard] = useState(() => ({ news: toldSince([], rows).news, says: '', count: 0 }));
  const { news, says } = toldSince(heard.news, rows);
  if (news.join('\n') !== heard.news.join('\n')) setHeard({ news, says: says || heard.says, count: heard.count + (says ? 1 : 0) });
  // The same words about another try are read again.
  return `${heard.says}${heard.count % 2 === 1 ? '\u00a0' : ''}`;
}

/** Whether something is laid over the board of the thread on show: a line of the coach, or moves being tried. */
function isLaidOver(): boolean {
  const { show, trial } = boardOf(activeThread(workspace.get()));
  return show !== null || trial !== null;
}

/**
 * Tells the talk on the page (following.ts) what has come. `asked` is the turn that runs, `mine` the newest thing the
 * player said, `answers` a word on the move they have just tried, and `step` the newest thing said in a lesson.
 */
function useFollowing(asked: string | null, mine: string | null, answers: string | null, step: string | null) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [away, setAway] = useState(false);
  const following = useRef<Following>(null);
  const known = useRef<{ asked: string | null; mine: string | null; answers: string | null; step: string | null }>(null);
  // The talk is drawn for the thread on show, and anew for each.
  const [opens] = useState(() => ({ thread: workspace.get().active, news: answers !== null }));
  useLayoutEffect(() => {
    const one = followTalk(scroller.current!, list.current!, { ...opens, onAway: setAway });
    following.current = one;
    return one.end;
  }, [opens]);
  useLayoutEffect(() => {
    const { current: before } = known;
    known.current = { asked, mine, answers, step };
    if (!before) return;
    if (asked !== null && asked !== before.asked) following.current!.sent(mine);
    else if (answers !== null && answers !== before.answers) following.current!.said();
    else if (before.step !== null && step !== null && step !== before.step) following.current!.said();
    else if (before.mine === null && mine !== null) following.current!.came();
    else if (mine !== before.mine) following.current!.replaced(mine);
  }, [asked, mine, answers, step]);
  const last = useRef<{ now: Element | null; count: number; over: boolean }>(null);
  // A step along the moves brings what was said there into view. What is new comes by the rules of follow.ts.
  useLayoutEffect(() => {
    const now = list.current!.querySelector<HTMLElement>('.now');
    const count = list.current!.childElementCount;
    const over = isLaidOver();
    const { current: before } = last;
    last.current = { now, count, over };
    // All that is said about a board comes at once when it has loaded. The board can be anywhere in it, and that is where to read.
    const arrived = before === null || (before.now === null && count > before.count + 1);
    if (!now || now === before?.now || (!arrived && count !== before.count)) return;
    // What the coach shows is laid over the board and taken off again by itself, and nobody has gone anywhere.
    if (arrived || over === before.over) following.current!.bring(now, arrived);
  });
  return { scroller, list, away, toEnd: () => following.current!.toEnd() };
}

const go = (row: Element | null | undefined, how?: FocusOptions) => {
  if (!(row instanceof HTMLElement)) return;
  row.tabIndex = -1;
  row.focus(how);
};

/**
 * The talk is one stop of the Tab key. Up and Down go from message to message, Left and Right through what can be pressed
 * in one. Somebody who came with the pointer keeps the arrow keys for the board.
 */
function useTalkKeys(list: RefObject<HTMLOListElement | null>) {
  const [walking, setWalking] = useState(false);
  // A button in the talk is reached with the arrows, wherever it is drawn.
  useLayoutEffect(() => {
    for (const one of list.current!.querySelectorAll<HTMLElement>(':is(a, button):not([tabindex="-1"]), [tabindex="0"]')) one.tabIndex = -1;
    // "Try again" goes with its press, and nobody is told that it had the focus. Without this the list would be no stop of
    // the Tab key any more.
    if (walking && document.activeElement === document.body) go(list.current!.lastElementChild);
  });
  return {
    tabIndex: walking ? -1 : 0,
    onFocus: (event: FocusEvent<HTMLOListElement>) => {
      // A press on the words is no walk: it would jump to the last message, and no words could be marked.
      if (!event.target.matches(':focus-visible')) return;
      // Somebody who comes back from another window or from the menu is at the message where they were.
      setWalking(true);
      if (event.target === event.currentTarget) go(event.currentTarget.lastElementChild);
    },
    onBlur: (event: FocusEvent<HTMLOListElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setWalking(false);
    },
    onPointerDown: () => setWalking(false),
    onKeyDown: (event: KeyboardEvent<HTMLOListElement>) => {
      const at = event.target as HTMLElement;
      const row = at.closest('.talk > li');
      if (!walking || !row || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const inside = [...row.querySelectorAll<HTMLElement>('a, button:not(.menu button)')];
      const here = inside.indexOf(at);
      const ways: Record<string, () => void> = {
        ArrowUp: () => go(row.previousElementSibling),
        ArrowDown: () => go(row.nextElementSibling),
        Home: () => go(event.currentTarget.firstElementChild),
        End: () => go(event.currentTarget.lastElementChild),
        ArrowRight: () => inside[here + 1]?.focus(),
        ArrowLeft: () => (here > 0 ? inside[here - 1]!.focus() : go(row)),
        ...(at === row ? { Enter: () => (row.querySelector<HTMLElement>('.print-press') ?? row.querySelector<HTMLElement>('.move'))?.click() } : {}),
      };
      if (!ways[event.key]) return;
      event.preventDefault();
      ways[event.key]!();
    },
  };
}

/** A message of the player's own longer than this, such as a pasted game, is cut until all of it is asked for. */
const isLong = (text: string) => text.length > 500 || text.split('\n').length > 10;

/** What the player has asked. `day` is a heading over it, where the talk goes on after a night. */
function Mine({ item, day, drew }: { readonly item: UserItem; readonly day: string | null; /** The board, when something is drawn on it that the question is about. */ readonly drew: BoardState | null }) {
  const [all, setAll] = useState(false);
  const { text, answer } = item;
  const [, number = '', san = ''] = /^(\d+\.(?:\.\.)?)(.+)$/.exec(answer?.move ?? '') ?? [];
  const cut = isLong(text) && !all;
  return (
    <li className="me" data-row={item.id} data-starts>
      {day ? <h2 className="day">{day}</h2> : null}
      <div className="asks">
        <span className="sr-only">You: </span>
        {drew ? <SmallWithDrawing className="drew" size={64} fen={drew.fen} flip={drew.orientation === 'black'} strokes={strokesFrom(drew.drawn!)} /> : null}
        {san ? <San number={number} san={san} /> : cut ? <span className="long">{text}</span> : (answer?.move ?? text)}
        {cut ? (
          <button
            type="button"
            onClick={({ currentTarget, detail }) => {
              // It goes with its press, and a key goes on at the message.
              if (detail === 0) go(currentTarget.closest('li'));
              setAll(true);
            }}
          >
            Show all of it
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** What is on the board now, as the newest thing said about it: a step of a lesson can have been said twice. */
function nowOf(entries: readonly Entry[], onBoard: Around['onBoard']): Spot | BoardEvent | null {
  for (const entry of entries.toReversed()) {
    if (entry.kind === 'told') {
      if (entry.row.spot && onBoard(entry.row.spot)) return entry.row.spot;
    } else if (entry.item.kind === 'assistant') {
      const part = entry.item.parts.findLast((one) => one.kind === 'board' && onBoard({ kind: 'event', event: one.event }));
      if (part?.kind === 'board') return part.event;
    }
  }
  return null;
}

const isNow = ({ spot }: Row, now: ReturnType<typeof nowOf>) => spot !== null && now !== null && (spot === now || (spot.kind === 'event' && spot.event === now));

/** What the coach is doing, with a move in it as it is printed everywhere else. */
const Step = ({ children }: { readonly children: string }) => (
  <span>{children.split(/(\d+\.+\S+)/).map((words, index) => (index % 2 === 1 ? <Notation key={index} san={words} /> : words))}</span>
);

/** An answer: a row for each board in it. */
function Said({ item, question, starts, since, stopping, abouts, now, hands }: Pick<Around, 'hands'> & {
  readonly item: AssistantItem;
  /** What it answers, right over it. */
  readonly question: UserItem | null;
  /** It is where somebody starts to read. */
  readonly starts: boolean;
  /** When it was asked, while it is being answered. */
  readonly since: string | null;
  readonly stopping: boolean;
  readonly now: ReturnType<typeof nowOf>;
  /** What the words of each row can be about. */
  readonly abouts: ReturnType<typeof aboutByRow>;
}) {
  const { rows, looked, doing } = answerOf(item, { stopping, about: question?.about ?? null });
  if (rows.length === 0 && !doing && item.status !== 'stopped') return null;
  const drawn: readonly Row[] = rows.length > 0 ? rows : [{ id: item.id, spot: null, parts: [] }];
  const end = doing ? <p className="doing"><Step>{doing}</Step><Dots />{since ? <Lasts since={since} /> : null}</p> : <Foot item={item} looked={looked} hands={hands} />;
  return drawn.map((row, index) => (
    <Line
      key={row.id}
      row={row}
      starts={starts && index === 0}
      writing={item.status === 'streaming'}
      under={index === drawn.length - 1 ? end : null}
      now={isNow(row, now)}
      about={abouts.get(row.id) ?? NOTHING}
      hands={hands}
    />
  ));
}

/** How long it has been, once that is long enough for somebody to wonder. */
function Lasts({ since }: { readonly since: string }) {
  const seconds = useSeconds(since);
  return seconds < WONDERS_S ? null : <span className="lasts" aria-hidden>{seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`}</span>;
}
const WONDERS_S = 5;

/**
 * The quiet line under an answer: what it was made from, and whether it helped. It is there from the first word on, so that
 * nothing moves when the two come.
 */
function Foot({ item, looked, hands }: Pick<Around, 'hands'> & { readonly item: AssistantItem; readonly looked: readonly string[] }) {
  const { turn, status, heard = null } = item;
  const judged = canBeJudged(item);
  if (status === 'streaming') return judged ? <div className="under" /> : null;
  if (looked.length === 0 && status !== 'stopped' && !(judged && status === 'done')) return null;
  return (
    <div className="under">
      {status === 'stopped' ? <span>Stopped.</span> : null}
      {looked.length > 0 ? <Looked at={looked} /> : null}
      {judged && status === 'done' ? <Judge heard={heard} onSay={(said) => hands.hear(turn!, said)} /> : null}
    </div>
  );
}

const NOTHING: About = { lines: [], at: whereOf(null, null) };
const hasMoves = ({ lines }: About) => lines.some(({ moves }) => moves.length > 0);

/** One row. It is drawn again only when something of its own changes, however long the talk is. */
function Line({ row, now, starts = false, writing = false, under, about, hands }: Pick<Around, 'hands'> & {
  readonly row: Told;
  /** Whether what it is about is on the board. */
  readonly now: boolean;
  /** Where somebody starts to read, so it stays in view. */
  readonly starts?: boolean;
  readonly writing?: boolean;
  /** What its words can be about. */
  readonly about: About;
  readonly under?: ReactNode;
}) {
  const { spot, speaker, parts, note, ends = false } = row;
  // The lines the words were about when they were said: the board goes on, and they do not. A game can come after the words.
  const [known, setKnown] = useState(about);
  if (!hasMoves(known) && hasMoves(about)) setKnown(about);
  const event = spot?.kind === 'event' ? spot.event : null;
  // The spot of an event is made anew with every piece of an answer, and what a move does would be new with it.
  const ply = spot?.kind === 'ply' ? spot : null;
  /** A move that the row's own position or line has leads there, and any other to a line of its own. */
  const onMove = (line: KnownLine) => {
    const fen = endOfLine(line);
    const at = event && !event.walk && event.kind !== 'find_move' ? placeIn(event, fen) : null;
    if (at !== null) hands.stand(event!, at);
    else if (ply?.fen === fen) hands.show(ply);
    else hands.play(line);
  };
  const moves = { ...known, side: hands.side, onMove };
  // A step of a lesson is what the board is for already, so it has no more than its picture. Two AIs make a move with every
  // line, and that move can be pressed itself.
  const plate = event && !event.walk ? <Plate event={event} moves={moves} onShow={() => hands.show(spot!)} onMove={(at) => hands.stand(event, at)} onPlay={() => hands.replay(event)} /> : null;
  const print = spot && !plate && !speaker ? <Print of={printedOf(spot, known.lines)} onShow={() => hands.show(spot)} /> : null;
  const said = plate && parts.length === 1 && parts[0] === captionOf(event!) ? [] : parts;
  return (
    <li className={`say${now ? ' now' : ''}${print ? ' beside' : ''}`} aria-current={now || undefined} data-row={row.id} data-starts={starts || undefined} data-step={event?.walk ? '' : undefined}>
      {print}
      {speaker ? (
        <div className="speaker">
          <SideSquare color={speaker.color} />
          <span>{speaker.name}</span>
          {speaker.seconds === null ? null : <span>{Math.round(speaker.seconds)} s</span>}
        </div>
      ) : null}
      {ends ? null : plate}
      {said.map((part, index) =>
        typeof part === 'string' ? <Markdown key={index} text={writing ? soFar(part) : part} arriving={writing} moves={moves} /> : <Thing key={index} made={part} hands={hands} />,
      )}
      {note ? (
        <div className="aside">
          <Markdown text={note} moves={moves} />
        </div>
      ) : null}
      {ends ? plate : null}
      {under}
    </li>
  );
}

/** What it looked at before it answered, behind a quiet line. */
function Looked({ at }: { readonly at: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="looked" aria-expanded={open} onClick={() => setOpen(!open)}>
        Looked at {plural(at.length, 'thing')}
        <Icon name="chevron-right" size={14} />
      </button>
      {open ? <ul className="looked-at">{at.map((one) => <li key={one}>{one}</li>)}</ul> : null}
    </>
  );
}

/** A puzzle set or an opening lesson, as a row like those of the library. */
function Thing({ made, hands }: { readonly made: Made; readonly hands: Hands }) {
  if (made.kind === 'lesson') {
    const { lesson } = made;
    return <div className="rows"><MadeRow title={lesson.title} detail={`Lesson, ${plural(lesson.line_count, 'line')}`} onClick={() => hands.openLesson(lesson)} /></div>;
  }
  const { set } = made;
  const detail = set.attempted > 0 ? `Puzzles, ${set.attempted} of ${set.count} done` : plural(set.count, 'puzzle');
  return <div className="rows"><MadeRow fen={set.first_fen} flip={set.orientation === 'black'} title={set.title} detail={detail} onClick={() => hands.openSet(set)} /></div>;
}

/** An answer that did not come. There is no red box: it is said like everything else, with a way on. */
function Trouble({ error, onAgain }: { readonly error: TurnError; readonly onAgain: () => void }) {
  const { away } = useServer();
  return (
    <li className="say">
      <p role="alert">{troubleText(error, away)}</p>
      {error.retryOf ? <Btn look="quiet" onClick={onAgain}>Try again</Btn> : null}
    </li>
  );
}
