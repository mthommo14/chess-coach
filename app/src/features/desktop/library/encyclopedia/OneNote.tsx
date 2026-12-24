// One note: what it says, its boards, what goes with it, and the ways to practise it.
import type { Encyclopedia, Note } from '@/api/types';

import { Markdown } from '../../coach/Markdown';
import type { KnownLine } from '../../coach/moves';
import { ask, goTo, playStockfish, showBoard, showMoves, teach, visit } from '../../drive/actions';
import { useEncyclopedia, useNote, usePlayer } from '../../drive/data';
import { reload } from '../../resource';
import { fenAt } from '../../store/line';
import { useBoard, useWorkspace } from '../../store/workspace';
import { Btn, Failed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { lessonWords } from '../lessons/shelf';
import { Boards, Page, Rows, Section } from '../Page';
import { useSetMaker } from '../practise';
import { noteSight, useSight } from '../sight';
import { gameWords, paragraphs, playOut, puzzleCount, rankOf, writtenFor } from './shelf';
import { Topics } from './Topics';

export function OneNote({ id, lookedUp }: { readonly id: string; readonly lookedUp: boolean }) {
  const { data, error, missing } = useNote(id);
  const book = useEncyclopedia().data;
  const topic = book?.topics.find((one) => one.id === id.split('/')[0]);
  useSight('encyclopedia', data && data.boards.length > 0 ? noteSight(id) : null);
  return (
    <>
      {topic && !lookedUp ? <Back view="encyclopedia" at={topic.id}>{topic.title}</Back> : <Back view="encyclopedia">{lookedUp ? 'What you looked up' : 'Encyclopedia'}</Back>}
      {data ? (
        <Article note={data} topics={book?.topics ?? []} />
      ) : (
        <Page lead={topic?.notes.find((one) => one.id === id)?.title ?? 'A note'}>
          {missing ? <p>There is no such note.</p> : error ? <Failed onRetry={() => reload(`note:${id}`)}>{error}</Failed> : <Skeleton label="Loading the note" lines={5} />}
        </Page>
      )}
    </>
  );
}

/** Shows a line of the note on the board it belongs to, so that it can be played through from there. */
function showLine({ boards }: Note, { start, moves }: KnownLine, onBoards: ReturnType<typeof useWorkspace>['look']) {
  const at = boards.findIndex((one) => one.start_fen === start && moves.every((move, index) => one.moves[index]?.uci === move.uci));
  const board = onBoards?.boards.find(({ subject }) => subject.kind === 'note' && subject.at === at);
  if (board && board.line.moves.length >= moves.length) {
    showBoard(board.id);
    goTo(moves.length);
  } else showMoves(start, moves, moves.length);
}

function Article({ note, topics }: { readonly note: Note } & Pick<Encyclopedia, 'topics'>) {
  const { look } = useWorkspace();
  const rank = rankOf(usePlayer().data?.level.name ?? null);
  const lines = note.boards.map(({ start_fen: start, moves }) => ({ start, moves }));
  const words = writtenFor(note.level, rank);
  return (
    <Page lead={note.title}>
      {words ? <p className="about">{words}</p> : null}
      <Markdown text={paragraphs(note.text)} moves={{ lines, at: lines[0] ? { line: lines[0], length: 0 } : null, onMove: (line) => showLine(note, line, look) }} />
      {note.game ? <p className="about">{gameWords(note.game)}</p> : null}
      <div className="acts">
        {note.has_board ? (
          <Btn look="ink" onClick={() => teach({ note: note.id }, note.title)}>
            Teach me this
          </Btn>
        ) : null}
        <Btn look={note.has_board ? 'bare' : 'ink'} onClick={() => ask(`Tell me more about this: ${note.title}`)}>
          Ask the coach
        </Btn>
      </div>
      <OnTheBoard note={note} />
      {note.related.length > 0 ? (
        <Section title="Goes with it">
          <Rows label="Goes with it" rows={note.related.map((one) => ({ id: one.id, title: one.title, detail: one.about, onClick: () => visit('encyclopedia', one.id) }))} />
        </Section>
      ) : null}
      <Practise note={note} />
      {topics.length > 0 ? <Topics topics={topics} /> : null}
    </Page>
  );
}

/** The note's boards, for where there are no tabs over the board, and what it says about the one on show. */
function OnTheBoard({ note }: { readonly note: Note }) {
  const { look } = useWorkspace();
  const shown = useBoard();
  const boards = look?.boards.flatMap((board) => (board.subject.kind === 'note' && board.subject.id === note.id ? [{ board, subject: board.subject }] : [])) ?? [];
  const now = boards.find(({ board }) => board.id === shown.id);
  if (!now) return null;
  const words = now.subject.answer ? now.subject.question : now.subject.text === note.title ? null : now.subject.text;
  // The line under the board has room for one short sentence, and none beside moves.
  const said = !words || (now.board.line.moves.length === 0 && words.length <= ON_ONE_LINE);
  if (boards.length < 2 && !words) return null;
  return (
    <div className={said ? 'note-boards said' : 'note-boards'}>
      <Section title="On the board" detail={boards.length > 1 ? undefined : now.board.name}>
        {boards.length > 1 ? (
          <Boards label="On the board" boards={boards.map(({ board }) => ({ id: board.id, fen: fenAt(board.line), flip: board.orientation === 'black', title: board.name ?? note.title, current: board.id === shown.id, onClick: () => showBoard(board.id) }))} />
        ) : null}
        {words ? <p>{words}</p> : null}
      </Section>
    </div>
  );
}
const ON_ONE_LINE = 90;

function Practise({ note }: { readonly note: Note }) {
  const { making, error, make } = useSetMaker();
  const game = playOut(note);
  const rows = [
    ...note.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, ...lessonWords(lesson, []), onClick: () => visit('lessons', lesson.id) })),
    ...(game ? [{ id: 'play', title: 'Play it out', detail: game.detail, onClick: () => playStockfish(game) }] : []),
    ...note.puzzles.map(({ title, theme, opening, count }) => ({
      id: `${theme ?? opening}`,
      title,
      detail: making === title ? 'Choosing them now' : 'Puzzles from the library',
      end: puzzleCount(count),
      onClick: () => {
        if (making === null) void make(title, { count: SET, ...(theme ? { theme } : { opening: opening! }) });
      },
    })),
  ];
  if (rows.length === 0 && !note.practise) return null;
  return (
    <Section title="Practise it">
      {note.practise ? <p className="advice">{note.practise}</p> : null}
      {rows.length > 0 ? <Rows label="Practise it" rows={rows} /> : null}
      {error ? <p className="problem" role="alert">{error}</p> : null}
    </Section>
  );
}
/** As many as fit in a short sitting. */
const SET = 10;
