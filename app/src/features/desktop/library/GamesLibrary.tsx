import { useState } from 'react';

import { useSite } from '@/api/site';
import type { GameSummary } from '@/api/types';
import { formatPerthTime } from '@/lib/time';

import { openGame } from '../drive/actions';
import { dayText, OUTCOME, timeText } from '../format';
import { pageKey, PAGE, refreshGames, RESULT, useGames, type Filter } from '../games';
import { isGoing, useJobs } from '../jobs';
import { reload } from '../resource';
import { colorName } from '../store/model';
import { Blank, Btn, Failed, IconBtn, Notice, Row, Seg, Skeleton } from '../ui';

const FILTERS: readonly { readonly value: Filter; readonly label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'won', label: 'Wins' },
  { value: 'lost', label: 'Losses' },
  { value: 'drew', label: 'Draws' },
];
/** Days of games a check looks back over. */
const CHECK_DAYS = 7;

/** What was picked is still picked when the list opens again. */
let kept: Filter = 'all';

export function GamesLibrary() {
  const [filter, setFilter] = useState(kept);
  const [pages, setPages] = useState(1);
  const { hosted } = useSite();
  const { data } = useGames(filter, 0);
  const refresh = useJobs().find((job) => job.kind === 'refresh');
  const going = refresh !== undefined && isGoing(refresh);
  const pick = (next: Filter) => {
    kept = next;
    setFilter(next);
    setPages(1);
  };
  const check = () => void refreshGames(CHECK_DAYS);
  return (
    <>
      <div className="filters">
        <Seg label="Result" value={filter} options={FILTERS} onChange={pick} />
        {hosted ? null : <IconBtn icon="refresh-cw" className={going ? 'turning' : ''} label={going ? 'Checking for new games' : 'Check for new games'} disabled={going} onClick={check} />}
      </div>
      {refresh?.status === 'failed' ? (
        <Failed onRetry={check}>{refresh.error ?? 'New games could not be fetched.'}</Failed>
      ) : going && refresh.step ? (
        <Notice>{refresh.step}</Notice>
      ) : null}
      {Array.from({ length: pages }, (_, page) => (
        <Page key={`${filter}:${page}`} filter={filter} page={page} />
      ))}
      {data && data.total > pages * PAGE ? (
        <div className="actions">
          <Btn onClick={() => setPages(pages + 1)}>Show more</Btn>
        </div>
      ) : null}
    </>
  );
}

function Page({ filter, page }: { readonly filter: Filter; readonly page: number }) {
  const { data, error } = useGames(filter, page);
  const before = useGames(filter, page === 0 ? null : page - 1).data?.games.at(-1);
  if (!data) return error ? <Failed onRetry={() => reload(pageKey(filter, page))}>{error}</Failed> : <Skeleton label="Loading your games" lines={8} />;
  if (data.games.length === 0) return page === 0 ? <Blank title={filter === 'all' ? 'No games yet' : 'None yet'} /> : null;
  const now = new Date();
  return data.games.map((game, index) => {
    const day = dayText(game.ended_at, now);
    const last = data.games[index - 1] ?? before;
    return (
      <div key={game.id}>
        {last && dayText(last.ended_at, now) === day ? null : <h3 className="movesh">{day}</h3>}
        <GameRow game={game} />
      </div>
    );
  });
}

export function GameRow({ game, onClick }: { readonly game: GameSummary; readonly onClick?: () => void }) {
  const { icon, tone } = RESULT[game.outcome];
  const about = [`${OUTCOME[game.outcome]} as ${colorName(game.color)}`, `against ${game.opponent}`, game.opening, game.analysed ? null : 'not analysed yet'].filter(Boolean).join(', ');
  return (
    <Row
      icon={icon}
      tone={tone}
      title={colorName(game.color)}
      label={about}
      extra={`${timeText(game.time_control)} · ${game.analysed ? formatPerthTime(game.ended_at) : 'not analysed'}`}
      onClick={onClick ?? (() => openGame(game))}
    />
  );
}
