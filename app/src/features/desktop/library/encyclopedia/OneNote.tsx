// One note, as a page of a good book: its first sentence large, its words in one column, its positions as printed diagrams
// with moves that can be pressed. Then where the player met it, what belongs to it, and the ways to practise it.
import { use, type ReactNode } from 'react';

import type { Encyclopedia, GameRow, Note, NoteSummary } from '@/api/types';

import { Markdown } from '../../coach/Markdown';
import type { KnownLine } from '../../coach/moves';
import { ask, goTo, openGame, playStockfish, showBoard, showMoves, visit } from '../../drive/actions';
import { bringToTable } from '../../drive/boards';
import { useEncyclopedia, useNote, usePath, usePlayer } from '../../drive/data';
import { gameTitle } from '../../format';
import { useNewestGames } from '../../games';
import { Icon } from '../../Icon';
import { reload } from '../../resource';
import type { Board, NoteSubject } from '../../store/model';
import { useBoard, useWorkspace } from '../../store/workspace';
import { Btn, Failed, pressed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { lessonWords } from '../lessons/shelf';
import { BandPlace, Entries, Page, Section, UnderBoard } from '../Page';
import { useSetMaker } from '../practise';
import { noteSight, useSight } from '../sight';
import { teachPress } from '../teach';
import { Figure } from './Figure';
import { seenIn } from './mine';
import { besides, captionOf, gameWords, paragraphs, playOut, puzzleCount, rankOf, sourceName, writtenFor } from './shelf';

/** `back` is the place where the note was looked up, when it was. */
export function OneNote({ id, back }: { readonly id: string; readonly back?: string | null }) {
  const { data, error, missing } = useNote(id);
  const book = useEncyclopedia().data;
  const topic = book?.topics.find((one) => one.id === id.split('/')[0]);
  useSight('encyclopedia', data ? (data.boards.length > 0 ? noteSight(id) : null) : undefined);
  const known = data ?? topic?.notes.find((one) => one.id === id);
  return (
    <>
      {back !== undefined ? <Back view="encyclopedia" at={back}>What you looked up</Back> : <Back view="encyclopedia" at={topic?.id}>{topic?.title ?? 'Encyclopedia'}</Back>}
      {data ? (
        <Article note={data} topic={topic ?? null} />
      ) : (
        // Its name and its first sentence are known from the list, and stand where they stay.
        <Page lead={known?.title ?? 'A note'}>
          {missing ? <p>There is no such note.</p> : error ? <Failed onRetry={() => reload(`note:${id}`)}>{error}</Failed> : (
            <div className="note">
              {known ? <p className="opens">{known.about}</p> : null}
              <Skeleton label="Loading the note" lines={6} />
            </div>
          )}
        </Page>
      )}
    </>
  );
}

type OnBoard = { readonly board: Board; readonly subject: NoteSubject };

/** The boards of the note on the page, each with its place in the note. */
const boardsOf = ({ id }: Note, look: ReturnType<typeof useWorkspace>['look']): readonly OnBoard[] =>
  look?.boards.flatMap((board) => (board.subject.kind === 'note' && board.subject.id === id ? [{ board, subject: board.subject }] : [])) ?? [];

function Article({ note, topic }: { readonly note: Note; readonly topic: Encyclopedia['topics'][number] | null }) {
  const { look } = useWorkspace();
  const shown = useBoard();
  const rank = rankOf(usePlayer().data?.level.name ?? null);
  const boards = boardsOf(note, look);
  const corner = use(BandPlace) !== null;
  /** Until its move is found a board asks for it. */
  const asks = (at: number) => {
    const here = boards.find(({ subject }) => subject.at === at);
    return (here ? here.subject.answer : note.boards[at]!.answer) !== null;
  };
  const show = (at: number, moves: number) => {
    const here = boards.find(({ subject }) => subject.at === at)?.board;
    const { start_fen: start, moves: all } = note.boards[at]!;
    const line = all.slice(0, moves);
    if (here) showBoard(here.id);
    if (here && line.every(({ uci }, half) => here.line.moves[half]?.uci === uci)) goTo(moves);
    else showMoves(start, line, moves);
  };
  // A move in the words is told by the lines that are no secret.
  const lines: readonly KnownLine[] = note.boards.map(({ start_fen: start, moves }) => ({ start, moves }));
  const showLine = ({ start, moves }: KnownLine) => {
    const at = lines.findIndex((one, index) => !asks(index) && one.start === start && moves.every((move, half) => one.moves[half]?.uci === move.uci));
    if (at >= 0) show(at, moves.length);
    else showMoves(start, moves, moves.length);
  };
  const moves = { lines, at: lines[0] ? { line: lines[0], length: 0 } : null, onMove: showLine };
  const [first, ...rest] = note.text.split('\n');
  const now = boards.find(({ board }) => board.id === shown.id)?.subject.at;
  const words = writtenFor(note.level, rank);
  const talks = (
    <>
      {note.has_board ? <Btn look="ink" {...pressed(teachPress({ note: note.id }, note.title))}>Teach me this</Btn> : null}
      <Btn look={note.has_board ? undefined : 'ink'} onClick={() => ask(`Tell me more about this: ${note.title}`)}>Ask the coach</Btn>
    </>
  );
  const { before, after } = besides(topic?.notes ?? [], note.id);
  return (
    <Page lead={note.title} about={note.game ? gameWords(note.game) : words}>
      <article className="note">
        <div className="opens"><Markdown text={first!} moves={moves} /></div>
        {rest.length > 0 ? <Markdown text={paragraphs(rest.join('\n'))} moves={moves} /> : null}
        {note.boards.map((board, at) => (
          <Figure
            key={at}
            note={note}
            board={board}
            asks={asks(at)}
            current={now === at}
            onShow={(moves) => {
              show(at, moves);
              // The board in the corner is too small for a move to be made on it.
              if (corner && asks(at)) bringToTable();
            }}
          />
        ))}
      </article>
      <div className={note.has_board ? 'acts on-phone' : 'acts'}>{talks}</div>
      {now === undefined ? null : <OnTheBoard note={note} at={now} asks={asks(now)}>{talks}</OnTheBoard>}
      <Seen note={note} />
      <Practise note={note} />
      {note.related.length > 0 ? (
        <Section title="Goes with it">
          <Entries label="Goes with it" entries={note.related.map(entryOf)} />
        </Section>
      ) : null}
      {before || after ? (
        <nav className="turn" aria-label={`More in ${topic!.title}`}>
          {before ? <button type="button" className="before" onClick={() => visit('encyclopedia', before.id)}><Icon name="arrow-left" size={14} /><span>{before.title}</span></button> : null}
          {after ? <button type="button" className="after" onClick={() => visit('encyclopedia', after.id)}><span>{after.title}</span><Icon name="arrow-left" size={14} /></button> : null}
        </nav>
      ) : null}
      {note.game?.source ? <p className="source">The moves are from <a href={note.game.source} target="_blank" rel="noreferrer">{sourceName(note.game.source)}</a>.</p> : null}
    </Page>
  );
}

const entryOf = (note: NoteSummary) => ({ id: note.id, title: note.title, detail: note.about, fen: note.board?.fen, flip: note.board?.orientation === 'black', ahead: `note:${note.id}`, onClick: () => visit('encyclopedia', note.id) });

/** Under the board: what the figure on it is about. */
function OnTheBoard({ note, at, asks, children }: { readonly note: Note; readonly at: number; readonly asks: boolean; readonly children: ReactNode }) {
  const { head, says } = captionOf(note.boards[at]!, note, asks);
  const { subject } = useBoard();
  const tried = subject.kind === 'note' && subject.tries > 0;
  // The words for another move that is as good as the note's own. The figure keeps those about its own.
  const other = !asks && subject.kind === 'note' && subject.text !== note.boards[at]!.text ? subject.text : null;
  return (
    <UnderBoard title={head ?? note.title} acts={children}>
      {asks && tried ? 'Not that one. Try another move.' : (other ?? says ?? (asks ? 'Play it on the board.' : null))}
    </UnderBoard>
  );
}

/** How often the player met it, and the newest games where that is known. Nothing is said when there is nothing. */
function Seen({ note }: { readonly note: Note }) {
  const games = useNewestGames().data?.games ?? [];
  const path = usePath().data;
  const seen = seenIn<GameRow>(note, games, path);
  if (!seen) return null;
  const { step } = seen;
  return (
    <Section title="Seen in your games">
      <p className="says">{seen.says}</p>
      {seen.games.length > 0 ? (
        <Entries
          label="Seen in your games"
          entries={seen.games.map((game) => ({ id: game.id, title: gameTitle(game), detail: game.opening, fen: game.board?.fen, flip: game.color === 'black', ahead: `game:${game.id}`, onClick: () => openGame(game) }))}
        />
      ) : null}
      {step ? <Btn look="pen" onClick={() => visit('lessons', `step:${step}`)}>See what helps</Btn> : null}
    </Section>
  );
}

function Practise({ note }: { readonly note: Note }) {
  const { making, error, make } = useSetMaker();
  const game = playOut(note);
  const entries = [
    ...note.lessons.map((lesson) => ({ id: lesson.id, icon: 'graduation-cap' as const, title: lesson.title, ...lessonWords(lesson, []), fen: lesson.board?.fen, flip: lesson.board?.orientation === 'black', onClick: () => visit('lessons', lesson.id) })),
    ...(game ? [{ id: 'play', icon: 'swords' as const, title: 'Play it out', detail: game.detail, onClick: () => playStockfish(game) }] : []),
    ...note.puzzles.map(({ title, theme, opening, count }) => ({
      id: `${theme ?? opening}`,
      icon: 'puzzle' as const,
      title: `${SET} puzzles: ${title}`,
      detail: making === title ? 'Choosing them now' : `Chosen for you from ${puzzleCount(count)}`,
      onClick: () => {
        if (making === null) void make(title, { count: SET, ...(theme ? { theme } : { opening: opening! }) });
      },
    })),
  ];
  if (entries.length === 0 && !note.practise) return null;
  return (
    <Section title="Practise it">
      {note.practise ? <p className="says">{note.practise}</p> : null}
      {entries.length > 0 ? <Entries label="Practise it" entries={entries} /> : null}
      {error ? <p className="problem" role="alert">{error}</p> : null}
    </Section>
  );
}
/** As many as fit in a short sitting. */
const SET = 10;
