// The page of progress: what comes up again and again and what to do about it, how accurate every game was, how the first
// moves turn out and where lost games are lost. The board beside it shows whatever is pointed at, and stands at first where
// the costliest mistake last happened, before the move, and waits for a better one.
import { useRef, useState } from 'react';

import { useSite } from '@/api/site';
import type { Beginning, GamesPage, PlayerDetails, PlayerSite, ProgressReport } from '@/api/types';

import { moreToAnalyse } from '../coverage';
import { playStockfish, toAccount, visit } from '../drive/actions';
import { useCanFetch, useGame, usePlayer, useProgress, useStarts } from '../drive/data';
import { plural } from '../format';
import { refreshGames, useNewestGames } from '../games';
import { isGoing, useJobs } from '../jobs';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Dots, Failed, Notice, Skeleton } from '../ui';
import { useArrival } from './arrive';
import { AddGame } from './games/AddGame';
import { endWords, jobWords, turnWords } from './games/words';
import { OpeningName } from './OpeningName';
import { Filter, Page, Rows, Section } from './Page';
import { AccuracyChart, Legend } from './progress/AccuracyChart';
import { resultWords, underOf } from './progress/chart';
import { OneMistake } from './progress/OneMistake';
import { newestSight, openById, turnSight } from './progress/sights';
import { Stricter } from './progress/Stricter';
import { ideaSight, usePractice, type Practice } from './progress/usePractice';
import { accuracyWords, costWords, countedOnly, daysWords, ideasOf, latelyWords, leadOf, lookWords, lostWords, mistakesOf, PHASES, ratesWords, scoreWords, wonShare } from './progress/words';
import { pictureSight } from './sight';
import { useThings, type Thing } from './things';

export function Progress() {
  const { at } = useWorkspace();
  const { data, error } = useProgress();
  // What the page begins with depends on them, so nothing is drawn that would move when they come.
  const player = usePlayer();
  const newest = useNewestGames();
  const practice = usePractice();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  const mistake = data?.mistakes.find(({ pattern }) => pattern === at);
  const ready = data && [player, newest].every((one) => one.data || one.error);
  return (
    <div ref={place} className="progress" {...arrival}>
      {ready ? (
        mistake ? <OneMistake key={mistake.pattern} mistake={mistake} report={data} site={player.data?.site ?? null} practice={practice} /> : <Report report={data} player={player.data} newest={newest.data} practice={practice} />
      ) : (
        <Page name="Progress">{error ? <Failed onRetry={() => reload('progress')}>{error}</Failed> : <Skeleton label="Loading your progress" rows={6} />}</Page>
      )}
    </div>
  );
}

/** As many as are worth a look at once. */
const FIRST = 4;
const ALL = new Set(['won', 'drew', 'lost'] as const);

function Report({ report, player, newest, practice }: { readonly report: ProgressReport; readonly player: PlayerDetails | null; readonly newest: GamesPage | null; readonly practice: Practice }) {
  const { over_time: over, games, lost_in: lost, puzzles } = report;
  const [all, setAll] = useState(false);
  const [last, setLast] = useState<number | null>(null);
  const starts = useStarts(player?.level.name ?? null).data;
  const fetches = useCanFetch();
  const lead = leadOf(report, newest?.total ?? 0, player?.games ?? 0, player?.analysed_games ?? 0, player?.site ?? null, fetches);

  const dots = games.map((game) => ({
    id: `game:${game.id}`,
    sight: turnSight(`game:${game.id}`, game.id),
    under: { title: <Ended id={game.id}>{resultWords(game)}</Ended>, about: <Turned id={game.id} /> },
    act: { label: 'Go through it', run: () => openById(game.id) },
  }));
  const rowsOf = (some: ReturnType<typeof mistakesOf>) => some.mistakes.map((one) => ({
    id: one.pattern,
    sight: newestSight(one),
    fen: one.board?.fen,
    flip: one.board?.orientation === 'black',
    title: one.title,
    detail: costWords(one, some.games),
    end: practice.making === one.pattern ? <Dots /> : 'Work on it',
    label: `${one.title}, ${costWords(one, some.games)}. Work on it`,
    under: { title: one.title, about: one.meaning },
    act: { label: 'Work on it', run: () => practice.onMistake(one), busy: practice.making === one.pattern },
    also: <Btn onClick={() => visit('progress', one.pattern)}>How do you know?</Btn>,
  }));
  const mistakes = rowsOf(mistakesOf(report, null));
  const counts = mistakesOf(report, last);
  const costly = rowsOf(counts);
  const spans = [null, ...(report.lately ?? []).map(({ games: some }) => some)].map((some) => ({
    id: String(some),
    label: some === null ? 'All games' : `Last ${some} games`,
    on: some === last,
    run: () => setLast(some),
  }));
  const begun = report.beginnings.map((one) => {
    const { color, moves, board } = one;
    const name = one.name ?? moves;
    const run = () => playStockfish({ fen: board?.fen, color, title: name });
    return {
      id: `begin:${color}:${moves}`,
      sight: board && pictureSight(`begin:${color}:${moves}`, name, board),
      side: color,
      title: <OpeningName>{name}</OpeningName>,
      detail: moves,
      end: <Shares of={one} />,
      label: `${name}, ${moves}: ${scoreWords(one)}. Play it from there`,
      under: { title: name, about: `${moves} came up in ${plural(one.games, 'game')}: ${scoreWords(one)}.` },
      act: { label: 'Play it from here', run },
    };
  });
  const most = Math.max(...lost.parts.map((part) => part.games));
  const phases = lost.parts.flatMap(({ phase, games: count, newest: last }) => {
    if (!last) return [];
    const id = `lost:${phase}`;
    const run = () => openById(last.game_id, last.ply);
    return [{
      id,
      sight: turnSight(id, last.game_id, last.ply),
      title: PHASES[phase],
      end: <span className="counted"><span><i className="lost" style={{ width: `${(count / most) * 100}%` }} /></span><b>{count}</b></span>,
      label: `${PHASES[phase]}, ${plural(count, 'game')}. Go through the newest`,
      under: { title: `${PHASES[phase]}: ${count} of ${lost.games}`, about: <Turned id={last.game_id} /> },
      act: { label: 'Go through it', run },
    }];
  });
  const ideas = ideasOf(puzzles, starts).map((idea) => ({
    id: idea.id,
    sight: ideaSight(idea),
    fen: idea.start.fen,
    flip: idea.start.orientation === 'black',
    title: idea.title,
    detail: idea.detail,
    end: 'Work on it',
    label: `${idea.title}, ${idea.detail}. Work on it`,
    under: { title: idea.title, about: `${idea.detail}.` },
    act: { label: 'Work on it', run: () => practice.onIdea(idea) },
  }));

  const things: readonly Thing[] = [...mistakes, ...dots, ...begun, ...phases, ...ideas];
  const { shown, choices, see, begin, under } = useThings('progress', things, mistakes.find(({ id }) => id === lead.mistake?.pattern) ?? dots.at(-1) ?? begun[0] ?? null);
  const days = daysWords(report.days_in_a_row);
  const counted = lead.does === 'kind' ? null : countedOnly(report, player);
  return (
    <Page
      name="Progress"
      lead={lead.lead}
      about={[lead.about, counted].filter(Boolean).join(' ')}
      begin={lead.does === 'work' ? begin : undefined}
      acts={lead.does === 'work' ? undefined : <Acts does={lead.does} report={report} player={player} newest={newest} />}
    >
      {under}
      <Going />
      {practice.error ? <Notice tone="error">{practice.error}</Notice> : null}
      {games.length > 0 ? (
        <Section title="Accuracy" filter={<Legend outcomes={new Set(games.map(({ outcome }) => outcome))} line={over.blocks.length > 0 ? `Average of ${over.games_each}` : undefined} under={underOf(games)} />} about={accuracyWords(over, games.length)}>
          <Stricter />
          <AccuracyChart games={games} each={over.games_each} shown={shown?.replace(/^game:/, '') ?? null} onPoint={(id) => see(`game:${id}`)} onOpen={openById} />
        </Section>
      ) : null}
      {mistakes.length > 0 ? (
        <Section
          title="What costs you most"
          filter={spans.length > 1 ? <Filter title="Which games" items={spans}>{spans.find(({ on }) => on)?.label}</Filter> : undefined}
          about={last === null ? undefined : latelyWords(costly.length, counts.games, report.games_needed)}
        >
          {costly.length > 0 ? <Rows label="What costs you most" rows={choices(all ? costly : costly.slice(0, FIRST))} onPoint={see} /> : null}
          {costly.length > FIRST && !all ? <Btn look="quiet" className="more" onClick={() => setAll(true)}>{`All ${costly.length}`}</Btn> : null}
        </Section>
      ) : null}
      {begun.length > 0 ? (
        <Section title="Your first moves" filter={<Legend outcomes={ALL} bars />} about="How often you won, in all your games of this kind, also those I have not looked at.">
          <div className="sides">
            {(['white', 'black'] as const).map((side) => {
              const some = begun.filter((one) => one.side === side);
              const label = side === 'white' ? 'With White' : 'With Black';
              return some.length > 0 ? <div key={side} className="bars"><h3>{label}</h3><Rows label={label} rows={choices(some)} onPoint={see} /></div> : null;
            })}
          </div>
        </Section>
      ) : null}
      {phases.length > 0 ? (
        <Section title="Where lost games turned" about={lostWords(lost.games, report.games_needed)}>
          <div className="bars half"><Rows label="Where lost games turned" rows={choices(phases)} onPoint={see} /></div>
        </Section>
      ) : null}
      {ideas.length > 0 ? (
        <Section title="Puzzles by idea" detail={ratesWords(puzzles)}>
          <Rows label="Puzzles by idea" rows={choices(ideas)} onPoint={see} />
        </Section>
      ) : null}
      {days ? <p className="days-kept">{days}</p> : null}
    </Page>
  );
}

/** Won, drawn and lost, one after another, and how many of a hundred were won. */
const Shares = ({ of }: { readonly of: Beginning }) => (
  <span className="counted">
    <span>{(['won', 'drew', 'lost'] as const).map((one) => (of[one] > 0 ? <i key={one} className={one} style={{ flex: `${of[one]} 1 0` }} /> : null))}</span>
    <b>{wonShare(of)}</b>
  </span>
);

/** How a game ended, once it is here. */
function Ended({ id, children }: { readonly id: string; readonly children: string }) {
  const { data } = useGame(id);
  return data ? endWords(data) : children;
}
/** Against whom it was, and what turned it. */
function Turned({ id }: { readonly id: string }) {
  const { data } = useGame(id);
  return data ? `Against ${data.opponent}. ${turnWords(data.verdict)}` : null;
}

/** What there is to do before there is something to work on. */
function Acts({ does, report, player, newest }: { readonly does: 'kind' | 'look' | 'begin'; readonly report: ProgressReport; readonly player: PlayerDetails | null; readonly newest: GamesPage | null }) {
  const fetches = useCanFetch();
  const { hosted } = useSite();
  const [opened] = useState(Date.now);
  // Only their own computer can fetch and analyse, and only for who has an account. Puzzles count everywhere.
  if (!fetches) return <Btn look="ink" onClick={() => visit('puzzles')}>Solve puzzles</Btn>;
  if (does === 'kind') return <Btn look="ink" onClick={() => visit('you', 'change')}>Count another kind</Btn>;
  if (does === 'begin' || !player?.site) return <Bring site={player?.site ?? null} />;
  const more = newest && moreToAnalyse(newest.games, report.analysed_games, report.games_needed, opened, hosted);
  return <LookBtn days={more?.days}>{more ? lookWords(more.games, report.analysed_games, newest.total) : 'Look for new games'}</LookBtn>;
}

/** Has games fetched and looked at. While that goes on it says so, since the line about it can be out of sight on a phone. */
function LookBtn({ days, children }: { readonly days?: number; readonly children: string }) {
  const going = useJobs().some((job) => job.kind !== 'game' && isGoing(job));
  return going ? <Btn look="ink" icon="refresh-cw" busy>Looking at games</Btn> : <Btn look="ink" onClick={() => void refreshGames(days)}>{children}</Btn>;
}

/** The ways to have more games of one's own here. */
function Bring({ site }: { readonly site: PlayerSite | null }) {
  const { hosted } = useSite();
  const [adding, setAdding] = useState(false);
  return (
    <>
      {site ? <LookBtn>Look for new games</LookBtn> : <Btn look="ink" onClick={toAccount}>From Chess.com or Lichess</Btn>}
      {/* The hosted copy keeps no game that was pasted. */}
      {hosted ? null : <Btn onClick={() => setAdding(true)}>Paste a game</Btn>}
      {adding ? <AddGame onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/** Games that are being fetched or looked at change this page when they are done. */
function Going() {
  const job = useJobs().find(({ kind }) => kind !== 'game');
  if (!job) return null;
  if (job.status === 'failed') return <Failed onRetry={() => void refreshGames()}>{job.error ?? 'New games could not be fetched.'}</Failed>;
  return <Notice>{jobWords(job)}</Notice>;
}
