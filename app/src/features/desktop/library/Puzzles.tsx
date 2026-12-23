// The page of puzzles: the brilliant move of the day, brilliant moves of every kind, the player's own, what comes back,
// and everything else by its idea. Whatever is pointed at is a puzzle on the board, ready to be solved there.
import '../styles/lessons.css';
import '../styles/puzzles.css';

import { useRef, useState } from 'react';

import type { BrilliantPage, LevelName, PuzzleSetSummary, PuzzleStarts, TrainingOptions } from '@/api/types';

import { beginPuzzle, openSet, visit } from '../drive/actions';
import { useBrilliant, useProgress, useSets, useStarts, useTraining } from '../drive/data';
import { useGames } from '../games';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Failed, Notice, Skeleton } from '../ui';
import { useArrival } from './arrive';
import { Boards, Filter, Page, Rows, Section } from './Page';
import { useSetMaker } from './practise';
import { Found } from './puzzles/Found';
import { NewSet } from './puzzles/NewSet';
import { againReady, ideaReady, kindReady, missedReady, readySight, setSight, todayReady, USUAL, type Ready } from './puzzles/sights';
import { ideasOf, kindsOf, leadOf, levelBelow, LEVELS, levelTitle, setsToShow, setWords } from './puzzles/words';
import { useSight, useThreadColors, type Sight } from './sight';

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
  const brilliant = useBrilliant();
  const starts = useStarts(null);
  const training = useTraining();
  const error = brilliant.error ?? starts.error ?? training.error;
  if (brilliant.data && starts.data && training.data) return <Choices page={brilliant.data} starts={starts.data} again={training.data.again} />;
  const retry = () => ['brilliant', 'starts:', 'sets:training'].forEach(reload);
  return <Page lead="Puzzles">{error ? <Failed onRetry={retry}>{error}</Failed> : <Skeleton label="Loading the puzzles" rows={6} />}</Page>;
}

function Choices({ page, starts, again }: { readonly page: BrilliantPage; readonly starts: PuzzleStarts; readonly again: TrainingOptions['again'] }) {
  const { today, mine, level } = page;
  const rates = useProgress().data?.puzzles.themes ?? [];
  const maker = useSetMaker();
  const played = useGames().data?.total !== 0;
  const words = leadOf(page, again);
  const missed = missedReady(mine.missed.moves);
  const due = again.first ? againReady(again.first, again.due) : null;
  const ideas = ideasOf(starts, rates).map((idea) => ({ ...idea, ready: ideaReady(idea, idea.theme) }));
  const missing = today === null && ideas.length === 0;

  const first = today ? (today.set_id === null ? readySight(todayReady(today)) : setSight({ id: today.set_id }, 'today')) : due ? readySight(due) : ideas[0] ? readySight(ideas[0].ready) : null;
  const { shown, point } = useSight('puzzles', first);
  const see = (ready: Ready) => void point(readySight(ready));
  const begin = (ready: Ready) => beginPuzzle(ready.board());

  const one = (at: LevelName) => maker.make('one', { count: 1, brilliant: 'any', level: at });
  const easier = levelBelow(level);
  const acts = {
    solve: today ? (
      <>
        <Btn look="ink" onClick={() => begin(todayReady(today))}>Solve it</Btn>
        {easier ? <Btn busy={maker.making === 'one'} onClick={() => void one(easier)}>An easier one</Btn> : null}
      </>
    ) : null,
    goOn: today?.set_id ? <Btn look="ink" onClick={() => openSet({ id: today.set_id! })}>Go on with it</Btn> : null,
    another: <Btn look="ink" busy={maker.making === 'one'} onClick={() => void one(level)}>Another one</Btn>,
    again: due ? <Btn look="ink" onClick={() => begin(due)}>{again.due === 1 ? 'Try it again' : 'Try them again'}</Btn> : null,
    pick: null,
  }[words.does];

  return (
    <Page lead={words.lead} about={words.about} acts={acts}>
      {maker.error ? <Notice tone="error">{maker.error}</Notice> : null}
      {missing ? (
        <Notice
          action={
            played ? (
              <Btn look="quiet" busy={maker.making === 'mine'} onClick={() => void maker.make('mine', { count: USUAL, source: 'mine' })}>Puzzles from my games</Btn>
            ) : (
              <Btn look="quiet" onClick={() => visit('games')}>Add a game</Btn>
            )
          }
        >
          The puzzle library is not on this computer. {played ? 'Your own games still give you puzzles.' : 'Your own games can give you puzzles too, once there are some.'}
        </Notice>
      ) : null}
      <Brilliant page={page} own={starts} shown={shown} onPoint={see} onOpen={begin} />
      {missed || mine.found.count > 0 ? (
        <Section title="In your own games">
          <Rows
            label="In your own games"
            rows={[
              ...(missed
                ? [{ id: 'missed', fen: missed.start.fen, flip: missed.start.orientation === 'black', title: `${mine.missed.count.toLocaleString('en')} you could have played`, detail: `The newest is from your game against ${missed.move.game.opponent}`, current: shown === 'missed', onClick: () => begin(missed) }]
                : []),
              ...(mine.found.moves[0]
                ? [{ id: 'found', fen: mine.found.moves[0].fen, flip: mine.found.moves[0].game.my_color === 'black', title: `${mine.found.count.toLocaleString('en')} you did play`, detail: 'Look at them again', onClick: () => visit('puzzles', 'found') }]
                : []),
            ]}
            onPoint={(id) => {
              if (id === 'missed' && missed) see(missed);
            }}
          />
        </Section>
      ) : null}
      {due && again.first ? (
        <Section title="To repeat">
          <Rows
            label="To repeat"
            rows={[{ id: 'again', fen: again.first.fen, flip: again.first.orientation === 'black', title: again.due === 1 ? 'One that went wrong last time' : `${again.due} that went wrong last time`, detail: again.due === 1 ? 'It comes back until you know it' : 'They come back until you know them', current: shown === 'again', onClick: () => begin(due) }]}
            onPoint={() => see(due)}
          />
        </Section>
      ) : null}
      {ideas.length > 0 ? (
        <Section title="By idea">
          <Rows
            label="By idea"
            rows={ideas.map(({ id, title, about, start, end, ready }) => ({ id, fen: start.fen, flip: start.orientation === 'black', title, detail: about, end, label: end ? `${title}, ${about}, ${end} the first time` : undefined, current: shown === id, onClick: () => begin(ready) }))}
            onPoint={(id) => {
              const idea = ideas.find((one) => one.id === id);
              if (idea) see(idea.ready);
            }}
          />
        </Section>
      ) : null}
      <Sets shown={shown} onPoint={(sight) => void point(sight)} endless={{ busy: maker.making === 'endless', begin: () => void maker.make('endless', { count: 1, endless: true }) }} />
    </Page>
  );
}

/** The level that was picked is still picked when the page opens again. */
let lastLevel: LevelName | null = null;
const keepLevel = (level: LevelName) => {
  lastLevel = level;
};

function Brilliant({ page, own, shown, onPoint, onOpen }: {
  readonly page: BrilliantPage;
  /** Those at the player's own level. */
  readonly own: PuzzleStarts;
  readonly shown: string | null;
  readonly onPoint: (ready: Ready) => void;
  readonly onOpen: (ready: Ready) => void;
}) {
  const [level, setLevel] = useState(lastLevel ?? page.level);
  const [asking, setAsking] = useState(false);
  const { data, error } = useStarts(level === page.level ? null : level);
  const starts = level === page.level ? own : data;
  const there = LEVELS.filter((one) => page.levels.some(({ level: name, count }) => name === one.level && count > 0));
  if (there.length === 0) return null;
  const kinds = starts ? kindsOf(page, starts).map((kind) => ({ ...kind, ready: kindReady(kind, kind.kind, level) })) : [];
  const pick = (next: LevelName) => {
    keepLevel(next);
    setLevel(next);
  };
  const items = [
    ...there.map((one) => ({ id: one.level, label: one.title, on: one.level === level, run: () => pick(one.level) })),
    { id: 'rule', head: 'About them', label: 'What counts?', run: () => setAsking(!asking) },
  ];
  return (
    <Section title="Brilliant moves" filter={<Filter title="Level" items={items}>{levelTitle(level)}</Filter>}>
      {asking ? (
        <p className="rule" role="status">
          {page.rule.join(' ')} That is the rule of this app.
        </p>
      ) : null}
      {starts ? (
        <Boards
          label="Brilliant moves"
          boards={kinds.map(({ id, title, start, ready }) => ({ id, fen: start.fen, flip: start.orientation === 'black', title, current: shown === id, onClick: () => onOpen(ready) }))}
          onPoint={(id) => {
            const kind = kinds.find((one) => one.id === id);
            if (kind) onPoint(kind.ready);
          }}
        />
      ) : error ? (
        <Failed onRetry={() => reload(`starts:${level}`)}>{error}</Failed>
      ) : (
        <Skeleton label="Loading brilliant moves" lines={5} />
      )}
    </Section>
  );
}

const FEW = 6;

function Sets({ shown, onPoint, endless }: {
  readonly shown: string | null;
  readonly onPoint: (sight: Sight) => void;
  readonly endless: { readonly busy: boolean; readonly begin: () => void };
}) {
  const { data, error } = useSets();
  const [all, setAll] = useState(false);
  const colorOf = useThreadColors();
  const sets = setsToShow(data ?? []);
  const rowOf = (set: PuzzleSetSummary) => ({
    id: set.id,
    fen: set.first_fen,
    flip: set.orientation === 'black',
    color: colorOf('puzzles', set.id),
    title: set.title,
    detail: setWords(set),
    current: shown === set.id,
    onClick: () => openSet(set),
  });
  return (
    <Section title="Your sets">
      <div className="acts first">
        <Btn look="quiet" icon="plus" onClick={() => visit('puzzles', 'new')}>Make a set</Btn>
        <Btn look="quiet" busy={endless.busy} onClick={endless.begin}>One after another</Btn>
      </div>
      {error && !data ? <Failed onRetry={() => reload('sets')}>{error}</Failed> : null}
      {!data && !error ? <Skeleton label="Loading your sets" rows={3} /> : null}
      {sets.length > 0 ? (
        <Rows
          label="Your sets"
          rows={sets.slice(0, all ? undefined : FEW).map(rowOf)}
          onPoint={(id) => {
            const set = sets.find((one) => one.id === id);
            if (set) onPoint(setSight(set));
          }}
        />
      ) : null}
      {sets.length > FEW && !all ? <Btn className="all" onClick={() => setAll(true)}>{`Show all ${sets.length}`}</Btn> : null}
    </Section>
  );
}
