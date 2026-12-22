// A replay of a game two models played: what each said about its move, and beside it what Stockfish says.
import { useEffect, useState } from 'react';

import { api } from '@/api/client';
import type { AiGame, AiGameSummary, AiPlayer, Color } from '@/api/types';
import { formatPerthDate } from '@/lib/time';

import { aiCostly, aiPositions, endText, moveGrade, winnerName } from './aiGame';
import { useCommands } from './commands';
import { DeskBoard } from './DeskBoard';
import { EvalBar, EvalGraph } from './EvalGraph';
import { focusBoard } from './focus';
import { plural, plyName, scoreText, secondsText } from './format';
import { GradeMark } from './GradeMark';
import { GameMoves } from './MoveTable';
import { reload, useResource } from './resource';
import { gradeName, worthMarking } from './reviewModel';
import { navigate } from './route';
import { Bits, Blank, Btn, DockHead, Foot, IconBtn, MenuBtn, Skeleton, Stone, useDesk, Workspace } from './ui';

export function AiGamesScreen({ id, ply }: { readonly id: string | null; readonly ply: number | undefined }) {
  const list = useResource('ai-games', () => api.aiGames());
  const wanted = id ?? list.data?.[0]?.id ?? null;
  const game = useResource(wanted === null ? null : `ai-game:${wanted}`, () => api.aiGame(wanted!));
  const stored = <StoredGames games={list.data ?? []} on={wanted} />;
  if (game.data) return <Replay key={game.data.id} game={game.data} asked={ply} stored={stored} />;
  const error = game.error ?? (wanted === null ? list.error : null);
  const none = list.data?.length === 0 && id === null;
  return (
    <Workspace dockLabel="AI games" above={error || none ? null : <Skeleton lines={1} width="180px" />} below={null}>
      <DockHead title="AI games">{stored}</DockHead>
      <div className="panel">
        {none ? (
          <Blank title="No AI games yet" detail="When two models have played each other, their game shows here with what each said about its moves." />
        ) : error ? (
          <Blank
            alert
            title={game.missing ? 'This game is not stored here' : 'Couldn’t load the AI games'}
            detail={game.missing ? 'It may have been removed.' : error}
            action={
              game.missing ? (
                <Btn look="primary" icon="monitor" onClick={() => navigate({ view: 'ai-games' }, { replace: true })}>Newest game</Btn>
              ) : (
                <Btn look="primary" icon="rotate-ccw" onClick={() => reload(wanted === null ? 'ai-games' : `ai-game:${wanted}`)}>Try again</Btn>
              )
            }
          />
        ) : (
          <div role="status" aria-label="Loading the game">
            <Skeleton lines={4} width="90%" />
          </div>
        )}
      </div>
    </Workspace>
  );
}

/** The other games to choose from. One game needs no list. */
function StoredGames({ games, on }: { readonly games: readonly AiGameSummary[]; readonly on: string | null }) {
  if (games.length < 2) return null;
  return (
    <MenuBtn
      title="Stored games"
      icon="list"
      items={games.map((game) => ({
        id: game.id,
        on: game.id === on,
        run: () => navigate({ view: 'ai-games', ai: game.id }),
        label: (
          <>
            {game.white.name} vs {game.black.name}
            <small className="bits">
              <span>{formatPerthDate(game.started_at)}</span>
              <span>{game.result}</span>
              {game.plies ? <span>{plural(Math.ceil(game.plies / 2), 'move')}</span> : null}
            </small>
          </>
        ),
      }))}
    >
      Stored games
    </MenuBtn>
  );
}

const SPEEDS = [0.5, 1, 1.5, 2] as const;
const MOVE_MS = 1800;
let lastSpeed: (typeof SPEEDS)[number] = 1;

function Replay({ game, asked, stored }: { readonly game: AiGame; readonly asked: number | undefined; readonly stored: React.ReactNode }) {
  const at = useDesk();
  const { moves } = game;
  const total = moves.length;
  const turning = game.turning_ply;
  // A game opens on the move that decided it.
  const ply = Math.min(total, asked ?? turning ?? 0);
  const [turned, setTurned] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(lastSpeed);
  const all = aiPositions(moves);
  const here = all[ply]!;
  const move = ply > 0 ? moves[ply - 1]! : null;
  const grade = move ? moveGrade(move) : null;
  const orientation: Color = turned ? 'black' : 'white';

  const show = (to: number) => navigate({ view: 'ai-games', ai: game.id, ply: Math.max(0, Math.min(total, to)) }, { replace: true });
  const seek = (to: number) => {
    setPlaying(false);
    show(to);
  };
  // It stops by itself on the last move.
  const running = playing && ply < total;
  const pace = MOVE_MS / speed;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(() => navigate({ view: 'ai-games', ai: game.id, ply: ply + 1 }, { replace: true }), pace);
    return () => clearTimeout(timer);
  }, [running, ply, pace, game.id]);
  const toggle = () => {
    if (!running && ply === total) show(0);
    setPlaying(!running);
  };
  const flip = () => setTurned(!turned);
  const toTurning = () => {
    focusBoard();
    if (turning !== null) seek(turning);
  };
  useCommands([
    { name: running ? 'Pause' : 'Play the game', icon: running ? 'pause' : 'play', key: 'Space', run: toggle },
    { name: 'Go to the turning point', icon: 'crosshair', key: 'N', run: toTurning, off: turning === null || turning === ply },
    { name: 'Back one move', icon: 'chevron-left', key: '←', run: () => seek(ply - 1) },
    { name: 'Forward one move', icon: 'chevron-right', key: '→', run: () => seek(ply + 1) },
    { name: 'Start of the game', icon: 'skip-back', key: 'Home', run: () => seek(0) },
    { name: 'End of the game', icon: 'skip-forward', key: 'End', run: () => seek(total) },
    { name: 'Flip the board', icon: 'arrow-down-up', key: 'F', run: flip },
  ]);

  const analysed = moves.some((one) => one.eval_cp != null);
  const top = orientation === 'white' ? 'black' : 'white';
  const accuracy = ({ accuracy: value }: AiPlayer) => (
    <span className="row push nowrap">
      <small>Accuracy</small>
      {value === null ? <span className="muted">Pending</span> : value.toFixed(1)}
    </span>
  );
  const winner = winnerName(game);

  return (
    <Workspace
      dockLabel="AI games"
      above={
        <>
          <Name color={top} player={game[top]} />
          {accuracy(game[top])}
        </>
      }
      bar={analysed ? <EvalBar cp={move ? (move.eval_cp ?? null) : null} flipped={turned} /> : undefined}
      board={<DeskBoard fen={here.fen} orientation={orientation} size={at.board} lastMove={here.lastMove} interactive={false} grade={grade} />}
      below={
        <div className="strip strip-three grow">
          <Name color={orientation} player={game[orientation]} />
          <div className="tools">
            <IconBtn icon="skip-back" label="Start of the game" hotkey="Home" disabled={ply === 0} onClick={() => seek(0)} />
            <IconBtn icon="chevron-left" label="Back one move" hotkey="←" disabled={ply === 0} onClick={() => seek(ply - 1)} />
            <IconBtn icon={running ? 'pause' : 'play'} label={running ? 'Pause' : 'Play'} hotkey="Space" look="primary" onClick={toggle} />
            <IconBtn icon="chevron-right" label="Forward one move" hotkey="→" disabled={ply === total} onClick={() => seek(ply + 1)} />
            <MenuBtn
              title="Playback speed"
              label={`Playback speed, ${speed}×`}
              className="speed"
              items={SPEEDS.map((one) => ({
                id: String(one),
                label: `${one}×`,
                on: one === speed,
                run: () => {
                  lastSpeed = one;
                  setSpeed(one);
                },
              }))}
            >
              {speed}×
            </MenuBtn>
            <IconBtn icon="arrow-down-up" label="Flip the board" hotkey="F" onClick={flip} />
          </div>
          {accuracy(game[orientation])}
        </div>
      }
    >
      <DockHead title="AI games">{stored}</DockHead>
      {/* The model's own words, in quotation marks and in its own box, so nobody takes them for the engine's. */}
      <div className="quote">
        {move ? (
          <>
            <div className="row">
              <Name color={ply % 2 === 1 ? 'white' : 'black'} player={ply % 2 === 1 ? game.white : game.black} />
              <small className="nowrap">on {plyName(ply, move.san)}</small>
              <small className="push">{secondsText(move.seconds)}</small>
            </div>
            <p>{move.said ? `“${move.said}”` : 'It said nothing about this move.'}</p>
            {move.refused.length > 0 ? <small>{`Tried ${move.refused.join(', ')} first, which ${move.refused.length === 1 ? 'is not a legal move' : 'are not legal moves'}.`}</small> : null}
          </>
        ) : (
          <>
            <h2>
              {game.white.name} against {game.black.name}
            </h2>
            <p>Each move comes with what the model said about it at the time. Stockfish’s verdict is under it.</p>
          </>
        )}
      </div>
      <div className="engine">
        {move && grade ? (
          <>
            <div className={`row ${grade}`}>
              <b>Stockfish</b>
              <GradeMark grade={grade} />
              <span className="grade-name">{gradeName(grade)}</span>
              <span className="push">{move.eval_cp == null ? null : scoreText(move.eval_cp)}</span>
            </div>
            <p>
              {move.comment} {move.best && move.best !== move.san ? <strong className="nowrap">Best {move.best}</strong> : null}
            </p>
          </>
        ) : (
          <>
            <b>Stockfish</b>
            <p>{analysed ? 'The game has not started.' : 'It has not looked at this game yet.'}</p>
          </>
        )}
      </div>
      {analysed ? (
        <EvalGraph
          moves={moves.map((one) => ({ ply: one.ply, san: one.san, eval_cp: one.eval_cp ?? null }))}
          ply={ply}
          grade={grade}
          spent={move?.seconds ?? null}
          costly={aiCostly(moves)}
          onSeek={seek}
        />
      ) : null}
      <GameMoves
        moves={moves.map((one) => {
          const its = moveGrade(one);
          return { ply: one.ply, san: one.san, grade: its, marked: its !== null && worthMarking(its), spent: secondsText(one.seconds) };
        })}
        ply={ply}
        onSeek={seek}
      >
        {turning === null ? null : (
          <Btn className="small" icon="crosshair" hotkey="N" tip={`Go to ${plyName(turning, moves[turning - 1]!.san)}, the move that decided it`} disabled={turning === ply} onClick={toTurning}>
            Turning point
          </Btn>
        )}
      </GameMoves>
      <Foot>
        <div className="grow">
          <div className="between">
            <b>{winner === null ? 'Drawn' : `${winner} won`}</b>
            <Bits>
              <span>{endText(game)}</span>
              <span>{plural(Math.ceil(total / 2), 'move')}</span>
            </Bits>
          </div>
          <small>One game does not show which model is stronger.</small>
        </div>
      </Foot>
    </Workspace>
  );
}

function Name({ color, player }: { readonly color: Color; readonly player: AiPlayer }) {
  return (
    <span className="player">
      <Stone color={color} />
      <b className="clip" title={player.name}>
        {player.name}
      </b>
    </span>
  );
}
