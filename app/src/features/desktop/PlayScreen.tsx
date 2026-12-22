import { Chess } from 'chess.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { Color, PracticeComparison, PracticeGame } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';
import { formatLine } from '@/features/puzzle/moveText';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { useAsk } from './ask';
import { DeskBoard } from './DeskBoard';
import { focusBoard } from './focus';
import { OUTCOME, plyName } from './format';
import { material } from './material';
import { MoveTable } from './MoveTable';
import { Player } from './Player';
import { useResource } from './resource';
import { START } from './reviewModel';
import { navigate, type Route } from './route';
import { Blank, Btn, Choice, DockHead, Foot, IconBtn, Meter, Skeleton, Workspace, useDesk } from './ui';

const STRENGTHS = [
  { value: 1, label: 'Beginner' },
  { value: 3, label: 'Gentle' },
  { value: 5, label: 'Balanced' },
  { value: 8, label: 'Full' },
] as const;
let lastLevel = 3;

/** Plays a position on against Stockfish: one from a reviewed game, or any the player had on the board. */
export function PlayScreen({ route }: { readonly route: Route }) {
  const { game, ply, fen } = route;
  const review = useResource(game ? `game:${game}` : null, () => api.game(game!));
  const source = review.data;
  const move = source && ply ? source.moves[ply - 1] : undefined;
  const start = game ? move?.fen_before : (fen ?? START);
  if (!start || !readable(start)) {
    return <Unready failed={game ? (review.error ?? (source ? 'That move is not in this game.' : null)) : 'That is not a position that can be played.'} />;
  }
  const side = start.split(' ')[1] === 'b' ? 'black' : 'white';
  const before = source && ply && ply > 1 ? source.moves[ply - 2] : undefined;
  return (
    <Play
      key={`${game ?? ''}:${ply ?? ''}:${start}`}
      start={start}
      color={source ? source.color : side}
      lastMove={before ? { from: before.uci.slice(0, 2), to: before.uci.slice(2, 4) } : null}
      game={game && ply ? { id: game, ply } : null}
      about={source && ply ? `${before ? `After ${plyName(ply - 1, before.san)}` : 'From the start'} against ${source.opponent}` : 'From your board'}
      inGame={source && ply && move ? { move: plyName(ply, move.san), opponent: source.opponent } : null}
      player={source?.player ?? null}
      route={route}
    />
  );
}

function readable(fen: string): boolean {
  try {
    return new Chess(fen).moves().length > 0;
  } catch {
    return false;
  }
}

function Unready({ failed }: { readonly failed: string | null }) {
  return (
    <Workspace
      dockLabel="Play from here"
      above={null}
      below={null}
    >
      <DockHead title="Play from here" />
      <div className="dock-body">
        {failed ? (
          <Blank alert title="This position can’t be played" detail={failed} action={<Btn look="primary" onClick={() => navigate({ view: 'games' })}>All games</Btn>} />
        ) : (
          <Skeleton lines={4} width="80%" />
        )}
      </div>
    </Workspace>
  );
}

interface PlayProps {
  readonly start: string;
  readonly color: Color;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  readonly game: { readonly id: string; readonly ply: number } | null;
  readonly about: string;
  readonly inGame: { readonly move: string; readonly opponent: string } | null;
  readonly player: string | null;
  readonly route: Route;
}

function Play(props: PlayProps) {
  const at = useDesk();
  const { profile } = useChat();
  const ask = useAsk();
  const [level, setLevelState] = useState(lastLevel);
  const [played, setPlayed] = useState<PracticeGame | null>(null);
  /** His move, shown at once while Stockfish thinks about it. */
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** The game in the address, being read again: null once it is here or known to be gone. */
  const [resuming, setResuming] = useState<'loading' | 'failed' | null>(props.route.sim ? 'loading' : null);
  /** Another tab played on, so the board has just changed by itself. */
  const [overtaken, setOvertaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [turned, setTurned] = useState(false);
  const [back, setBack] = useState(0);
  // Every request belongs to the line it was made from; an answer to a line since changed is dropped.
  const run = useRef(0);

  const moves = played?.moves ?? [];
  const line = pending ? [...moves, { uci: pending, san: '' }] : moves;
  const fens = [props.start];
  for (const move of line) fens.push(playUci(fens.at(-1)!, move.uci)?.fen ?? fens.at(-1)!);
  const shown = Math.max(0, line.length - back);
  const fen = fens[shown]!;
  const last = shown > 0 ? line[shown - 1]! : null;
  const result = played?.result ?? null;
  const over = result !== null;
  const finished = over || stopped;
  const mySide = props.color === 'white' ? 'White' : 'Black';
  const live = played !== null && !over && !stopped;
  const orientation = turned ? (props.color === 'white' ? 'black' : 'white') : props.color;
  const taken = material(fen, props.game ? undefined : props.start);

  const send = (request: () => Promise<PracticeGame>, onDone?: () => void) => {
    const mine = ++run.current;
    setBusy(true);
    setFailed(null);
    setOvertaken(false);
    request().then(
      (next) => {
        if (mine !== run.current) return;
        setPlayed(next);
        setPending(null);
        setBusy(false);
        setBack(0);
        onDone?.();
      },
      (error: unknown) => {
        if (mine !== run.current) return;
        // The game is not where this board thinks it is: show where it is, and say so.
        if (played && error instanceof ApiError && (error.code === 'moved_on' || error.code === 'conflict')) {
          send(() => api.practiceGame(played.id), () => setOvertaken(true));
          return;
        }
        setBusy(false);
        setFailed(error instanceof ApiError ? error.message : 'Stockfish didn’t reply.');
      },
    );
  };
  // The game's id is in the address, so a reload or Back returns to the game and not to its start.
  const { route } = props;
  const begin = () => {
    focusBoard();
    setStopped(false);
    setPlayed(null);
    setPending(null);
    const asked = window.location.href;
    send(() =>
      api
        .startPracticeGame(props.game ? { game_id: props.game.id, ply: props.game.ply, level } : { fen: props.start, color: props.color, level })
        .then((next) => {
          if (window.location.href === asked) navigate({ ...route, sim: next.id }, { replace: true });
          return next;
        }),
    );
  };
  const again = () => {
    run.current += 1;
    setStopped(false);
    setPlayed(null);
    setPending(null);
    setBack(0);
    navigate({ ...route, sim: undefined }, { replace: true });
  };
  const resume = (id: string) => {
    const mine = ++run.current;
    api.practiceGame(id).then(
      (found) => {
        if (mine !== run.current) return;
        setResuming(null);
        if (found.start_fen !== props.start) return;
        lastLevel = found.level;
        setLevelState(found.level);
        setPlayed(found);
      },
      (error: unknown) => {
        if (mine !== run.current) return;
        // Only a game that is gone makes room for a new one.
        setResuming(error instanceof ApiError && error.code === 'not_found' ? null : 'failed');
      },
    );
  };
  useEffect(() => {
    if (route.sim) resume(route.sim);
    // Once, for the address the screen opened with: a game started here is here already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const move = (uci: string) => {
    if (!played || busy) return;
    setPending(uci);
    send(() => api.practiceMove(played.id, uci, moves.length));
  };
  // An answer can be lost after the server has done its part, so the game is read again before anything is repeated.
  const settle = (then: (now: PracticeGame, changed: boolean) => PracticeGame | Promise<PracticeGame>) => {
    if (played) send(() => api.practiceGame(played.id).then((now) => then(now, now.moves.length !== played.moves.length)));
  };
  const retry = () => {
    if (!played) return begin();
    settle((now, changed) => {
      if (changed) return now;
      return pending ? api.practiceMove(now.id, pending, now.moves.length) : api.practiceTakeBack(now.id, now.moves.length);
    });
  };
  const takeBack = () => {
    if (!played) return;
    focusBoard();
    if (failed && !pending) return retry(); // the last take back may have gone through
    if (pending) {
      settle((now, changed) => (changed ? api.practiceTakeBack(now.id, now.moves.length) : now));
      return;
    }
    setStopped(false);
    send(() => api.practiceTakeBack(played.id, moves.length));
  };
  const mine = props.color === 'white' ? 0 : 1;
  const opening = props.start.split(' ')[1] === 'b' ? 1 : 0;
  const hasOwnMove = moves.some((_, index) => (index + opening) % 2 === mine);
  const strength = STRENGTHS.find((one) => one.value === (played?.level ?? level))?.label ?? '';
  const you = props.player ?? profile?.player.name ?? 'You';
  const side = (color: Color) =>
    color === props.color ? (
      <Player name={you} color={color} taken={taken[color]} />
    ) : (
      <Player name="Stockfish" rating={strength} color={color} taken={taken[color]} />
    );

  useBackKeys(shown > 0 ? () => setBack(back + 1) : null, back > 0 ? () => setBack(back - 1) : null);

  const askCoach = () =>
    ask(`I played this on against Stockfish: ${formatLine(props.start, moves)}. How did I do, and what should I have looked for?`, {
      fen,
      orientation: props.color,
    });
  const theirs = moves.at(-1);
  const answer = theirs && (moves.length - 1 + opening) % 2 !== mine ? theirs.san : null;

  return (
    <Workspace
      dockLabel="Play from here"
      above={side(orientation === 'white' ? 'black' : 'white')}
      board={
        <DeskBoard
          fen={fen}
          orientation={orientation}
          size={at.board}
          lastMove={last ? { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) } : props.lastMove}
          interactive={live && !busy && back === 0 && played.your_turn && !pending}
          onMove={move}
        />
      }
      below={
        <>
          {side(orientation)}
          <div className="controls">
            <IconBtn icon="back" label="Back one move" disabled={shown === 0} onClick={() => setBack(back + 1)} />
            <IconBtn icon="forward" label="Forward one move" disabled={back === 0} onClick={() => setBack(back - 1)} />
            <IconBtn icon="flip" label="Flip the board" onClick={() => setTurned(!turned)} />
          </div>
        </>
      }
    >
      <DockHead title="Play from here">
        <Btn look="link" onClick={() => navigate(props.game ? { view: 'review', game: props.game.id, ply: props.game.ply } : { view: 'coach' })}>
          {props.game ? 'Back to review' : 'Back to the coach'}
        </Btn>
      </DockHead>
      <div className="dock-body stack">
        <small>{props.about}</small>
        {resuming === 'loading' ? (
          <div role="status">
            <h2>Loading your game</h2>
            <Skeleton lines={3} width="80%" />
          </div>
        ) : resuming === 'failed' ? (
          <Blank
            alert
            title="Couldn’t load your game"
            detail="It is kept, so you can carry on where you were."
            action={
              <Btn
                look="primary"
                onClick={() => {
                  setResuming('loading');
                  resume(route.sim!);
                }}
              >
                Try again
              </Btn>
            }
          />
        ) : !played && !busy && !failed ? (
          <>
            <div>
              <h2>Play as {mySide}</h2>
              <p className="muted">
                {props.inGame ? `In the game you played ${props.inGame.move}. Try it again, or go another way.` : 'Stockfish plays the other side. There is no clock.'}
              </p>
            </div>
            <div className="field">
              <span className="field-label">Stockfish strength</span>
              <Choice
                label="Stockfish strength"
                value={level}
                options={STRENGTHS}
                onChange={(next) => {
                  lastLevel = next;
                  setLevelState(next);
                }}
              />
              <small>These are steps in strength, not ratings.</small>
            </div>
            <Btn look="primary" onClick={begin}>
              Start playing
            </Btn>
          </>
        ) : (
          <>
            <div role="status">
              {finished ? (
                <Ending result={result} color={props.color} fen={fens.at(-1)!} />
              ) : (
                <h2>{failed ? 'Stockfish didn’t reply' : busy ? 'Stockfish is thinking…' : back > 0 ? 'Looking back' : 'Your move'}</h2>
              )}
              {failed ? (
                <p className="bad">{failed}</p>
              ) : overtaken ? (
                <p>The game had moved on in another tab. This is where it is now.</p>
              ) : (
                <p className="muted">
                  {answer && !finished && !busy ? `Stockfish played ${answer}.` : `Stockfish plays ${mySide === 'White' ? 'Black' : 'White'}. You have ${mySide}.`}
                </p>
              )}
            </div>
            <div>
              <div className="between">
                <h3>Moves</h3>
                {props.inGame ? <small>{`In the game you played ${props.inGame.move}`}</small> : null}
              </div>
              {line.length > 0 ? (
                <MoveTable
                  start={props.start}
                  sans={line.map((one, index) => one.san || (playUci(fens[index]!, one.uci)?.san ?? one.uci))}
                  shown={shown}
                  onPick={(index) => setBack(line.length - index)}
                />
              ) : (
                <p className="muted">{live ? 'Make a move on the board.' : 'No moves yet.'}</p>
              )}
            </div>
            {finished && played && moves.length > 0 ? <Comparison id={`${played.id}:${moves.length}`} game={played.id} /> : null}
          </>
        )}
      </div>
      {played || failed ? (
        <Foot key={failed ? 'failed' : finished ? 'finished' : 'live'} className={`foot-spread${finished && !failed ? ' foot-row' : ''}`}>
          {failed ? (
            <>
              <Btn look="plain" disabled={busy || !(hasOwnMove || pending)} onClick={takeBack}>
                Take back
              </Btn>
              <Btn onClick={retry}>Try again</Btn>
            </>
          ) : finished ? (
            <>
              <Btn look="primary" onClick={askCoach}>
                Ask the coach
              </Btn>
              {over ? (
                <Btn look="plain" disabled={busy || !hasOwnMove} onClick={takeBack}>
                  Take back
                </Btn>
              ) : (
                <Btn look="plain" onClick={() => setStopped(false)}>
                  Keep playing
                </Btn>
              )}
              <Btn look="plain" onClick={again}>
                Play it again
              </Btn>
            </>
          ) : (
            <>
              <Btn look="plain" disabled={busy || !hasOwnMove} onClick={takeBack}>
                Take back
              </Btn>
              <Btn look="plain" disabled={busy || moves.length === 0} onClick={() => setStopped(true)}>
                Finish here
              </Btn>
            </>
          )}
        </Foot>
      ) : null}
    </Workspace>
  );
}

/** Left and right look back through the moves, wherever the focus is but on the board or in a field. */
function useBackKeys(onLeft: (() => void) | null, onRight: (() => void) | null) {
  const latest = useRef({ onLeft, onRight });
  useLayoutEffect(() => {
    latest.current = { onLeft, onRight };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select, [role=radiogroup]')) return;
      const go = event.key === 'ArrowLeft' ? latest.current.onLeft : event.key === 'ArrowRight' ? latest.current.onRight : null;
      if (!go) return;
      event.preventDefault();
      go();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

function Ending({ result, color, fen }: { readonly result: string | null; readonly color: Color; readonly fen: string }) {
  if (result === null) return <h2>Stopped here</h2>;
  const chess = new Chess(fen);
  const won = result === (color === 'white' ? '1-0' : '0-1');
  const text =
    result === '1/2-1/2'
      ? chess.isStalemate()
        ? 'Stalemate'
        : chess.isInsufficientMaterial()
          ? 'Draw, not enough to mate'
          : 'Draw'
      : `Checkmate, ${won ? 'you won' : 'Stockfish won'}`;
  return (
    <h2 className={result === '1/2-1/2' ? '' : won ? 'good' : 'bad'}>
      {text}
    </h2>
  );
}

/** His win chance where he started, where he stopped and, when there is one, in the real game by the same move. */
function Comparison({ id, game }: { readonly id: string; readonly game: string }) {
  const { data, error } = useResource<PracticeComparison>(`comparison:${id}`, () => api.practiceComparison(game));
  const row = (label: string, win: number | null) => (
    <div className="chance">
      <span>{label}</span>
      <b>{win === null ? 'Not known' : `${Math.round(win)}%`}</b>
      {win === null ? null : <Meter value={win} of={100} label={`${Math.round(win)}%`} />}
    </div>
  );
  return (
    <div className="field">
      <span className="field-label">Your win chance</span>
      {data ? (
        <>
          {row('Where you started', data.win_at_start)}
          {row('Where you finished', data.win_now)}
          {data.game ? row(`The real game by then (${OUTCOME[data.game.outcome].toLowerCase()})`, data.game.win_at_same_move) : null}
        </>
      ) : error ? (
        <p className="muted">No comparable evaluation.</p>
      ) : (
        <Skeleton lines={2} width="70%" />
      )}
      <small>One line against a set strength shows what was possible. It does not measure progress.</small>
    </div>
  );
}
