// What the words of each message can be about. The coach goes on with a line it gave an answer before, which is on no board,
// so the talk remembers the lines that were played in it: the nearest to an answer come first. Pure.
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { answerOf, linesOf, whereOf } from './messages';
import { placeOf, readMoves, type KnownLine, type Place } from './moves';
import { plainWords } from './spoken';

/** So many lines are remembered. A line from long ago is what nobody means. */
const MOST = 24;

/** What the words of a row can be about, the likeliest first, and the position they begin at. */
export interface About {
  readonly lines: readonly KnownLine[];
  readonly at: Place;
}

interface ItemLines {
  /** For each row of an answer, by its id. */
  readonly rows: ReadonlyMap<string, About>;
  /** What was played in the talk up to its end, the newest first. */
  readonly after: readonly KnownLine[];
  /** No board had a move yet: a game can come after the words about it. */
  readonly bare: boolean;
}

/** An item never changes once it is whole, and the boards go on while what was said about them does not. */
const kept = new WeakMap<TranscriptItem, ItemLines>();

/** The lines that go through the position somebody asked about come before those that do not, and the first has the way there. */
function nearest(lines: readonly KnownLine[], fen: string | null): About {
  const through = fen === null ? [] : lines.flatMap((line) => placeOf(line, fen) ?? []);
  const those = through.map(({ line }) => line);
  return { lines: [...those, ...lines.filter((line) => !those.includes(line))], at: through[0] ?? whereOf(null, fen) };
}

function read(item: TranscriptItem, fen: string | null, before: readonly KnownLine[], boards: readonly KnownLine[], bare: boolean): ItemLines {
  const rows = new Map<string, About>();
  let after = before;
  const add = (lines: readonly KnownLine[]) => {
    after = [...lines, ...after].slice(0, MOST);
  };
  const around = () => nearest([...after, ...boards], fen);
  if (item.kind === 'user') {
    const { lines, at } = around();
    add(readMoves([item.text], lines, at).played);
  }
  if (item.kind === 'assistant') {
    for (const { id, spot, parts } of answerOf(item).rows) {
      const own = spot?.kind === 'event' ? linesOf(spot.event) : [];
      const near = around();
      const lines = [...own, ...near.lines];
      const at = own.length > 0 ? whereOf(spot, fen) : near.at;
      rows.set(id, { lines, at });
      add(own);
      add(readMoves(parts.flatMap((part) => (typeof part === 'string' ? [plainWords(part)] : [])), lines, at).played);
    }
  }
  return { rows, after, bare };
}

/**
 * What the words of each row of the talk can be about: the lines of its own board, those played in the talk before it, and
 * those of the boards of the thread.
 */
export function aboutByRow(items: readonly TranscriptItem[], boards: readonly KnownLine[]): ReadonlyMap<string, About> {
  const rows = new Map<string, About>();
  const bare = boards.every(({ moves }) => moves.length === 0);
  let before: readonly KnownLine[] = [];
  let fen: string | null = null;
  for (const item of items) {
    if (item.kind === 'user') fen = item.board?.fen ?? null;
    let one = kept.get(item);
    if (!one || (one.bare && !bare)) {
      one = read(item, fen, before, boards, bare);
      if (item.kind !== 'assistant' || item.status !== 'streaming') kept.set(item, one);
    }
    for (const [id, about] of one.rows) rows.set(id, about);
    before = one.after;
  }
  return rows;
}
