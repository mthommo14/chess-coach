// The page of progress: what comes up again and again, how sure that is, and what to do about it. The board beside it
// stands where it last happened, before the move, and waits for a better one.
import '../styles/progress.css';

import { useRef, useState } from 'react';

import { useSite } from '@/api/site';
import type { GamesPage, PlayerDetails, PlayerSite, ProgressReport } from '@/api/types';

import { moreToAnalyse } from '../coverage';
import { playStockfish, visit } from '../drive/actions';
import { usePlayer, useProgress, useStarts } from '../drive/data';
import { plural } from '../format';
import { refreshGames, useNewestGames } from '../games';
import { isGoing, useJobs } from '../jobs';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Dots, Failed, Notice, Skeleton } from '../ui';
import { useArrival } from './arrive';
import { AddGame } from './games/AddGame';
import { jobWords } from './games/words';
import { Page, Rows, Section } from './Page';
import { Accuracy } from './progress/Accuracy';
import { OneMistake } from './progress/OneMistake';
import { newestSight } from './progress/sights';
import { ideaSight, usePractice, type Practice } from './progress/usePractice';
import { countedOnly, daysWords, ideasOf, leadOf, lookWords, oftenWords } from './progress/words';
import { useSight, useThreadColors } from './sight';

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
        <Page lead="Progress">{error ? <Failed onRetry={() => reload('progress')}>{error}</Failed> : <Skeleton label="Loading your progress" rows={6} />}</Page>
      )}
    </div>
  );
}

/** As many as are worth a look at once. */
const FIRST = 5;

function Report({ report, player, newest, practice }: { readonly report: ProgressReport; readonly player: PlayerDetails | null; readonly newest: GamesPage | null; readonly practice: Practice }) {
  const { analysed_games: seen, mistakes, over_time: over, puzzles } = report;
  const [all, setAll] = useState(false);
  const colorOf = useThreadColors();
  const starts = useStarts(player?.level.name ?? null).data;
  const lead = leadOf(report, newest?.total ?? 0, player?.games ?? 0, player?.analysed_games ?? 0, player?.site ?? null);
  const { shown, point } = useSight('progress', lead.mistake && newestSight(lead.mistake));
  const ideas = ideasOf(puzzles, starts);
  const days = daysWords(report.days_in_a_row);
  const counted = lead.does === 'kind' ? null : countedOnly(report, player);
  return (
    <Page lead={lead.lead} about={[lead.about, counted].filter(Boolean).join(' ')} acts={<Acts lead={lead} report={report} player={player} newest={newest} practice={practice} />}>
      <Going />
      {practice.error ? <Notice tone="error">{practice.error}</Notice> : null}
      <Accuracy over={over} />
      {mistakes.length > 0 ? (
        <Section title="What costs you most" detail="by win chance lost">
          <Rows
            label="What costs you most"
            rows={(all ? mistakes : mistakes.slice(0, FIRST)).map((one) => ({
              id: one.pattern,
              fen: one.board?.fen,
              flip: one.board?.orientation === 'black',
              color: one.newest && colorOf('game', one.newest.game_id),
              title: one.title,
              detail: oftenWords(one, seen),
              end: practice.making === one.pattern ? <Dots /> : 'Work on it',
              label: `${one.title}, ${oftenWords(one, seen)}. Work on it`,
              current: shown === one.pattern,
              onClick: () => practice.onMistake(one),
            }))}
            onPoint={(id) => {
              const sight = newestSight(mistakes.find(({ pattern }) => pattern === id)!);
              if (sight) void point(sight);
            }}
          />
          {mistakes.length > FIRST && !all ? <Btn look="quiet" className="more" onClick={() => setAll(true)}>{`All ${mistakes.length}`}</Btn> : null}
        </Section>
      ) : null}
      {ideas.length > 0 ? (
        <Section title="Puzzles by idea" detail={puzzles.rate === null ? `${plural(puzzles.tried, 'puzzle')} so far` : `${puzzles.first_try} of ${puzzles.tried} the first time`}>
          <Rows
            label="Puzzles by idea"
            rows={ideas.map((idea) => ({
              id: idea.id,
              fen: idea.start.fen,
              flip: idea.start.orientation === 'black',
              title: idea.title,
              detail: idea.detail,
              end: 'Work on it',
              label: `${idea.title}, ${idea.detail}. Work on it`,
              current: shown === idea.id,
              onClick: () => practice.onIdea(idea),
            }))}
            onPoint={(id) => {
              void point(ideaSight(ideas.find((one) => one.id === id)!));
            }}
          />
        </Section>
      ) : null}
      {days ? <p className="days">{days}</p> : null}
    </Page>
  );
}

/** What there is to do about it. */
function Acts({ lead: { does, mistake }, report, player, newest, practice }: {
  readonly lead: ReturnType<typeof leadOf>;
  readonly report: ProgressReport;
  readonly player: PlayerDetails | null;
  readonly newest: GamesPage | null;
  readonly practice: Practice;
}) {
  const { hosted } = useSite();
  const [opened] = useState(Date.now);
  const how = mistake ? <Btn onClick={() => visit('progress', mistake.pattern)}>How do you know?</Btn> : null;
  const play = <Btn look="ink" onClick={() => playStockfish()}>Play now</Btn>;
  switch (does) {
    case 'work':
      return (
        <>
          <Btn look="ink" busy={practice.making === mistake!.pattern} onClick={() => practice.onMistake(mistake!)}>Work on it</Btn>
          {how}
        </>
      );
    case 'kind':
      return <Btn look="ink" onClick={() => visit('you', 'change')}>Count another kind</Btn>;
    case 'look': {
      // Only their own computer can fetch and analyse, and only for who has an account.
      if (hosted || !player?.site) return <>{hosted ? play : <Bring site={null} />}{how}</>;
      const more = newest && moreToAnalyse(newest.games, report.analysed_games, report.games_needed, opened);
      return (
        <>
          <LookBtn days={more?.days}>{more ? lookWords(more.games, report.analysed_games, newest.total) : 'Look for new games'}</LookBtn>
          {how}
        </>
      );
    }
    case 'begin':
      return hosted ? play : <Bring site={player?.site ?? null} />;
  }
}

/** Has games fetched and looked at. While that goes on it says so, since the line about it can be out of sight on a phone. */
function LookBtn({ days, children }: { readonly days?: number; readonly children: string }) {
  const going = useJobs().some((job) => job.kind !== 'game' && isGoing(job));
  return going ? <Btn look="ink" icon="refresh-cw" busy>Looking at games</Btn> : <Btn look="ink" onClick={() => void refreshGames(days)}>{children}</Btn>;
}

/** The ways to have more games of one's own here. */
function Bring({ site }: { readonly site: PlayerSite | null }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      {site ? <LookBtn>Look for new games</LookBtn> : <Btn look="ink" onClick={() => visit('you', 'change')}>From Chess.com or Lichess</Btn>}
      <Btn onClick={() => setAdding(true)}>Paste a game</Btn>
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
