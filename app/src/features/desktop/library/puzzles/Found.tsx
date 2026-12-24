// The brilliant moves the player has played, each in its game.
import { openGame } from '../../drive/actions';
import { useBrilliant } from '../../drive/data';
import { dayText } from '../../format';
import { reload } from '../../resource';
import { moveName } from '../../store/line';
import { Failed, Notation, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Page, Rows } from '../Page';
import { useSight } from '../sight';
import { foundSight } from './sights';

export function Found() {
  const { data, error } = useBrilliant();
  const found = data?.mine.found;
  const first = found?.moves[0];
  const { shown, point } = useSight('puzzles', first ? foundSight(first) : data ? null : undefined);
  const moves = (found?.moves ?? []).map((move) => ({ move, sight: foundSight(move) }));
  return (
    <>
      <Back view="puzzles">Puzzles</Back>
      {found?.count === 0 ? (
        <Page lead="No brilliant move of yours yet." about="A move is brilliant here when it gives something up on purpose and is the best one. I look for them in every game of yours that I go through." />
      ) : found ? (
        <Page lead={found.count === 1 ? 'You have played one brilliant move.' : `You have played ${found.count.toLocaleString('en')} brilliant moves.`} about={found.count > moves.length ? `The newest ${moves.length} are here.` : 'By the rule of this app: something was given up on purpose, and it was the best move.'}>
          <div className="found-moves">
            <Rows
              label="The brilliant moves you played"
              rows={moves.map(({ move, sight }) => ({
                id: sight.id,
                fen: move.fen,
                flip: move.game.my_color === 'black',
                title: <Notation san={moveName(move.fen, move.san)} />,
                detail: `${move.brilliant.title}, against ${move.game.opponent}`,
                end: move.game.ended_at ? dayText(move.game.ended_at) : null,
                current: shown === sight.id,
                onClick: () => openGame({ id: move.game.id, outcome: 'drew', color: move.game.my_color }, move.ply),
              }))}
              onPoint={(id) => {
                const at = moves.find(({ sight }) => sight.id === id);
                if (at) void point(at.sight);
              }}
            />
          </div>
        </Page>
      ) : (
        <Page lead="Brilliant moves you played">{error ? <Failed onRetry={() => reload('brilliant')}>{error}</Failed> : <Skeleton label="Loading your brilliant moves" rows={3} />}</Page>
      )}
    </>
  );
}
