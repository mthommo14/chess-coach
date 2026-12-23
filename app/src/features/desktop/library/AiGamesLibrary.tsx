import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { AiGameRow, AiPlayers } from '@/api/types';

import { openAiGame } from '../drive/actions';
import { useAiGames, useAiPlayers } from '../drive/data';
import { plural } from '../format';
import { invalidate, reload } from '../resource';
import { aiTitle } from '../store/subjects';
import { Btn, Failed, Select, Skeleton } from '../ui';
import { Rows, Section } from './Page';

const STATUS = { playing: 'Live', your_move: 'Your move', paused: 'Paused', reviewing: 'Stockfish is looking at it' } as const;

function endOf({ status, plies }: AiGameRow): string {
  return status === 'done' ? plural(Math.ceil(plies / 2), 'move') : STATUS[status];
}

export function AiGamesLibrary() {
  const { data, error } = useAiGames();
  const { data: players } = useAiPlayers();
  return (
    <>
      <h1 className="lead">Watch two AIs play each other.</h1>
      {players ? <Start players={players} /> : null}
      <Section title="Games">
        {data ? (
          data.games.length > 0 ? (
            <Rows
              label="Games"
              rows={data.games.map((game) => ({
                id: game.id,
                fen: game.board?.fen,
                title: aiTitle(game),
                detail: [game.ended_by, game.turning_move ? `It turned on ${game.turning_move}.` : null].filter(Boolean).join(' '),
                end: endOf(game),
                onClick: () => openAiGame(game.id, aiTitle(game)),
              }))}
            />
          ) : (
            <p>None yet.</p>
          )
        ) : error ? (
          <Failed onRetry={() => reload('ai-games')}>{error}</Failed>
        ) : (
          <Skeleton label="Loading the games" lines={3} />
        )}
      </Section>
    </>
  );
}

function Start({ players: { can_start: may, why_not: why, players, defaults } }: { readonly players: AiPlayers }) {
  const [white, setWhite] = useState(defaults.white);
  const [black, setBlack] = useState(defaults.black);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!may) return <p className="about">{why}</p>;
  const start = async () => {
    setStarting(true);
    setProblem(null);
    try {
      const game = await api.startAiGame({ white, black });
      invalidate('ai-games');
      openAiGame(game.id, aiTitle(game));
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'The game could not be started.');
    } finally {
      setStarting(false);
    }
  };
  const side = (label: string, value: string, onChange: (id: string) => void) => (
    <label className="field">
      <span>{label}</span>
      <Select value={value} onChange={onChange}>
        {players.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name}
          </option>
        ))}
      </Select>
    </label>
  );
  return (
    <Section title="Start another" about="One game at a time. A game takes 10 to 60 minutes and uses your Claude plan.">
      {side('White', white, setWhite)}
      {side('Black', black, setBlack)}
      {problem ? <p role="alert">{problem}</p> : null}
      <div className="acts">
        <Btn look="ink" busy={starting} onClick={() => void start()}>
          Start
        </Btn>
      </div>
    </Section>
  );
}
