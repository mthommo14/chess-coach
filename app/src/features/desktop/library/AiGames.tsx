// The page of AI games: the one that is going on, a new one to start, and those that are over. The board beside it shows
// the game that goes on, or the one that is pointed at, at the move it turned on.
import '../styles/ai.css';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import type { AiGame, AiGameRow } from '@/api/types';

import { evaluationFor, useAppearance, wornColor } from '../appearance';
import { lookAt, openAiGame, tellAiGame } from '../drive/actions';
import { useAiGames, useAiPlayers, usePlayer } from '../drive/data';
import { analysisOf, useEngine } from '../engine/engine';
import { invalidate, peek, provide, reload, useResource } from '../resource';
import type { ThreadColor } from '../threads';
import type { Board, Workspace } from '../store/model';
import { aiBoard, aiLoaded, aiSide, aiTitle } from '../store/subjects';
import { findSubject } from '../store/threads';
import { newId, useWorkspace, workspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';
import { Start } from './ai/Start';
import { finishedRow, isOpen, lastWords, leadGame, leadOf, openRow } from './ai/words';
import { Page, Rows, Section } from './Page';

const keyOf = (id: string) => `ai-game:${id}`;

/** A game on a board of the page, with its moves when they are here already. */
function boardFor({ id, white, black }: Pick<AiGameRow, 'id' | 'white' | 'black'>): Board {
  const kept = workspace.get().look?.boards.find(({ subject }) => subject.kind === 'ai' && subject.id === id);
  if (kept) return kept;
  const board = aiBoard(newId(), { id, title: aiTitle({ white, black }) });
  const game = peek<AiGame>(keyOf(id));
  return game ? aiLoaded(board, game) : board;
}

/** The colour of the thread that has this game, for its row. */
function useColorOf(space: Workspace): (id: string) => ThreadColor | null {
  const look = useAppearance();
  return (id) => {
    const found = findSubject(space, { kind: 'ai', id, title: '', status: null, mine: null });
    return found && wornColor(look, found.thread.color);
  };
}

const AT_ONCE = 20;

export function AiGames() {
  const { data, error } = useAiGames();
  const players = useAiPlayers();
  const space = useWorkspace();
  const colorOf = useColorOf(space);
  const [most, setMost] = useState(AT_ONCE);
  const pointed = useRef<string | null>(null);
  // They can have gone on while nobody looked.
  useEffect(() => {
    if (peek('ai-games')) invalidate('ai-game');
  }, []);

  const games = data?.games ?? [];
  const lead = leadGame(games);
  const first = lead ?? games[0] ?? null;
  const empty = space.look === null;
  const firstId = first?.id ?? null;
  // Before anything is drawn, so that the board of the thread is not seen for a moment.
  useLayoutEffect(() => {
    if (first) lookAt([boardFor(first)]);
    // The game itself changes with every look at the list, and the board follows it by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId, empty]);

  if ((!data && !error) || (!players.data && !players.error)) return <Page lead="Games between AIs"><Skeleton label="Loading the games" rows={4} /></Page>;
  if (!data && !players.data) {
    const again = () => {
      reload('ai-games');
      reload('ai-players');
    };
    return <Page lead="Games between AIs"><Failed onRetry={again}>{error}</Failed></Page>;
  }

  /** Shows a game once it is here, so that the board is never empty in between. */
  const point = async (id: string) => {
    pointed.current = id;
    const row = games.find((game) => game.id === id);
    if (!row) return;
    if (isOpen(row) || !peek(keyOf(id))) {
      try {
        provide(keyOf(id), await api.aiGame(id));
      } catch {
        return;
      }
    }
    if (pointed.current !== id || workspace.get().library !== 'ai') return;
    const board = boardFor(row);
    lookAt(lead && lead.id !== id ? [boardFor(lead), board] : [board], board.id);
  };
  const shown = space.look?.boards.find((board) => board.id === space.look?.active)?.subject;
  const rowOf = (game: AiGameRow, words: { readonly title: string; readonly detail: string; readonly end: string }) => ({
    id: game.id,
    fen: game.board?.fen,
    flip: game.board?.orientation === 'black',
    color: colorOf(game.id),
    current: shown?.kind === 'ai' && shown.id === game.id,
    ...words,
    onClick: () => openAiGame(game.id, aiTitle(game)),
  });
  const others = games.filter((game) => game !== lead);
  const isOver = ({ status }: AiGameRow) => status === 'reviewing' || !isOpen({ status });
  const waiting = others.filter((game) => !isOver(game));
  const over = others.filter(isOver);

  const rest = (
    <>
      <Section title={lead ? 'Start another' : 'Start one'}>
        {players.data ? (
          <Start key={space.at} players={players.data} asked={space.at} running={lead?.status === 'playing'} main={!lead} />
        ) : (
          <Failed onRetry={() => reload('ai-players')}>{players.error}</Failed>
        )}
      </Section>
      {waiting.length > 0 ? (
        <Section title="Not finished">
          <Rows label="Not finished" rows={waiting.map((game) => rowOf(game, openRow(game)))} onPoint={(id) => void point(id)} />
        </Section>
      ) : null}
      {over.length > 0 ? (
        <Section title="Finished" about="A single game does not show which of two is stronger.">
          <Rows label="Finished" rows={over.slice(0, most).map((game) => rowOf(game, finishedRow(game)))} onPoint={(id) => void point(id)} />
          {over.length > most ? (
            <Btn look="quiet" className="more-games" onClick={() => setMost(most + 40)}>
              Show more
            </Btn>
          ) : null}
        </Section>
      ) : null}
      {error && !data ? <Failed onRetry={() => reload('ai-games')}>{error}</Failed> : null}
    </>
  );
  if (lead) return <Going key={lead.id} row={lead}>{rest}</Going>;
  return <Page lead="Watch two AIs play each other." about={lastWords(games[0])}>{rest}</Page>;
}

/** How many moves back Stockfish's opinion still counts, while it has not looked at the newest one. */
const RECENT = 4;
const DEEP_ENOUGH = 10;

/** What Stockfish in this browser thinks of the game now. Null when the player is not to know, or it has not looked. */
function useStanding(game: AiGameRow): number | null {
  const engine = useEngine();
  const look = useAppearance();
  const level = usePlayer().data?.level.name ?? null;
  const board = useWorkspace().look?.boards.find(({ subject }) => subject.kind === 'ai' && subject.id === game.id);
  if (!board || aiSide(game) || evaluationFor(look, level) === 'off') return null;
  for (const { fen } of board.line.moves.slice(-RECENT).reverse()) {
    const found = analysisOf(engine, fen, look.lines) ?? analysisOf(engine, fen);
    if (found && found.depth >= DEEP_ENOUGH && found.lines[0]) return found.lines[0].cp;
  }
  return null;
}

/** The page with a game that is not over at its top. */
function Going({ row, children }: { readonly row: AiGameRow; readonly children: ReactNode }) {
  const { data: fresh } = useResource<AiGame>(keyOf(row.id), () => api.aiGame(row.id));
  const game: AiGameRow = fresh ? { ...row, ...fresh, plies: fresh.moves.length } : row;
  const { lead, about } = leadOf(game, useStanding(game));
  const { id, status } = game;
  const open = () => openAiGame(id, aiTitle(game));
  const main = { playing: aiSide(game) ? 'Play on' : 'Watch', your_move: 'Play on', paused: 'Go on', reviewing: 'Look at it', done: 'Look at it' }[status];
  const goOn = async () => {
    if (status !== 'paused' || (await tellAiGame(id, 'resume'))) open();
  };
  return (
    <Page
      lead={lead}
      about={about}
      acts={
        <>
          <Btn look="ink" onClick={() => void goOn()}>
            {main}
          </Btn>
          {status === 'playing' ? (
            <Btn icon="pause" onClick={() => void tellAiGame(id, 'pause')}>
              Pause it
            </Btn>
          ) : status === 'paused' || status === 'your_move' ? (
            <Btn icon="flag" onClick={() => void tellAiGame(id, 'stop')}>
              End it
            </Btn>
          ) : null}
        </>
      }
    >
      {children}
    </Page>
  );
}
