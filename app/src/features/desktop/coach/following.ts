// The talk on the page: it follows what is new or it is released (follow.ts), and this is what listens to the reader and
// moves it. React draws the rows and says when something was sent. How it scrolls is no state of React's, because it
// changes many times a second while the coach writes.
import { msOf } from '../board/glide';
import { DRAWER, isStill, LAY_MS } from '../shell/table/pace';
import { showInArea } from '../showInArea';
import { afterScroll, AT_END, fromTop, goesTo, turnsBack, wentTo, type Follow } from './follow';

/** So long the talk has to be away from its end before the way back shows. It goes at once. */
const AWAY_MS = 150;
/** For so many frames the place in a thread that was opened again is held. */
const HOLDS = 6;
/** In so many threads the place is remembered. */
const MOST_PLACES = 100;

/** Where a reader was in a thread. */
export interface Place {
  /** The first row in sight, and how far under the top it began. */
  readonly row: string;
  readonly under: number;
  /** Where it followed: at the start of the newest part, or at the end. Null when the reader had released it. */
  readonly at: 'start' | 'end' | null;
  /** The question that has room under it, so that it can stand at the top. */
  readonly sent: string | null;
}

const places = new Map<string, Place>();

function remember(thread: string, place: Place | null) {
  places.delete(thread);
  if (place) places.set(thread, place);
  if (places.size > MOST_PLACES) places.delete(places.keys().next().value!);
}

/** The row that stood first when the reader left a thread, and the question that had room under it. */
export const rowsLeft = (thread: string): readonly string[] => {
  const place = places.get(thread);
  return place ? [place.row, ...(place.sent === null ? [] : [place.sent])] : [];
};

export interface Following {
  /** Something was sent: it goes to the top, and its answer has the room under it. */
  readonly sent: (row: string | null) => void;
  /** What was sent stands in another row now, because the talk was read from the server, and may have less above it. */
  readonly replaced: (row: string | null) => void;
  /** The app has said something about what the player has just done. */
  readonly said: () => void;
  /** The words of the thread have come, after the page was there. */
  readonly came: () => void;
  readonly toEnd: () => void;
  /** Brings a row into sight because the board went to it. */
  readonly bring: (row: HTMLElement, arrived: boolean) => void;
  readonly end: () => void;
}

/** Looks after the talk of a thread until `end`. `news` is whether it opens on a word about a move just made. */
export function followTalk(box: HTMLElement, list: HTMLElement, { thread, news, onAway }: { readonly thread: string; readonly news: boolean; readonly onAway: (away: boolean) => void }): Following {
  let follow: Follow = wentTo(0);
  /** Which of the two places it follows at, for a window that gets another width. */
  let at: 'start' | 'end' = 'end';
  /** The question sent last, and what stood last in the talk then: what comes after that is newer than the question. */
  let sent: { readonly row: HTMLElement; readonly last: Element | null } | null = null;
  let width = box.clientWidth;
  /** The line that is being read, to keep it where it is in a window of another width. */
  let line: { readonly range: Range; readonly node: Node; readonly under: number } | null = null;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let finger: number | null = null;
  let selecting = false;
  let held = false;
  let pressed = false;
  let restored = false;
  const sheet = box.closest<HTMLElement>('.sheet');
  const isUp = () => sheet?.dataset['up'] !== undefined;
  let up = isUp();
  /** A finger has had the sheet since its size was looked at last. */
  let pulled = false;
  /** Where the words stand in the sheet of a phone, by the first row in sight. */
  let stood: { readonly row: HTMLElement; readonly under: number } | null = null;
  const quit = new AbortController();

  // ---------- where things are ----------

  const most = () => box.scrollHeight - box.clientHeight;
  /** A phone lets the page be pulled past its end for a moment. */
  const top = () => Math.min(box.scrollTop, Math.max(0, most()));
  const rowOf = (id: string) => [...list.children].find((row): row is HTMLElement => row instanceof HTMLElement && row.dataset['row'] === id) ?? null;
  const startsLast = () => [...list.querySelectorAll<HTMLElement>('[data-starts]')].at(-1) ?? null;

  /** The end of what was said, which is not the end of the room under it. */
  function end(): number {
    const last = list.lastElementChild;
    if (!(last instanceof HTMLElement)) return 0;
    return Math.max(0, last.offsetTop + last.offsetHeight + (parseFloat(getComputedStyle(list).paddingBottom) || 0) - box.clientHeight);
  }

  /** Where the newest part starts: at the question, or at its answer where the question would take the room of the answer. */
  function start(): number {
    const last = startsLast();
    const from = sent?.row.isConnected && sent.last === last ? sent.row : last;
    if (!from) return 0;
    const answer = from.matches('.me') ? (from.nextElementSibling as HTMLElement | null) : null;
    const row = answer && answer.offsetTop - from.offsetTop > box.clientHeight / 3 ? answer : from;
    return Math.max(0, row.offsetTop - fromTop(box.clientHeight));
  }

  const left = () => end() - top();

  // ---------- moving it ----------

  function go(to: number) {
    if (Math.abs(box.scrollTop - to) >= 1) box.scrollTop = to;
    follow = wentTo(top());
    at = Math.abs(follow.went - start()) <= 1 ? 'start' : 'end';
  }

  function stay() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /** Glides there, over one window at most. `to` can move meanwhile, and anything the reader does ends it. */
  function glide(to: () => number) {
    stay();
    const ms = msOf(box, '--slide');
    const goal = to();
    const seen = box.clientHeight;
    const from = Math.min(Math.max(box.scrollTop, goal - seen), goal + seen);
    if (ms <= 1 || Math.abs(goal - from) < 1) return go(goal);
    go(from);
    let began: number | null = null;
    const step = (now: number) => {
      began ??= now;
      const part = Math.min(1, (now - began) / ms);
      go(from + (to() - from) * (1 - (1 - part) ** 3));
      frame = part < 1 ? requestAnimationFrame(step) : 0;
      if (frame === 0) tell();
    };
    frame = requestAnimationFrame(step);
  }

  /** As much room under what was sent as it needs to stand at the top. */
  function room() {
    list.style.minHeight = sent ? `calc(100% + ${start()}px)` : '';
  }

  /** Says whether the end is out of sight: after a moment when it is, at once when it is not. */
  function tell() {
    if (frame === 0 && left() > AT_END) {
      timer ??= setTimeout(() => onAway(true), AWAY_MS);
      return;
    }
    if (timer) clearTimeout(timer);
    timer = null;
    onAway(false);
  }

  function release() {
    stay();
    follow = { on: false, went: top() };
    note();
  }

  function again() {
    if (left() <= AT_END) go(top());
  }

  // ---------- the line that is being read ----------

  function note() {
    line = null;
    if (follow.on || typeof document.createRange().getBoundingClientRect !== 'function') return;
    const seen = box.getBoundingClientRect();
    const x = seen.left + seen.width / 2;
    // The first lines can be the space between two messages.
    for (let under = fromTop(seen.height); under < seen.height; under += 12) {
      const caret = document.caretPositionFromPoint?.(x, seen.top + under);
      const old = caret ? null : document.caretRangeFromPoint?.(x, seen.top + under);
      const node = caret?.offsetNode ?? old?.startContainer;
      if (!node || node.nodeType !== Node.TEXT_NODE || !list.contains(node)) continue;
      const range = document.createRange();
      range.setStart(node, caret?.offset ?? old?.startOffset ?? 0);
      range.collapse(true);
      const { top: here } = range.getBoundingClientRect();
      if (here < seen.top || here >= seen.bottom) continue;
      line = { range, node, under: here - seen.top };
      return;
    }
  }

  function keepLine() {
    // Words that were drawn again have taken their place in the text along.
    if (!line || line.range.startContainer !== line.node || !line.node.isConnected) return;
    box.scrollTop += line.range.getBoundingClientRect().top - box.getBoundingClientRect().top - line.under;
  }

  // ---------- what the reader does ----------

  function onScroll() {
    // When the answers under the talk fold away, the place where it stood is past its new end, and the browser moves it.
    if (follow.on && follow.went > most()) follow = wentTo(top());
    const before = follow;
    follow = afterScroll(follow, top(), left());
    if (follow !== before) {
      stay();
      note();
    }
    mark();
    tell();
  }

  function onSelect() {
    const selection = document.getSelection();
    const inside = selection !== null && !selection.isCollapsed && list.contains(selection.anchorNode);
    if (inside && !selecting) release();
    else if (!inside && selecting) again();
    selecting = inside;
  }

  const listen = { passive: true, signal: quit.signal } as const;
  box.addEventListener('scroll', onScroll, listen);
  box.addEventListener('wheel', ({ deltaY, ctrlKey, shiftKey }) => {
    stay();
    if (deltaY < 0 && !ctrlKey && !shiftKey && top() > 0) release();
  }, listen);
  box.addEventListener('keydown', (event) => {
    stay();
    if (turnsBack(event) && top() > 0) release();
  }, listen);
  box.addEventListener('touchstart', ({ touches }) => {
    stay();
    finger = touches[0]?.clientY ?? null;
  }, listen);
  box.addEventListener('touchmove', ({ touches }) => {
    const y = touches[0]?.clientY ?? null;
    if (y !== null && finger !== null && y > finger && follow.on && top() > 0) release();
    finger = y;
  }, listen);
  for (const kind of ['touchend', 'touchcancel'] as const) box.addEventListener(kind, () => (finger = null), listen);
  box.addEventListener('pointerdown', ({ target, offsetX }) => {
    stay();
    // On the bar itself.
    if (target !== box || offsetX < box.clientWidth) return;
    release();
    held = true;
  }, listen);
  window.addEventListener('pointerup', () => {
    if (held) again();
    held = false;
  }, listen);
  // What is opened in a message by a press grows under the finger, and does not push the talk away.
  list.addEventListener('click', ({ target }) => {
    if (!(target instanceof Element) || !target.closest('button, a')) return;
    pressed = true;
    requestAnimationFrame(() => requestAnimationFrame(() => (pressed = false)));
  }, { capture: true, ...listen });
  document.addEventListener('selectionchange', onSelect, listen);

  // ---------- the sheet of a phone goes up and down ----------

  function mark() {
    if (sheet?.dataset['hold'] !== 'phone') return;
    const row = [...list.children].findLast((one): one is HTMLElement => one instanceof HTMLElement && one.offsetTop <= box.scrollTop) ?? null;
    stood = row && { row, under: row.offsetTop - box.scrollTop };
  }

  /** The words go to their new place with the sheet, and not in one jump. */
  function along() {
    if (!stood?.row.isConnected || isStill()) return;
    const way = stood.under - (stood.row.offsetTop - box.scrollTop);
    const seen = box.clientHeight;
    if (Math.abs(way) < 1) return;
    list.animate?.([{ transform: `translateY(${Math.min(seen, Math.max(-seen, way))}px)` }, { transform: 'none' }], { duration: LAY_MS, easing: DRAWER });
  }

  const observer = new ResizeObserver(() => {
    // The sheet has its full height as soon as a finger has it. The words stay under the finger, with room under them for that.
    if (document.documentElement.dataset['pulls'] === 'sheet') {
      const { went } = follow;
      list.style.minHeight = `calc(100% + ${went}px)`;
      if (Math.abs(box.scrollTop - went) >= 1) box.scrollTop = went;
      pulled = true;
      return;
    }
    const moved = pulled || isUp() !== up;
    if (pulled) room();
    pulled = false;
    up = isUp();
    const wide = box.clientWidth;
    const other = wide !== width;
    width = wide;
    if (other) {
      room();
      if (!follow.on) keepLine();
      else if (frame === 0) go(at === 'start' ? start() : end());
    } else if (follow.on && frame === 0 && finger === null && !pressed) {
      go(goesTo({ top: top(), start: start(), end: end() }));
    }
    follow = { ...follow, went: top() };
    if (moved) along();
    mark();
    if (!other) note();
    tell();
  });
  observer.observe(box);
  observer.observe(list);

  // ---------- opening and leaving ----------

  /** Goes where the reader was in this thread. */
  function restore(): boolean {
    const place = places.get(thread);
    const row = place && rowOf(place.row);
    if (!place || !row) return false;
    const asked = place.sent === null ? null : rowOf(place.sent);
    if (asked) sent = { row: asked, last: startsLast() };
    room();
    if (place.at !== null) go(place.at === 'start' ? start() : end());
    else {
      hold(row, place.under);
    }
    return true;
  }

  /** Puts a row there again until it stays: in a long talk the messages get their true height only once they are near. */
  function hold(row: HTMLElement, under: number, times = HOLDS) {
    const to = row.offsetTop - under;
    if (Math.abs(box.scrollTop - to) >= 1) box.scrollTop = to;
    follow = { on: false, went: top() };
    note();
    frame = times > 0 ? requestAnimationFrame(() => hold(row, under, times - 1)) : 0;
  }

  // What is written from now on fades in, and not what is there already.
  requestAnimationFrame(() => (list.dataset['live'] = ''));
  restored = restore();
  if (!restored) go(news ? Math.min(start(), end()) : end());

  return {
    sent: (id) => {
      const row = id === null ? null : rowOf(id);
      sent = row && { row, last: startsLast() };
      restored = false;
      room();
      glide(sent ? start : end);
    },
    replaced: (id) => {
      const row = id === null ? null : rowOf(id);
      if (!row || !sent || sent.row.isConnected) return;
      sent = { row, last: startsLast() };
      room();
      if (follow.on) go(at === 'start' ? start() : end());
    },
    said: () => {
      stay();
      // Its room stays, or what stands there would drop to the end of the window.
      sent = null;
      const [from, now] = [start(), top()];
      go(now > from ? from : goesTo({ top: now, start: from, end: end() }));
    },
    came: () => {
      if (restored) return;
      restored = restore();
      if (!restored && follow.on) go(end());
    },
    toEnd: () => {
      follow = wentTo(top());
      glide(end);
      tell();
    },
    bring: (row, arrived) => {
      if (arrived && restored) return;
      stay();
      // Away from the edges, because the answers to press come up from below a moment later.
      showInArea(row, !arrived ? 'nearest' : row.clientHeight > box.clientHeight / 2 ? 'start' : 'center');
      if (arrived && left() > AT_END) return hold(row, row.offsetTop - top());
      follow = arrived ? wentTo(top()) : afterScroll(follow, top(), left());
      note();
    },
    end: () => {
      // When something newer stands under its answer, the question is no longer where to read.
      const asked = sent?.row.isConnected && sent.last === startsLast() ? (sent.row.dataset['row'] ?? null) : null;
      const seen =[...list.children].find((row): row is HTMLElement => row instanceof HTMLElement && row.dataset['row'] !== undefined && row.offsetTop + row.offsetHeight > box.scrollTop);
      remember(thread, seen ? { row: seen.dataset['row']!, under: seen.offsetTop - box.scrollTop, at: follow.on ? at : null, sent: asked } : null);
      stay();
      if (timer) clearTimeout(timer);
      observer.disconnect();
      quit.abort();
    },
  };
}
