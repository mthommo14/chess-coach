// How it is known: what the mistake is, how it is counted, and the games it happened in.
import type { GameReview, GameSummary, PlayerSite, ProgressMistake, ProgressReport } from '@/api/types';

import { visit } from '../../drive/actions';
import { useNewestGames } from '../../games';
import { peek, reload } from '../../resource';
import { speedName } from '../../shell/first/link';
import { useBoard, useWorkspace } from '../../store/workspace';
import { Btn, Failed, Notice, Skeleton } from '../../ui';
import { Back } from '../Back';
import { sectionsOf, rowOf } from '../games/words';
import { Page, Rows, Section, UnderBoard } from '../Page';
import { useSight } from '../sight';
import { gameSight, newestSight, openThere, turnOf } from './sights';
import type { Practice } from './usePractice';
import { ACCURACY, COUNTED, factsOf, oftenWords } from './words';

export function OneMistake({ mistake, report, site, practice }: { readonly mistake: ProgressMistake; readonly report: ProgressReport; readonly site: PlayerSite | null; readonly practice: Practice }) {
  const { analysed_games: seen, time_class: kind, mistakes } = report;
  const { data, error } = useNewestGames();
  const { shown, point } = useSight('progress', newestSight(mistake));
  const games = data?.games.filter(({ patterns }) => patterns.includes(mistake.pattern)) ?? [];
  const others = mistakes.filter((one) => one !== mistake);
  const { look } = useWorkspace();
  const { caption } = useBoard();
  const asked = look ? caption : undefined;
  const pointed = games.find(({ id }) => id === shown);
  // A row that was pointed at has its game here. Only where a move turned it does the board stand at such a move.
  const there = pointed && peek<GameReview>(`game:${pointed.id}`);
  const saysThere = there && turnOf(there) === null ? 'No one move turned this game. Here is where it ended.' : 'This is where the game turned.';
  const work = <Btn look="ink" busy={practice.making === mistake.pattern} onClick={() => practice.onMistake(mistake)}>Work on it</Btn>;
  return (
    <>
      <Back view="progress">Progress</Back>
      <Page lead={mistake.title} about={mistake.meaning} begin={work}>
        <UnderBoard title={asked?.left ?? (pointed ? rowOf(pointed).title : mistake.title)} acts={<>{work}{pointed ? <Btn onClick={() => openThere(pointed, mistake)}>Go through it</Btn> : null}</>}>
          {asked ? `${asked.right}. ${asked.under}` : pointed ? saysThere : mistake.meaning}
        </UnderBoard>
        {practice.error ? <Notice tone="error">{practice.error}</Notice> : null}
        <Section title="How often">
          {factsOf(mistake, seen, speedName(kind, site)).map((fact) => <p key={fact}>{fact}</p>)}
        </Section>
        <Section title="How it is counted">
          <p>{COUNTED}</p>
          {report.over_time.blocks.length > 0 ? <p>{ACCURACY}</p> : null}
        </Section>
        <Section title="Where it happened" about={data && games.length === 0 ? `In none of your newest ${data.games.length} games.` : null}>
          {data ? <Games games={games} shown={shown ?? null} onPoint={(game) => void point(gameSight(game, mistake))} onOpen={(game) => openThere(game, mistake)} /> : error ? <Failed onRetry={() => reload('games:newest')}>{error}</Failed> : <Skeleton label="Loading the games" rows={3} />}
        </Section>
        {others.length > 0 ? (
          <Section title="The other mistakes">
            <Rows label="The other mistakes" rows={others.map((one) => ({ id: one.pattern, title: one.title, detail: one.meaning, end: oftenWords(one, seen).replace('In ', ''), onClick: () => visit('progress', one.pattern) }))} />
          </Section>
        ) : null}
      </Page>
    </>
  );
}

function Games({ games, shown, onPoint, onOpen }: {
  readonly games: readonly GameSummary[];
  readonly shown: string | null;
  readonly onPoint: (game: GameSummary) => void;
  readonly onOpen: (game: GameSummary) => void;
}) {
  const dated = sectionsOf(games, new Date()).flatMap((part) => part.games);
  if (dated.length === 0) return null;
  return (
    <Rows
      label="Where it happened"
      rows={dated.map(({ game, end }) => ({ id: game.id, fen: game.board?.fen, flip: game.board?.orientation === 'black', ...rowOf(game), end, current: shown === game.id, onClick: () => onOpen(game) }))}
      onPoint={(id) => {
        const game = games.find((one) => one.id === id);
        if (game) onPoint(game);
      }}
    />
  );
}
