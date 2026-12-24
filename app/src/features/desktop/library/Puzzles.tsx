// The page of puzzles. The set the player is in comes first, puzzle by puzzle, then what their own games are good for, the
// motifs, brilliant moves of every kind, and the sets they have. What is pointed at lies on the board, with a word about it
// under the board, and can be solved there at once.
import { useRef, useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import type { BrilliantPage, LevelName, PuzzleSet, PuzzleSetSummary, PuzzleStarts, TrainingOptions } from '@/api/types';
import { resumeIndex, setStatus, useSetProgress, type SetProgress } from '@/features/puzzle/setProgress';

import { beginPuzzle, openSet, visit } from '../drive/actions';
import { useBrilliant, useEncyclopedia, useProgress, useSets, useStarts, useTraining } from '../drive/data';
import { useGames } from '../games';
import { reload, useResource } from '../resource';
import { colorName } from '../store/model';
import { useWorkspace } from '../store/workspace';
import { Btn, Failed, Notice } from '../ui';
import { useArrival } from './arrive';
import { Boards, Coming, Entries, Filter, Page, Section, UnderBoard } from './Page';
import { useSetMaker } from './practise';
import { newestSight } from './progress/sights';
import { Found } from './puzzles/Found';
import { NewSet } from './puzzles/NewSet';
import { againReady, foundSight, ideaReady, kindReady, missedReady, openPuzzleOf, puzzleSight, readySight, setSight, todayReady, USUAL } from './puzzles/sights';
import { againWords, cameOf, howOften, ideasOf, kindsOf, leadOf, levelBelow, LEVELS, levelTitle, missedWords, puzzleName, puzzleWords, setAct, setAtHand, setLead, setsToShow, setWords, tenAround } from './puzzles/words';
import { pictureSight, useSight, useThreadColors, type Sight } from './sight';

/** `at` is nothing, "new" for making a set, or "found" for the brilliant moves the player has played. */
export function Puzzles() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  return (
    <div ref={place} className="puzzles" {...arrival}>
      {at === 'new' ? <NewSet /> : at === 'found' ? <Found /> : <Practise />}
    </div>
  );
}

function Practise() {
  const [brilliant, starts, training, sets] = [useBrilliant(), useStarts(null), useTraining(), useSets()];
  const hand = setAtHand(sets.data ?? []);
  const id = hand?.id ?? '';
  const whole = useResource<PuzzleSet>(hand && `set:${id}`, () => api.puzzleSet(id));
  const progress = useSetProgress(id);
  const error = brilliant.error ?? starts.error ?? training.error ?? sets.error;
  if (brilliant.data && starts.data && training.data && sets.data && (!hand || whole.error || (whole.data && progress))) {
    const open = hand && whole.data && progress ? { set: whole.data, summary: hand, progress } : null;
    return <Choices page={brilliant.data} starts={starts.data} again={training.data.again} sets={sets.data} open={open} />;
  }
  const retry = () => ['brilliant', 'starts:', 'sets:training', 'sets'].forEach(reload);
  return <Page name="Puzzles">{error ? <Failed onRetry={retry}>{error}</Failed> : <Coming what="boards" count={10} label="Loading the puzzles" />}</Page>;
}

interface Open {
  readonly set: PuzzleSet;
  readonly summary: PuzzleSetSummary;
  readonly progress: SetProgress;
}

/** Something of the page: what it puts on the board, what is said about it there, and what begins it. */
interface Thing {
  readonly id: string;
  /** Null when it shows nothing of its own. */
  readonly sight: Sight | null;
  readonly under: { readonly title: string; readonly about: string };
  readonly act: { readonly label: string; readonly run: () => void; readonly busy?: boolean };
  /** The note of the encyclopedia about it. */
  readonly note?: string | null;
  readonly also?: ReactNode;
}

function Choices({ page, starts, again, sets, open }: {
  readonly page: BrilliantPage;
  readonly starts: PuzzleStarts;
  readonly again: TrainingOptions['again'];
  readonly sets: readonly PuzzleSetSummary[];
  readonly open: Open | null;
}) {
  const { today, mine, level: own } = page;
  const maker = useSetMaker();
  const played = useGames().data?.total !== 0;
  const { data: report, error: uncounted } = useProgress();
  /** What their games are good for can take the server some seconds, and its place is kept meanwhile. */
  const counting = !report && !uncounted && played;
  const notes = useEncyclopedia().data?.topics.flatMap((topic) => topic.notes) ?? null;
  const colorOf = useThreadColors();
  const [level, setLevel] = useState(lastLevel ?? own);
  const levelStarts = useStarts(level === own ? null : level);

  // ---------- the set at hand ----------
  const at = open ? Math.min(resumeIndex(open.set, open.progress), open.set.puzzles.length - 1) : 0;
  const puzzles = (open?.set.puzzles ?? []).map((puzzle, index) => {
    const result = open!.progress.results[puzzle.id];
    return {
      id: puzzle.id,
      sight: puzzleSight(open!.set, open!.progress, index),
      under: { title: `${colorName(puzzle.orientation)} to move`, about: puzzleWords(puzzle, index, open!.set.puzzles.length, result) },
      act: { label: cameOf(result) ? 'Look at it again' : 'Solve it', run: () => openPuzzleOf(open!.set, open!.progress, index) },
      fen: puzzle.fen,
      flip: puzzle.orientation === 'black',
      title: puzzleName(puzzle, index),
      came: cameOf(result),
    };
  });

  // ---------- from the player's own games ----------
  const [miss, found] = [mine.to_solve.first, mine.found.moves[0]];
  const missed = miss ? { ...missedWords(mine), fen: miss.fen, flip: miss.orientation === 'black', ready: missedReady(miss, mine.to_solve.count) } : null;
  const fromGames = [
    ...(missed
      ? [{ ...missed, id: 'missed', sight: readySight(missed.ready), under: { title: `${colorName(miss!.orientation)} to move`, about: `You could have played something brilliant here. ${missed.detail}.` }, act: { label: 'Solve it', run: () => beginPuzzle(missed.ready.board()) } }]
      : []),
    ...(found
      ? [{
          id: 'found', sight: { ...foundSight(found), id: 'found' }, fen: found.fen, flip: found.game.my_color === 'black',
          title: `${mine.found.count.toLocaleString('en')} brilliant ${mine.found.count === 1 ? 'move' : 'moves'} you played`, detail: 'Look at them again',
          under: { title: found.brilliant.title, about: `You played it against ${found.game.opponent}.` },
          act: { label: 'See them all', run: () => visit('puzzles', 'found') },
        }]
      : []),
    ...(report?.mistakes ?? []).flatMap((mistake) => {
      const { pattern, title, meaning, board } = mistake;
      const run = () => void maker.make(pattern, { count: USUAL, pattern, source: 'mine' });
      return board ? [{ id: pattern, sight: newestSight(mistake), fen: board.fen, flip: board.orientation === 'black', title, detail: howOften(mistake), under: { title, about: `${meaning} ${howOften(mistake)}.` }, act: { label: 'Practise it', run, busy: maker.making === pattern } }] : [];
    }),
  ].slice(0, FROM_GAMES);

  // ---------- what comes back ----------
  const due = again.first ? againReady(again.first, again.due) : null;
  const back = due && again.first
    ? [{ id: 'again', sight: readySight(due), fen: again.first.fen, flip: again.first.orientation === 'black', title: again.due === 1 ? 'One that went wrong' : `${again.due} that went wrong`, detail: again.due === 1 ? 'It comes back until you know it' : 'They come back until you know them', under: { title: `${colorName(again.first.orientation)} to move`, about: againWords(again.due) }, act: { label: again.due === 1 ? 'Try it again' : 'Try them again', run: () => beginPuzzle(due.board()) } }]
    : [];

  // ---------- motifs ----------
  const motifs = ideasOf(starts, report?.puzzles.themes ?? []).map((idea) => {
    const ready = ideaReady(idea, idea.theme);
    const about = notes?.find(({ id }) => id === idea.note);
    const picture = about?.board;
    return {
      id: idea.id,
      // The motif itself where there is a picture of it, and otherwise the puzzle that would begin.
      sight: picture ? pictureSight(idea.id, idea.title, picture) : readySight(ready),
      fen: picture?.fen ?? idea.start.fen,
      flip: (picture ?? idea.start).orientation === 'black',
      title: idea.title,
      detail: idea.end,
      note: about?.id ?? null,
      under: { title: idea.title, about: `${idea.about}.${idea.end ? ` You had ${idea.end} the first time.` : ''}` },
      act: { label: 'Practise it', run: () => beginPuzzle(ready.board()) },
    };
  });
  const { tried = 0, first_try: first = 0, enough = 1 } = report?.puzzles ?? {};

  // ---------- brilliant moves ----------
  const easier = levelBelow(own);
  const one = (which: LevelName) => void maker.make('one', { count: 1, brilliant: 'any', level: which });
  const ofToday = today
    ? [{
        id: 'today', sight: today.set_id === null ? readySight(todayReady(today)) : setSight({ id: today.set_id }, 'today'), fen: today.fen, flip: today.orientation === 'black', title: 'Today’s',
        came: today.result === 'solved' ? ('right' as const) : today.result === 'failed' ? ('wrong' as const) : undefined,
        under: { title: leadOf(page, again).lead, about: leadOf(page, again).about },
        act: today.set_id === null ? { label: 'Solve it', run: () => beginPuzzle(todayReady(today).board()) } : today.result === null ? { label: 'Go on with it', run: () => openSet({ id: today.set_id! }) } : { label: 'Another one', run: () => one(own), busy: maker.making === 'one' },
        also: today.set_id === null && easier ? <Btn busy={maker.making === 'one'} onClick={() => one(easier)}>An easier one</Btn> : null,
      }]
    : [];
  const atLevel = level === own ? starts : levelStarts.data;
  const kinds = (atLevel ? kindsOf(page, atLevel) : []).map((kind) => {
    const ready = kindReady(kind, kind.kind, level);
    return { id: kind.id, sight: readySight(ready), fen: kind.start.fen, flip: kind.start.orientation === 'black', title: kind.title, under: { title: kind.title, about: kind.meaning }, act: { label: 'Solve it', run: () => beginPuzzle(ready.board()) } };
  });

  // ---------- the sets ----------
  const rows = setsToShow(sets).filter(({ id }) => id !== open?.set.id).map((set) => {
    const act = { label: setAct(set), run: () => openSet(set) };
    return { id: set.id, sight: setSight(set), fen: set.first_fen, flip: set.orientation === 'black', color: colorOf('puzzles', set.id), title: set.title, detail: setWords(set), ahead: `set:${set.id}`, under: { title: set.title, about: set.rationale || setWords(set) }, act };
  });

  const things: readonly Thing[] = [...puzzles, ...ofToday, ...back, ...fromGames, ...motifs, ...kinds, ...rows];
  /** What the page begins with. */
  const next = puzzles[at] ?? things[0];
  const { shown, point } = useSight('puzzles', next?.sight ?? null);
  const on = things.find(({ id }) => id === (shown ?? next?.id));
  const choices = <T extends Thing>(some: readonly T[]) => some.map((thing) => ({ ...thing, current: shown === thing.id, onClick: thing.act.run }));
  const see = (id: string) => {
    const sight = things.find((thing) => thing.id === id)?.sight;
    if (sight) void point(sight);
  };

  const beginOf = (thing: Thing | undefined, note = true) =>
    thing ? (
      <>
        <Btn look="ink" busy={thing.act.busy} onClick={thing.act.run}>{thing.act.label}</Btn>
        {note && thing.note ? <Btn onClick={() => visit('encyclopedia', thing.note!)}>Read about it</Btn> : null}
        {thing.also}
      </>
    ) : null;
  const status = open && setStatus(open.summary, open.progress);
  const lead = status ? setLead(open.summary, status.total, status.kind === 'new' ? 0 : status.done, status.kind === 'new' ? 0 : status.firstTry) : leadOf(page, again);
  const missing = today === null && motifs.length === 0;
  return (
    <Page
      name="Puzzles"
      {...lead}
      begin={beginOf(next, false)}
      tools={
        <>
          <Btn look="quiet" icon="plus" onClick={() => visit('puzzles', 'new')}>Make a set</Btn>
          {missing ? null : <Btn look="quiet" busy={maker.making === 'endless'} onClick={() => void maker.make('endless', { count: 1, endless: true })}>One after another</Btn>}
        </>
      }
    >
      {on ? <UnderBoard title={on.under.title} acts={beginOf(on)}>{on.under.about}</UnderBoard> : null}
      {maker.error ? <div ref={(node) => node?.scrollIntoView({ block: 'nearest' })}><Notice tone="error">{maker.error}</Notice></div> : null}
      {missing ? (
        <Notice action={played ? undefined : <Btn look="quiet" onClick={() => visit('games')}>Add a game</Btn>}>
          The puzzle library is not on this computer. {played ? 'Your own games still give you puzzles.' : 'Your own games can give you puzzles too, once there are some.'}
        </Notice>
      ) : null}
      {puzzles.length > 0 ? <SetOf puzzles={choices(puzzles)} at={at} label={open!.set.title} onPoint={see} /> : null}
      {back.length > 0 ? (
        <Section title="To repeat">
          <Entries label="To repeat" entries={choices(back)} onPoint={see} />
        </Section>
      ) : null}
      {fromGames.length > 0 || counting ? (
        <Section title="From your own games">
          {counting ? <Coming what="entries" count={FROM_GAMES} label="Loading what your games are good for" /> : <Entries label="From your own games" entries={choices(fromGames)} onPoint={see} />}
        </Section>
      ) : null}
      {motifs.length > 0 ? (
        <Section title="Motifs" detail={tried >= enough ? `${first} of ${tried} right the first time` : undefined}>
          <Boards label="Motifs" boards={choices(motifs)} onPoint={see} />
        </Section>
      ) : null}
      <Brilliant page={page} level={level} onLevel={(next) => { keepLevel(next); setLevel(next); }} error={levelStarts.error}>
        {atLevel ? <Boards label="Brilliant moves" boards={choices([...ofToday, ...kinds])} onPoint={see} /> : null}
      </Brilliant>
      <Sets sets={choices(rows)} onPoint={see} />
    </Page>
  );
}

const FROM_GAMES = 6;

/** The puzzles of the set at hand as boards one can go to. Of a long set the ten around the one that is next. */
function SetOf({ puzzles, at, label, onPoint }: { readonly puzzles: Parameters<typeof Boards>[0]['boards']; readonly at: number; readonly label: string; readonly onPoint: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const [from, to] = all ? [0, puzzles.length] : tenAround(puzzles.length, at);
  return (
    <div className="at-hand">
      <Boards label={label} boards={puzzles.slice(from, to)} onPoint={onPoint} />
      {to - from < puzzles.length ? <Btn className="all" onClick={() => setAll(true)}>{`Show all ${puzzles.length}`}</Btn> : null}
    </div>
  );
}

/** The level that was picked is still picked when the page opens again. */
let lastLevel: LevelName | null = null;
const keepLevel = (level: LevelName) => {
  lastLevel = level;
};

function Brilliant({ page, level, onLevel, error, children }: {
  readonly page: BrilliantPage;
  readonly level: LevelName;
  readonly onLevel: (level: LevelName) => void;
  readonly error: string | null;
  /** Nothing while the puzzles of another level are on their way. */
  readonly children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const there = LEVELS.filter((one) => page.levels.some(({ level: name, count }) => name === one.level && count > 0));
  if (there.length === 0) return null;
  const items = [
    ...there.map((one) => ({ id: one.level, label: one.title, on: one.level === level, run: () => onLevel(one.level) })),
    { id: 'rule', head: 'About them', label: 'What counts?', run: () => setAsking(!asking) },
  ];
  return (
    <Section title="Brilliant moves" filter={<Filter title="Level" items={items}>{levelTitle(level)}</Filter>}>
      {asking ? (
        <p className="rule" role="status">
          {page.rule.join(' ')} That is the rule of this app.
        </p>
      ) : null}
      {children ?? (error ? <Failed onRetry={() => reload(`starts:${level}`)}>{error}</Failed> : <Coming what="boards" count={8} label="Loading brilliant moves" />)}
    </Section>
  );
}

const FEW = 6;

function Sets({ sets, onPoint }: { readonly sets: Parameters<typeof Entries>[0]['entries']; readonly onPoint: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (sets.length === 0) return null;
  return (
    <Section title="Your sets">
      <Entries label="Your sets" entries={sets.slice(0, all ? undefined : FEW)} onPoint={onPoint} />
      {sets.length > FEW && !all ? <Btn className="all" onClick={() => setAll(true)}>{`Show all ${sets.length}`}</Btn> : null}
    </Section>
  );
}
