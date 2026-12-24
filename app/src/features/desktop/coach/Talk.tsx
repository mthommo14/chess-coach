// The talk: what the coach and the player have said, each part beside the position it is about. It scrolls by itself only
// for somebody who is at its end, and never past the first line of what is being read.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useServer } from '@/api/server';
import type { BoardEvent, Heard, LessonSummary, PuzzleSetSummary } from '@/api/types';
import type { AssistantItem, ChatState, TurnError, UserItem } from '@/features/chat/chatReducer';

import { plural } from '../format';
import { Icon } from '../Icon';
import { reducedMotion } from '../motion';
import type { Choices } from '../store/model';
import { Btn, Dots, IconBtn, Mini, Row as MadeRow, San, SideSquare, Sign } from '../ui';
import { aboutByRow, type About } from './context';
import { canBeJudged, Judge } from './Judge';
import { Markdown } from './Markdown';
import { answerOf, pictureOf, soFar, whereOf, type Entry, type Made, type Row, type Spot, type Told } from './messages';
import type { KnownLine } from './moves';
import { spokenAnswer, spokenChoices, toldSince } from './spoken';
import { troubleText } from './trouble';

/** What pressing something in the talk does. */
export interface Hands {
  readonly show: (spot: Spot) => void;
  readonly play: (line: KnownLine) => void;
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

/** How far from its end, in pixels, the talk still counts as read to the end. */
const NEAR_END = 140;

export function Talk({ chat, read, entries, choices, answers, ...around }: Around & {
  /** Whether all that was said in this thread is here. */
  readonly read: boolean;
  readonly chat: ChatState;
  /** Everything in the order it stands: what the app says about the board, and the conversation. */
  readonly entries: readonly Entry[];
  /** What the app says of the move the player has just tried, at the end of the talk. Null while there is none. */
  readonly answers: string | null;
  /** The answers to press, which are read out after the words. */
  readonly choices: Choices | null;
}) {
  const { scroller, list, away, toEnd } = useFollow(chat.items.findLast((item) => item.kind === 'user')?.id ?? null, answers);
  const keys = useTalkKeys(list);
  const said = useSaid(chat, read);
  const last = chat.items.at(-1);
  // The message about a new player's games also goes on, and nobody has asked the coach for that.
  const thinks = last?.kind === 'assistant' && last.status === 'streaming' && chat.turn.status !== 'idle';
  // While ChessBrain is not running the question waits, and the line about that is read out.
  const { away: waits } = useServer();
  const newest = useOnce(!thinks ? said : waits ? '' : 'The coach is thinking.');
  const offered = useOnce(said && choices && !thinks ? ` ${spokenChoices(choices)}` : '');
  const told = useOnce(useTold(entries.flatMap((entry) => (entry.kind === 'told' ? [entry.row] : []))));
  const now = nowOf(entries, around.onBoard);
  const abouts = aboutByRow(chat.items, around.lines);
  return (
    <>
      <div ref={scroller} className="scroll" tabIndex={-1}>
        <ol ref={list} className="talk" aria-label="The talk" {...keys}>
          {entries.map((entry, index) => {
            if (entry.kind === 'told') return <Line key={entry.row.id} row={entry.row} starts now={isNow(entry.row, now)} about={{ lines: around.lines, at: whereOf(entry.row.spot, null) }} hands={around.hands} />;
            const { item } = entry;
            if (item.kind === 'notice') return <li key={item.id} className="aside" data-starts>{item.text}</li>;
            if (item.kind === 'user') return <Mine key={item.id} item={item} />;
            const before = entries[index - 1];
            const asked = before?.kind === 'item' && before.item.kind === 'user';
            return <Said key={item.id} item={item} starts={!asked} stopping={chat.turn.status === 'stopping' && chat.turn.assistantId === item.id} now={now} abouts={abouts} hands={around.hands} />;
          })}
          {chat.error ? <Trouble error={chat.error} onAgain={around.hands.again} /> : null}
        </ol>
      </div>
      {away ? <IconBtn icon="arrow-down" label="To the newest words" className="newest" onClick={toEnd} /> : null}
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

/** What is read out: the newest answer, once, when all of it is there. Not what was there when the thread was opened. */
function useSaid(chat: ChatState, read: boolean): string {
  const done = chat.items.findLast((item): item is AssistantItem => item.kind === 'assistant' && item.status !== 'streaming');
  const [from, setFrom] = useState({ read, id: done?.id });
  // Words that were read from the server are old ones too.
  if (read !== from.read) setFrom({ read, id: done?.id });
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

/** Where the newest part starts: at the question, or at its answer where the question would take the room of the answer. */
function readFrom(list: HTMLElement, height: number): number {
  const starts = [...list.querySelectorAll<HTMLElement>('[data-starts]')].at(-1);
  if (!starts) return 0;
  const answer = starts.matches('.me') ? (starts.nextElementSibling as HTMLElement | null) : null;
  const from = answer && answer.offsetTop - starts.offsetTop > height / 4 ? answer : starts;
  return from.offsetTop - list.offsetTop - 16;
}

/**
 * Keeps the end in view while words arrive, for somebody who is at the end. It stops when the place where the newest part
 * starts is at the top, so that a long answer is read from its beginning. What the player says goes to the end always, and
 * so does a word on the move they have just tried.
 */
function useFollow(mine: string | null, answers: string | null) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [away, setAway] = useState(false);
  /** Whether it goes along with what is new, and how far it went by itself: any other place was chosen by the player. */
  const along = useRef(true);
  const went = useRef(0);
  const go = (top: number) => {
    scroller.current!.scrollTop = top;
    went.current = scroller.current!.scrollTop;
  };
  useLayoutEffect(() => {
    along.current = true;
    go(scroller.current!.scrollHeight);
  }, [mine]);
  useLayoutEffect(() => {
    if (answers === null) return;
    along.current = true;
    go(Math.min(scroller.current!.scrollHeight, readFrom(list.current!, scroller.current!.clientHeight)));
  }, [answers]);
  useEffect(() => {
    const box = scroller.current!;
    const left = () => box.scrollHeight - box.scrollTop - box.clientHeight;
    const onScroll = () => {
      if (Math.abs(box.scrollTop - went.current) > 1) {
        along.current = left() < NEAR_END;
        went.current = NaN;
      }
      setAway(left() >= NEAR_END);
    };
    const observer = new ResizeObserver(() => {
      if (along.current) {
        const start = readFrom(list.current!, box.clientHeight);
        // Somebody who has gone on from there reads at the end, and stays there.
        const stop = box.scrollTop > start + 1 ? Infinity : start;
        go(Math.max(box.scrollTop, Math.min(box.scrollHeight - box.clientHeight, stop)));
      }
      setAway(left() >= NEAR_END);
    });
    observer.observe(box);
    observer.observe(list.current!);
    box.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', onScroll);
    };
  }, []);
  const last = useRef<{ now: Element | null; count: number }>(null);
  // A step along the moves brings what was said there into view. What is new comes by the rule above.
  useLayoutEffect(() => {
    const now = list.current!.querySelector('.now');
    const count = list.current!.childElementCount;
    const { current: before } = last;
    last.current = { now, count };
    // All that is said about a board comes at once when it has loaded. The board can be anywhere in it, and that is where to read.
    const arrived = before === null || (before.now === null && count > before.count + 1);
    if (!now || now === before?.now || (!arrived && count !== before.count)) return;
    if (!arrived) {
      // Not returned: it is a promise in the newest browsers, and an effect may only return its end.
      now.scrollIntoView({ block: 'nearest' });
      return;
    }
    const box = scroller.current!;
    // Away from the edges, because the answers to press come up from below a moment later.
    now.scrollIntoView({ block: now.clientHeight > box.clientHeight / 2 ? 'start' : 'center' });
    along.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END;
    went.current = box.scrollTop;
  });
  const toEnd = () => scroller.current!.scrollTo({ top: scroller.current!.scrollHeight, behavior: reducedMotion() ? 'instant' : 'smooth' });
  return { scroller, list, away, toEnd };
}

const go = (row: Element | null | undefined) => {
  if (!(row instanceof HTMLElement)) return;
  row.tabIndex = -1;
  row.focus();
};

/**
 * The talk is one stop of the Tab key. Up and Down go from message to message, Left and Right through what can be pressed
 * in one. Somebody who came with the pointer keeps the arrow keys for the board.
 */
function useTalkKeys(list: RefObject<HTMLOListElement | null>) {
  const [walking, setWalking] = useState(false);
  // A button in the talk is reached with the arrows, wherever it is drawn.
  useLayoutEffect(() => {
    for (const one of list.current!.querySelectorAll<HTMLElement>('a, button, [tabindex="0"]')) one.tabIndex = -1;
  });
  return {
    tabIndex: walking ? -1 : 0,
    onFocus: (event: FocusEvent<HTMLOListElement>) => {
      if (event.target !== event.currentTarget) return;
      setWalking(true);
      go(event.currentTarget.lastElementChild);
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
        ...(at === row ? { Enter: () => row.querySelector<HTMLElement>('.spot')?.click() } : {}),
      };
      if (!ways[event.key]) return;
      event.preventDefault();
      ways[event.key]!();
    },
  };
}

/** A message of the player's own longer than this, such as a pasted game, is cut until all of it is asked for. */
const isLong = (text: string) => text.length > 500 || text.split('\n').length > 10;

function Mine({ item }: { readonly item: UserItem }) {
  const [all, setAll] = useState(false);
  const { text, answer } = item;
  const [, number = '', san = ''] = /^(\d+\.(?:\.\.)?)(.+)$/.exec(answer?.move ?? '') ?? [];
  const cut = isLong(text) && !all;
  return (
    <li className="me" data-starts>
      <span className="sr-only">You: </span>
      {san ? <San number={number} san={san} /> : cut ? <span className="long">{text}</span> : (answer?.move ?? text)}
      {cut ? <button type="button" onClick={() => setAll(true)}>Show all of it</button> : null}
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

/** An answer: a row for each board in it. */
function Said({ item, starts, stopping, abouts, now, hands }: Pick<Around, 'hands'> & {
  readonly item: AssistantItem;
  readonly starts: boolean;
  readonly stopping: boolean;
  readonly now: ReturnType<typeof nowOf>;
  /** What the words of each row can be about. */
  readonly abouts: ReturnType<typeof aboutByRow>;
}) {
  const { rows, looked, doing } = answerOf(item, stopping);
  if (rows.length === 0 && !doing && item.status !== 'stopped') return null;
  const drawn: readonly Row[] = rows.length > 0 ? rows : [{ id: item.id, spot: null, parts: [] }];
  const end = doing ? <p className="doing">{doing}<Dots /></p> : item.status === 'stopped' ? <p className="aside">Stopped.</p> : canBeJudged(item) ? <Judged item={item} hands={hands} /> : null;
  return drawn.map((row, index) => (
    <Line
      key={row.id}
      row={row}
      starts={starts && index === 0}
      writing={item.status === 'streaming'}
      over={index === 0 && row.parts.length > 0 && looked.length > 0 ? <Looked at={looked} /> : null}
      under={index === drawn.length - 1 ? end : null}
      now={isNow(row, now)}
      about={abouts.get(row.id) ?? NOTHING}
      hands={hands}
    />
  ));
}

/** Its line is there from the first word on, so that nothing moves when the question comes. */
function Judged({ item: { turn, status, heard = null }, hands }: Pick<Around, 'hands'> & { readonly item: AssistantItem }) {
  if (status === 'streaming') return <div className="heard" />;
  return status === 'done' ? <Judge heard={heard} onSay={(said) => hands.hear(turn!, said)} /> : null;
}

const NOTHING: About = { lines: [], at: whereOf(null, null) };
const hasMoves = ({ lines }: About) => lines.some(({ moves }) => moves.length > 0);

/** One row. It is drawn again only when something of its own changes, however long the talk is. */
function Line({ row, now, starts = false, writing = false, over, under, about, hands }: Pick<Around, 'hands'> & {
  readonly row: Told;
  /** Whether what it is about is on the board. */
  readonly now: boolean;
  /** Where somebody starts to read, so it stays in view. */
  readonly starts?: boolean;
  readonly writing?: boolean;
  /** What its words can be about. */
  readonly about: About;
  readonly over?: ReactNode;
  readonly under?: ReactNode;
}) {
  const { spot, speaker, parts, note } = row;
  // The lines the words were about when they were said: the board goes on, and they do not. A game can come after the words.
  const [known, setKnown] = useState(about);
  if (!hasMoves(known) && hasMoves(about)) setKnown(about);
  const moves = { ...known, onMove: hands.play };
  return (
    <li className={`say${now ? ' now' : ''}`} aria-current={now || undefined} data-starts={starts || undefined}>
      {spot ? (
        <button type="button" className="spot" aria-label="Show this position" data-tip="Show it on the board" onClick={() => hands.show(spot)}>
          <Mini size={24} {...pictureOf(spot)} />
        </button>
      ) : (
        <Sign />
      )}
      <div>
        {speaker ? (
          <div className="speaker">
            <SideSquare color={speaker.color} />
            <span>{speaker.name}</span>
            {speaker.seconds === null ? null : <span>{Math.round(speaker.seconds)} s</span>}
          </div>
        ) : null}
        {over}
        {parts.map((part, index) =>
          typeof part === 'string' ? <Markdown key={index} text={writing ? soFar(part) : part} moves={moves} /> : <Thing key={index} made={part} hands={hands} />,
        )}
        {note ? (
          <div className="aside">
            <Markdown text={note} moves={moves} />
          </div>
        ) : null}
        {under}
      </div>
    </li>
  );
}

function Looked({ at }: { readonly at: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="looked">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Looked at {plural(at.length, 'thing')}
        <Icon name="chevron-right" size={14} />
      </button>
      {open ? <ul>{at.map((one) => <li key={one}>{one}</li>)}</ul> : null}
    </div>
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
      <Sign />
      <div>
        <p role="alert">{troubleText(error, away)}</p>
        {error.retryOf ? <Btn look="quiet" onClick={onAgain}>Try again</Btn> : null}
      </div>
    </li>
  );
}
