// The page of AI games: the one that is going on, a new one to start, who leads, and those that are over. The board beside
// it shows the game that goes on, or the one that is pointed at, at the move it turned on.
import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import type { AiGame, AiGameRow } from '@/api/types';

import { useAppearance } from '../appearance';
import { lookAt, lookAway, openAiGame, tellAiGame } from '../drive/actions';
import { useAiGames, useAiPlayers } from '../drive/data';
import { scoresOf } from '../drive/evaluation';
import { useEngine } from '../engine/engine';
import { invalidate, peek, provide, reload, useResource } from '../resource';
import type { Board } from '../store/model';
import { aiBoard, aiLoaded, aiSide, aiTitle } from '../store/subjects';
import { newId, useWorkspace, workspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';
import { Live, type Judged } from './ai/Live';
import { Standings } from './ai/Standings';
import { Start } from './ai/Start';
import { useArrival } from './arrive';
import { finishedRow, isOpen, lastWords, leadGame, leadOf, openRow, overWords, standingsOf, standingWords } from './ai/words';
import { Went } from './games/Went';
import { dayWord } from './games/words';
import { Opened, Page, Rows, Section, UnderBoard } from './Page';

const keyOf = (id: string) => `ai-game:${id}`;

/** A game on a board of the page, with its moves when they are here already. */
function boardFor({ id, white, black }: Pick<AiGameRow, 'id' | 'white' | 'black'>): Board {
  const kept = workspace.get().look?.boards.find(({ subject }) => subject.kind === 'ai' && subject.id === id);
  if (kept) return kept;
  const board = aiBoard(newId(), { id, title: aiTitle({ white, black }) });
  const game = peek<AiGame>(keyOf(id));
  return game ? aiLoaded(board, game) : board;
}

const AT_ONCE = 20;
const MORE = 40;

/** Nobody moves any more, though Stockfish may still be looking at it. */
const isOver = ({ status }: AiGameRow) => status === 'reviewing' || !isOpen({ status });

export function AiGames() {
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(null, place);
  return (
    <div ref={place} {...arrival}>
      <All />
    </div>
  );
}

function All() {
  const { data, error } = useAiGames();
  const players = useAiPlayers();
  const space = useWorkspace();
  const [most, setMost] = useState(AT_ONCE);
  const [now] = useState(() => new Date());
  const pointed = useRef<string | null>(null);
  // They can have gone on while nobody looked.
  useEffect(() => {
    if (peek('ai-games')) invalidate('ai-game');
  }, []);

  const games = data?.games ?? [];
  const lead = leadGame(games);
  const first = lead ?? games[0] ?? null;
  const [known, empty] = [data !== null, space.look === null];
  const firstId = first?.id ?? null;
  const opened = use(Opened);
  useLayoutEffect(() => {
    if (!opened) return;
    pointed.current = firstId;
    if (first) lookAt([boardFor(first)]);
    else if (known) lookAway();
    // The game itself changes with every look at the list, and the board follows it by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId, empty, known, opened]);

  if ((!data && !error) || (!players.data && !players.error)) return <Page name="AI games"><Skeleton label="Loading the games" rows={4} /></Page>;
  if (!data && !players.data) {
    const again = () => {
      reload('ai-games');
      reload('ai-players');
    };
    return <Page name="AI games"><Failed onRetry={again}>{error}</Failed></Page>;
  }

  /** Shows a game once it is here, so that the board is never empty in between. */
  const point = async (id: string) => {
    if (pointed.current === id) return;
    pointed.current = id;
    const row = games.find((game) => game.id === id);
    if (!row) return;
    if (isOpen(row) || !peek(keyOf(id))) {
      try {
        provide(keyOf(id), await api.aiGame(id));
      } catch {
        // Whoever points at it again asks again.
        if (pointed.current === id) pointed.current = null;
        return;
      }
    }
    if (pointed.current !== id || workspace.get().library !== 'ai') return;
    const board = boardFor(row);
    lookAt(lead && lead.id !== id ? [boardFor(lead), board] : [board], board.id);
  };
  const subject = space.look?.boards.find((board) => board.id === space.look?.active)?.subject;
  const shown = games.find(({ id }) => subject?.kind === 'ai' && subject.id === id) ?? first;
  const rowOf = (game: AiGameRow) => ({
    id: game.id,
    fen: game.board?.fen,
    flip: game.board?.orientation === 'black',
    current: shown?.id === game.id,
    onClick: () => openAiGame(game.id, aiTitle(game)),
  });
  const others = games.filter((game) => game !== lead);
  const waiting = others.filter((game) => !isOver(game)).map((game) => ({ ...rowOf(game), ...openRow(game) }));
  const over = others.filter(isOver);
  const standings = standingsOf(over);

  const rest = (
    <>
      <Section title={lead ? 'Start another' : 'Start one'}>
        {players.data ? (
          <Start key={space.at} players={players.data} games={games} asked={space.at} running={lead?.status === 'playing'} main={!lead} />
        ) : (
          <Failed onRetry={() => reload('ai-players')}>{players.error}</Failed>
        )}
      </Section>
      {waiting.length > 0 ? (
        <Section title="Not finished">
          <Rows label="Not finished" rows={waiting} onPoint={(id) => void point(id)} />
        </Section>
      ) : null}
      {standings.length > 0 ? (
        <Section title="Who leads" about={standingWords(standings)}>
          <Standings standings={standings} />
        </Section>
      ) : null}
      {over.length > 0 ? (
        <Section title="Finished">
          <Rows
            label="Finished"
            rows={over.slice(0, most).map((game) => ({
              ...rowOf(game),
              ...finishedRow(game),
              end: (
                <span className="how-it-went">
                  {game.graph ? <Went graph={game.graph} side="white" /> : null}
                  <span>{dayWord(game.started_at, now)}</span>
                </span>
              ),
            }))}
            onPoint={(id) => void point(id)}
          />
          {over.length > most ? (
            <Btn look="quiet" className="more-games" onClick={() => setMost(most + MORE)}>
              Show more
            </Btn>
          ) : null}
        </Section>
      ) : null}
      {error && !data ? <Failed onRetry={() => reload('ai-games')}>{error}</Failed> : null}
    </>
  );
  const under = shown ? <Under row={shown} /> : null;
  return lead ? (
    <Going key={lead.id} row={lead} current={shown?.id === lead.id} onPoint={() => void point(lead.id)}>
      {under}
      {rest}
    </Going>
  ) : (
    <Page name="AI games" lead="Watch two AIs play each other." about={lastWords(games[0])}>
      {under}
      {rest}
    </Page>
  );
}

/** A game that is not over, as it stands now: the list of them does not hear of every move. */
function useNow(row: AiGameRow): { readonly game: AiGameRow; readonly fresh: AiGame | null } {
  const { data } = useResource<AiGame>(isOpen(row) ? keyOf(row.id) : null, () => api.aiGame(row.id));
  return { game: data ? { ...row, ...data, plies: data.moves.length } : row, fresh: data };
}

/** What the game on the board is, and what can be done with it. */
function Under({ row }: { readonly row: AiGameRow }) {
  const { game } = useNow(row);
  return (
    <UnderBoard title={isOver(game) ? finishedRow(game).title : aiTitle(game)} acts={<Acts game={game} />}>
      {isOver(game) ? overWords(game) : openRow(game).detail}
    </UnderBoard>
  );
}

/** Watch it, go on with it, end it, go through it. */
function Acts({ game }: { readonly game: AiGameRow }) {
  const { id, status } = game;
  const first = useRef<HTMLButtonElement>(null);
  const main = { playing: aiSide(game) ? 'Play on' : 'Watch', your_move: 'Play on', paused: 'Go on', reviewing: 'Look at it', done: 'Go through it' }[status];
  const goOn = async () => {
    if (status !== 'paused' || (await tellAiGame(id, 'resume'))) openAiGame(id, aiTitle(game));
  };
  // "End it" takes the place of "Pause it", and a game that was ended does not come back. So a second press is not meant for
  // it, and whoever paused with a key is at the button that goes on.
  const pause = () => {
    first.current?.focus();
    void tellAiGame(id, 'pause');
  };
  return (
    <>
      <Btn ref={first} look="ink" onClick={() => void goOn()}>
        {main}
      </Btn>
      {status === 'playing' ? (
        <Btn key="pause" icon="pause" onClick={pause}>
          Pause it
        </Btn>
      ) : status === 'paused' || status === 'your_move' ? (
        <Btn key="end" icon="flag" onClick={({ detail }) => void (detail < 2 && tellAiGame(id, 'stop'))}>
          End it
        </Btn>
      ) : null}
    </>
  );
}

/** So many moves back a sentence about the game is still true, while Stockfish looks at the newest one. */
const RECENT = 4;

/** What Stockfish in this browser thinks of the game: White's score now, and the last one there was. Null while it is off. */
function useJudged(game: AiGameRow): { readonly now: Judged; readonly lately: number | null } | null {
  const state = useEngine();
  const { engine, lines } = useAppearance();
  const board = useWorkspace().look?.boards.find(({ subject }) => subject.kind === 'ai' && subject.id === game.id);
  if (!engine) return null;
  // A game begins level.
  const scores = board ? [0, ...scoresOf(board, state, lines)].slice(-RECENT) : [];
  return { now: { cp: scores.at(-1) ?? null }, lately: scores.filter((cp) => cp !== null).at(-1) ?? null };
}

/** The page with a game that is not over at its top. */
function Going({ row, current, onPoint, children }: { readonly row: AiGameRow; readonly current: boolean; readonly onPoint: () => void; readonly children: ReactNode }) {
  const { game, fresh } = useNow(row);
  const judged = useJudged(game);
  const { lead, about } = leadOf(game, judged?.lately ?? null);
  return (
    <Page name="AI games" lead={lead} about={about} begin={<Acts game={game} />}>
      {fresh ? <Live game={fresh} judged={judged?.now ?? null} current={current} onOpen={() => openAiGame(row.id, aiTitle(row))} onPoint={onPoint} /> : <Skeleton label="Loading the game" rows={2} />}
      {children}
    </Page>
  );
}
