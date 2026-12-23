import { useState } from 'react';

import { api } from '@/api/client';
import { useSite } from '@/api/site';
import type { GameSummary, ProgressMistake, ProgressReport } from '@/api/types';

import { moreToAnalyse } from '../coverage';
import { openGame } from '../drive/actions';
import { useProgress } from '../drive/data';
import { dayText, plural } from '../format';
import { refreshGames, useNewestGames } from '../games';
import { Icon } from '../Icon';
import { isGoing, useJobs } from '../jobs';
import { reload } from '../resource';
import { Blank, Btn, Failed, Row, Skeleton } from '../ui';
import { rowOf } from './games/words';
import { useSetMaker } from './practise';

const OTHERS = 5;

export function ProgressLibrary() {
  const { data, error } = useProgress();
  const [looking, setLooking] = useState<ProgressMistake | null>(null);
  const maker = useSetMaker();
  if (!data) return error ? <Failed onRetry={() => reload('progress')}>{error}</Failed> : <Skeleton label="Loading your progress" lines={5} />;
  if (looking) return <Examples mistake={looking} maker={maker} onBack={() => setLooking(null)} />;
  const top = data.mistakes.find((one) => one.pattern === data.trend?.pattern) ?? data.mistakes[0];
  if (!top) {
    return (
      <>
        <Blank title={data.analysed_games > 0 ? 'No repeated mistakes yet' : 'No analysed games yet'} />
        <More report={data} />
      </>
    );
  }
  const others = data.mistakes.filter((one) => one !== top).slice(0, OTHERS);
  return (
    <>
      <div className="meta">{plural(data.analysed_games, 'analysed game')}</div>
      <h1>{top.title}</h1>
      <p>{trendText(data, top)}</p>
      <div className="actions">
        <Practise mistake={top} maker={maker} />
        <Btn onClick={() => setLooking(top)}>Examples</Btn>
      </div>
      {maker.error ? <p className="bad">{maker.error}</p> : null}
      {others.length > 0 ? (
        <>
          <h3 className="movesh">Other mistakes</h3>
          {others.map((one) => (
            <Row key={one.pattern} icon="crosshair" title={one.title} label={`${one.title}, ${plural(one.count, 'time')} in ${plural(one.games, 'game')}`} extra={one.count} onClick={() => setLooking(one)} />
          ))}
        </>
      ) : null}
      {data.analysed_games < data.games_needed ? <More report={data} /> : null}
    </>
  );
}

/** The counts alone. Twenty games are too few to call a difference a change, so it is not called one. */
function trendText(report: ProgressReport, top: ProgressMistake): string {
  const { trend } = report;
  if (trend?.pattern === top.pattern && trend.recent) {
    const { recent, previous } = trend;
    return `In ${recent.affected} of the last ${plural(recent.games, 'game')}.${previous ? ` ${previous.affected} in the ${previous.games} before.` : ''}`;
  }
  return `${plural(top.count, 'time')} in ${plural(top.games, 'game')}.`;
}

function Practise({ mistake, maker }: { readonly mistake: ProgressMistake; readonly maker: ReturnType<typeof useSetMaker> }) {
  return (
    <Btn look="primary" icon="puzzle" busy={maker.making === mistake.pattern} onClick={() => void maker.make(mistake.pattern, { count: 10, pattern: mistake.pattern, source: 'mix' })}>
      Practise
    </Btn>
  );
}

/** Opens a game at the first move that was this kind of mistake. */
function openExample(game: GameSummary, pattern: string) {
  api.game(game.id).then(
    (review) => openGame(game, review.moments.find((moment) => moment.pattern === pattern)?.ply),
    // The board says what went wrong with it.
    () => openGame(game),
  );
}

function Examples({ mistake, maker, onBack }: { readonly mistake: ProgressMistake; readonly maker: ReturnType<typeof useSetMaker>; readonly onBack: () => void }) {
  const { data, error } = useNewestGames();
  const games = data?.games.filter((game) => game.patterns.includes(mistake.pattern)) ?? [];
  return (
    <>
      <button type="button" className="return" onClick={onBack}>
        <Icon name="arrow-left" />
        Progress
      </button>
      <h1>{mistake.title}</h1>
      <p>{mistake.meaning}</p>
      <div className="actions">
        <Practise mistake={mistake} maker={maker} />
      </div>
      {maker.error ? <p className="bad">{maker.error}</p> : null}
      <h3 className="movesh">Games</h3>
      {data ? (
        games.length > 0 ? games.map((game) => <Row key={game.id} {...rowOf(game)} fen={game.board?.fen} flip={game.board?.orientation === 'black'} end={dayText(game.ended_at)} onClick={() => openExample(game, mistake.pattern)} />) : <p>None in your last {data.games.length}.</p>
      ) : error ? (
        <Failed onRetry={() => reload('games:newest')}>{error}</Failed>
      ) : (
        <Skeleton label="Loading the games" lines={3} />
      )}
    </>
  );
}

/** More games to count, where this copy can analyse them. */
function More({ report }: { readonly report: ProgressReport }) {
  const { hosted } = useSite();
  const { data } = useNewestGames();
  const [opened] = useState(Date.now);
  const refresh = useJobs().find((job) => job.kind === 'refresh');
  const going = refresh !== undefined && isGoing(refresh);
  const { analysed_games: analysed, games_needed: needed } = report;
  const more = data && moreToAnalyse(data.games, analysed, needed, opened);
  return (
    <div className="more">
      <p className="small">
        {analysed} of the {needed} games it takes to see a pattern.
      </p>
      {hosted || !more ? null : (
        <div className="actions">
          <Btn look="outline" busy={going} onClick={() => void refreshGames(more.days)}>
            {going ? (refresh.step ?? 'Analysing') : `Analyse ${more.games} more`}
          </Btn>
        </div>
      )}
    </div>
  );
}
