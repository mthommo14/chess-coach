import { useEffect, useState } from 'react';

import { api, ApiError } from '@/api/client';
import { useSite } from '@/api/site';
import type { GameReview, ReviewMove } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';

import { useAsk } from './ask';
import { useCommands } from './commands';
import { DeskBoard } from './DeskBoard';
import { EvalBar, EvalGraph } from './EvalGraph';
import { focusBoard } from './focus';
import { baseSeconds, clocksAt, howText, OUTCOME, plyName, resultText, scoreText, secondsText, timeControlText } from './format';
import { GradeMark } from './GradeMark';
import { startJob, useJobs, isGoing } from './jobs';
import { Icon } from './Icon';
import { material } from './material';
import { GameMoves } from './MoveTable';
import { Clock, Player } from './Player';
import { reload, useResource } from './resource';
import { besideBest, canRetry, costlyMoves, gradeCounts, gradeOf, isMarked, lineSteps, nextStop, playPly, positionName, positions, START, whatItCost, type Grade, type Tried } from './reviewModel';
import { navigate } from './route';
import { showToast } from './toast';
import { trainOn } from './training';
import { Bits, Blank, Btn, Busy, DockHead, Foot, IconBtn, Meter, Moves, Say, Skeleton, Stone, Turn, useDesk, Workspace } from './ui';

export function ReviewScreen({ game, ply }: { readonly game: string; readonly ply: number | undefined }) {
  const key = `game:${game}`;
  const { data, error, missing } = useResource(key, () => api.game(game));
  if (data) return data.moves.length > 0 ? <Review key={game} review={data} asked={ply} /> : <NotAnalysed review={data} />;
  return (
    <Workspace dockLabel="Game review" above={error ? null : <Skeleton lines={1} width="180px" />} below={null}>
      <DockHead title="Game review">
        <AllGames />
      </DockHead>
      {error ? (
        <div className="panel">
          <Blank
            alert
            title="Review unavailable"
            detail={missing ? 'This game is not among your downloaded games. If you have just played it, check for new games first.' : error}
            action={
              missing ? (
                <Btn look="primary" icon="arrow-left" onClick={() => navigate({ view: 'games' })}>All games</Btn>
              ) : (
                <Btn look="primary" icon="rotate-ccw" onClick={() => reload(key)}>Try again</Btn>
              )
            }
          />
        </div>
      ) : (
        <>
          {/* The same boxes the review fills, so nothing moves when it arrives. */}
          <div className="note" role="status" aria-label="Loading the game">
            <Skeleton lines={3} width="80%" />
          </div>
          <div className="chart">
            <Skeleton lines={1} width="40%" />
            <div className="plot" />
          </div>
          <div className="report">
            <Skeleton lines={5} width="90%" />
          </div>
        </>
      )}
    </Workspace>
  );
}

function AllGames() {
  return (
    <Btn icon="arrow-left" onClick={() => navigate({ view: 'games' })}>
      All games
    </Btn>
  );
}

const OTHER = { white: 'black', black: 'white' } as const;

/** Who had which pieces. */
function players(review: GameReview) {
  const mine = review.color;
  return {
    [mine]: { name: review.player, rating: review.rating },
    [OTHER[mine]]: { name: review.opponent, rating: review.opponent_rating },
  } as Record<'white' | 'black', { readonly name: string; readonly rating: number | null }>;
}

function NotAnalysed({ review }: { readonly review: GameReview }) {
  const at = useDesk();
  const { hosted } = useSite();
  const job = useJobs().find((one) => one.game_id === review.id);
  const going = job ? isGoing(job) : false;
  const both = players(review);
  return (
    <Workspace
      dockLabel="Game review"
      above={<Player {...both[OTHER[review.color]]} color={OTHER[review.color]} />}
      board={<DeskBoard fen={START} orientation={review.color} size={at.board} lastMove={null} interactive={false} />}
      below={<Player {...both[review.color]} color={review.color} />}
    >
      <DockHead title="Game review">
        <AllGames />
      </DockHead>
      <div className="report">
        <Facts review={review} />
      </div>
      <div className="panel">
        {job && going ? (
          <Blank
            title="Analysing your game"
            detail={job.step ?? 'Waiting to start'}
            action={job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} moves`} /> : <Busy />}
          />
        ) : (
          <Blank
            alert={job !== undefined}
            title={job ? 'The analysis did not finish' : 'Not analysed yet'}
            detail={job ? job.error : hosted ? 'Games are analysed on your computer. This one appears here once it is analysed and published from there.' : 'Stockfish looks at every move first. A game takes about three minutes.'}
            action={hosted ? null :
              <Btn look="primary" icon={job ? 'rotate-ccw' : 'crosshair'} onClick={() => void startJob({ kind: 'game', game: review.id }, review.opponent)}>
                {job ? 'Try again' : 'Analyse this game'}
              </Btn>
            }
          />
        )}
      </div>
    </Workspace>
  );
}

const STEP_MS = 850;

/** A line being played out on the board: Stockfish's better move, or what comes after the move. */
interface Playing {
  readonly ply: number;
  readonly kind: 'best' | 'show';
  readonly at: number;
  /** Plays by itself until the player steps through it. */
  readonly auto: boolean;
}

/** Another go at the player's own move: waiting for it, waiting for Stockfish, or judged. */
interface Trying {
  readonly ply: number;
  readonly sent: string | null;
  readonly tried: Tried | null;
}

function Review({ review, asked }: { readonly review: GameReview; readonly asked: number | undefined }) {
  const at = useDesk();
  const total = review.moves.length;
  const ply = Math.min(total, asked ?? 0);
  const [turned, setTurned] = useState(false);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [trying, setTrying] = useState<Trying | null>(null);
  const all = positions(review.moves);
  const here = all[ply]!;
  const { move } = here;
  const orientation = turned ? OTHER[review.color] : review.color;

  const seek = (to: number) => {
    const next = Math.max(0, Math.min(total, to));
    setPlaying(null);
    setTrying(null);
    if (next !== ply) navigate({ view: 'review', game: review.id, ply: next }, { replace: true });
  };
  // A line belongs to one move, so it ends by itself when the review moves on.
  const line = playing && playing.ply === ply && move ? playing : null;
  // So does another try at it.
  const again = trying && trying.ply === ply && move ? trying : null;
  const tried = again?.tried ?? null;
  const steps = line && move ? (line.kind === 'best' ? lineSteps(move.fen_before, move.best_line) : lineSteps((tried ?? here).fen, (tried ?? move).reply_line)) : [];
  const played = line && line.at > 0 ? steps[line.at - 1]! : null;
  const more = line !== null && line.at < steps.length;
  const running = more && line.auto;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(() => setPlaying((now) => (now ? { ...now, at: now.at + 1 } : now)), line?.at === 0 ? 350 : STEP_MS);
    return () => clearTimeout(timer);
  }, [running, line?.at]);
  const toggle = (kind: Playing['kind']) => {
    if (kind === 'best') setTrying(null);
    setPlaying(line?.kind === kind ? null : { ply, kind, at: 0, auto: true });
  };
  const retry = () => {
    focusBoard();
    setPlaying(null);
    setTrying({ ply, sent: null, tried: null });
  };
  // The step keys and buttons walk through the line while one is on the board, and through the game otherwise.
  const [shown, last] = line ? [line.at, steps.length] : [ply, total];
  const step = (to: number) => {
    if (line) setPlaying({ ...line, at: Math.max(0, Math.min(last, to)), auto: false });
    else seek(to);
  };
  const send = (uci: string) => {
    if (!again || again.sent) return;
    const mine = { ply, sent: uci, tried: null };
    setTrying(mine);
    api.tryMove(review.id, ply, uci).then(
      (found) => setTrying((now) => (now === mine ? { ...mine, tried: besideBest(review.moves, ply, found) } : now)),
      (failed: unknown) => {
        setTrying((now) => (now === mine ? { ply, sent: null, tried: null } : now));
        showToast(failed instanceof ApiError ? failed.message : 'That move could not be checked.', 'error');
      },
    );
  };

  // The board shows the position before the move while a better one is looked for or played out.
  const before = move && (line?.kind === 'best' || (again && !tried)) ? move.fen_before : null;
  const sent = again?.sent && !tried && move ? lineSteps(move.fen_before, [{ uci: again.sent, san: '' }])[0] : null;
  const shownFen = played ? played.fen : (sent?.fen ?? before ?? tried?.fen ?? here.fen);
  const lastMove = played
    ? squares(played.move.uci)
    : sent
      ? squares(again!.sent!)
      : before
        ? (all[ply - 1]?.lastMove ?? null)
        : tried
          ? squares(tried.uci)
          : here.lastMove;
  const said = tried ?? move;
  const grade = played ? (line!.kind === 'best' && line!.at === 1 ? 'best' : null) : before || !said ? null : gradeOf(said);

  const clocks = clocksAt(review.moves, ply, baseSeconds(review.time_control));
  const taken = material(shownFen);
  const both = players(review);
  const side = (color: 'white' | 'black') => <Player {...both[color]} color={color} taken={taken[color]} />;
  const clock = (color: 'white' | 'black') => <Clock color={color} seconds={clocks[color]} />;
  const top = OTHER[orientation];
  // Stockfish's own line keeps the score it started from.
  const cp = before ? (review.moves[ply - 2]?.eval_cp ?? null) : (said?.eval_cp ?? null);

  const flip = () => setTurned(!turned);
  useCommands([
    { name: 'Back one move', icon: 'chevron-left', key: '←', run: () => step(shown - 1) },
    { name: 'Forward one move', icon: 'chevron-right', key: '→', run: () => step(shown + 1) },
    { name: 'To the start', icon: 'skip-back', key: 'Home', run: () => step(0) },
    { name: 'To the end', icon: 'skip-forward', key: 'End', run: () => step(last) },
    { name: 'Back to the review', icon: 'arrow-left', key: 'Esc', run: () => (line ? setPlaying(null) : setTrying(null)), off: !line && !again },
    { name: 'Flip the board', icon: 'arrow-down-up', key: 'F', run: flip },
  ]);

  const note = <Note review={review} move={move} trying={again} line={line} steps={steps.map((one) => one.move.san)} cp={cp} onStep={step} />;
  const graph = (
    <EvalGraph moves={review.moves} ply={ply} grade={move ? gradeOf(move) : null} spent={move?.spent_s ?? null} costly={costlyMoves(review.moves)} onSeek={seek} />
  );
  return (
    <Workspace
      dockLabel="Game review"
      above={
        <>
          {side(top)}
          {clock(top)}
        </>
      }
      bar={<EvalBar cp={cp} flipped={orientation === 'black'} />}
      board={
        <DeskBoard
          fen={shownFen}
          orientation={orientation}
          size={at.board}
          lastMove={lastMove}
          interactive={again !== null && again.sent === null && !line}
          onMove={send}
          grade={grade}
        />
      }
      below={
        <div className="strip strip-three grow">
          {side(orientation)}
          <div className="tools">
            <IconBtn icon="skip-back" label={line ? 'Start of the line' : 'Start of the game'} hotkey="Home" disabled={shown === 0} onClick={() => step(0)} />
            <IconBtn icon="chevron-left" label="Back one move" hotkey="←" disabled={shown === 0} onClick={() => step(shown - 1)} />
            <IconBtn icon="chevron-right" label="Forward one move" hotkey="→" disabled={shown === last} onClick={() => step(shown + 1)} />
            <IconBtn icon="arrow-down-up" label="Flip the board" hotkey="F" onClick={flip} />
          </div>
          {clock(orientation)}
        </div>
      }
    >
      <DockHead title="Game review">
        <AllGames />
      </DockHead>
      {ply === 0 ? (
        <div className="scroll">
          <div className="note summary">{note}</div>
          {graph}
          <Report review={review} />
        </div>
      ) : (
        <>
          <div className="note">{note}</div>
          {graph}
          <GameMoves
            moves={review.moves.map((one) => ({ ply: one.ply, san: one.san, grade: gradeOf(one), marked: isMarked(one), spent: one.spent_s === null ? null : secondsText(one.spent_s) }))}
            ply={ply}
            onSeek={seek}
          />
        </>
      )}
      <Actions
        review={review}
        ply={ply}
        fen={(tried ?? here).fen}
        playing={line?.kind ?? null}
        trying={again}
        onPlay={toggle}
        onRetry={retry}
        onBack={() => {
          focusBoard();
          setPlaying(null);
          setTrying(null);
        }}
        onSeek={seek}
      />
    </Workspace>
  );
}

const squares = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) });

/** What is said about the move on the board, in the same place for every move. */
function Note(props: {
  readonly review: GameReview;
  readonly move: ReviewMove | null;
  readonly trying: Trying | null;
  readonly line: Playing | null;
  readonly steps: readonly string[];
  readonly cp: number | null;
  readonly onStep: (at: number) => void;
}) {
  const { review, move, line, trying } = props;
  if (!move) {
    return (
      <Say title={`${OUTCOME[review.outcome]} ${howText(review.how)}`} score={props.cp === null ? null : scoreText(props.cp)}>
        <p><Moves>{review.verdict}</Moves></p>
      </Say>
    );
  }
  // Without a score: the note has none for the positions of a line.
  if (line) {
    const best = line.kind === 'best';
    const first = best ? move.ply : move.ply + 1;
    return (
      <Say title={best ? `${props.steps[0] ?? ''} was best` : 'What comes next'} grade={best ? 'best' : null}>
        <p className="line-text">
          {props.steps.map((san, index) => {
            const ply = first + index;
            return (
              <button key={index} type="button" className="san" aria-current={index + 1 === line.at ? 'step' : undefined} onClick={() => props.onStep(index + 1)}>
                {ply % 2 === 1 || index === 0 ? plyName(ply, san) : san}
              </button>
            );
          })}
        </p>
        {best && move.best_comment ? <p><Moves>{move.best_comment}</Moves></p> : null}
      </Say>
    );
  }
  if (trying && !trying.tried) {
    return trying.sent ? (
      <Say title="Checking your move">
        <p>Stockfish is looking at it.</p>
      </Say>
    ) : (
      <Say title="Find a better move">
        <p>
          {review.color === 'white' ? 'White' : 'Black'} to move. Try another move in place of {move.san}.
        </p>
      </Say>
    );
  }
  const said = trying?.tried ?? move;
  const found = trying?.tried?.label === 'Best';
  // The move number is over the graph; here it would push the grade out of the note.
  return (
    <Say
      title={found ? `${said.san} is best` : trying?.tried?.played ? `${said.san} again` : said.san}
      grade={gradeOf(said)}
      named={!found}
      score={scoreText(said.eval_cp)}
    >
      <p>
        {trying?.tried?.level ? <strong>As good as the best move. </strong> : null}
        <Moves>{said.comment}</Moves>
        {found && !trying?.tried?.played ? <> <Moves>{whatItCost(move)}</Moves></> : null}
      </p>
    </Say>
  );
}

/** The opening, the result and where the game was played. */
function Facts({ review }: { readonly review: GameReview }) {
  const opening = review.opening ?? 'Unknown opening';
  return (
    <>
      <div className="between">
        <h3 className="clip" title={opening}>
          {opening}
        </h3>
        <small className="nowrap">
          <a href={review.url} target="_blank" rel="noreferrer">
            Chess.com
            <Icon name="external-link" />
          </a>
        </small>
      </div>
      <Bits>
        <span>{resultText(review.outcome, review.color)}</span>
        <span>{timeControlText(review.time_control)}</span>
      </Bits>
    </>
  );
}

/** How both sides played, before the walk through the moves. */
function Report({ review }: { readonly review: GameReview }) {
  const percent = (value: number | null) => (value === null ? '–' : value.toFixed(1));
  const side = (name: string, color: 'white' | 'black') => (
    <th scope="col">
      <span title={name}>
        <Stone color={color} />
        <b className="clip">{name}</b>
      </span>
    </th>
  );
  return (
    <div className="report">
      <Facts review={review} />
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Kind of move</span>
            </th>
            {side(review.player, review.color)}
            {side(review.opponent, OTHER[review.color])}
          </tr>
        </thead>
        <tbody>
          <tr className="numbers">
            <th scope="row">Accuracy</th>
            <td>{percent(review.accuracy)}</td>
            <td>{percent(review.opponent_accuracy)}</td>
          </tr>
          {gradeCounts(review.moves).map((row) => (
            <tr key={row.grade}>
              <th scope="row">
                <span className="row">
                  <GradeMark grade={row.grade} />
                  {row.name}
                </span>
              </th>
              <td>{row.you}</td>
              <td>{row.them}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What to ask about a move of the player's own that went wrong. */
const SLIPS: Partial<Record<Grade, (name: string) => string>> = {
  inaccuracy: (name) => `why was ${name} an inaccuracy?`,
  mistake: (name) => `why was ${name} a mistake?`,
  blunder: (name) => `why was ${name} a blunder?`,
  missed_mate: (name) => `what mate did I miss with ${name}?`,
  allowed_mate: (name) => `how did ${name} allow a mate?`,
};

function Actions(props: {
  readonly review: GameReview;
  readonly ply: number;
  readonly fen: string;
  readonly playing: Playing['kind'] | null;
  readonly trying: Trying | null;
  readonly onPlay: (kind: Playing['kind']) => void;
  readonly onRetry: () => void;
  readonly onBack: () => void;
  readonly onSeek: (ply: number) => void;
}) {
  const { review, ply, fen, playing, trying } = props;
  const { ask: askAbout } = useAsk();
  const practice = usePractice();
  const [making, setMaking] = useState(false);
  const move = review.moves[ply - 1] ?? null;
  const next = nextStop(review.moves, ply);
  const slip = move !== null && canRetry(move) ? SLIPS[gradeOf(move)] : undefined;
  const playAt = playPly(review, ply);
  const tried = trying?.tried ?? null;
  const practise = next === null && review.moves.some((one) => one.puzzles.length > 0);

  const ask = () => {
    const name = positionName(review, ply);
    const question =
      move === null
        ? `What should I learn from my game against ${review.opponent}?`
        : `In my game against ${review.opponent}, ${
            tried && !tried.played
              ? `is ${plyName(ply, tried.san)} better than ${name}, and why?`
              : slip
                ? slip(name)
                : `what should I look for after ${name}?`
          }`;
    askAbout(question, { fen, orientation: review.color, game: { game_id: review.id, ply }, label: move ? `${tried ? plyName(ply, tried.san) : name} against ${review.opponent}` : `Your game against ${review.opponent}` });
  };
  const finish = () => {
    if (!practise) return navigate({ view: 'games' });
    setMaking(true);
    trainOn({ game_id: review.id }, practice.openSet, { game: review.id, ply }).then(
      () => setMaking(false),
      (error: unknown) => {
        setMaking(false);
        showToast(error instanceof ApiError ? error.message : 'The puzzles could not be opened.', 'error');
      },
    );
  };

  const said = tried ?? move;
  const canShow = said !== null && said.reply_line.length > 0;
  const canBest = move !== null && move.best_line.length > 0 && tried?.label !== 'Best';
  const again = move !== null && canRetry(move);
  const go = () => (next === null ? finish() : props.onSeek(next));
  const onwardName = ply === 0 ? 'Start review' : practise ? 'Practise' : next === null ? 'All games' : 'Next';
  const onwardIcon = ply === 0 ? 'play' : practise ? 'puzzle' : next === null ? 'arrow-left' : 'chevron-right';
  useCommands([
    { name: practise && ply > 0 ? 'Practise the mistakes in this game' : next === null || ply === 0 ? onwardName : 'Next key move', icon: onwardIcon, key: 'N', run: go, off: (trying !== null && tried?.label !== 'Best') || making },
    { name: 'Show what comes next', icon: 'play', key: 'S', run: () => props.onPlay('show'), off: !canShow || (trying !== null && !tried) },
    { name: 'Show Stockfish’s move', icon: 'star', key: 'B', run: () => props.onPlay('best'), off: !canBest },
    { name: 'Try this move again', icon: 'rotate-ccw', key: 'R', run: props.onRetry, off: !again || (trying !== null && !tried) },
    { name: 'Ask the coach about this', icon: 'message-circle', key: 'A', run: ask },
  ]);

  const show = (
    <Btn icon="play" aria-pressed={playing === 'show'} disabled={!canShow} tip="Play out what comes next" hotkey="S" onClick={() => props.onPlay('show')}>
      Line
    </Btn>
  );
  const best = (label: string) => (
    <Btn icon="star" aria-pressed={playing === 'best'} disabled={!canBest} tip="Show Stockfish’s move" hotkey="B" onClick={() => props.onPlay('best')}>
      {label}
    </Btn>
  );
  const askCoach = (
    <Btn icon="message-circle" tip="Ask the coach about this" hotkey="A" onClick={ask}>
      Ask
    </Btn>
  );
  const onward = (
    <Btn look="primary" icon={practise && ply > 0 ? undefined : onwardIcon} busy={making} hotkey="N" tip={onwardName === 'Next' ? 'Next key move' : practise ? 'Puzzles from the mistakes in this game' : undefined} onClick={go}>
      {onwardName}
    </Btn>
  );
  if (trying) {
    const found = tried?.label === 'Best';
    return (
      <Foot key={tried ? 'tried' : 'trying'}>
        <Btn icon="arrow-left" aria-label="Back to review" tip="Back to review" hotkey="Esc" onClick={props.onBack}>
          {tried && !found ? 'Back' : 'Back to review'}
        </Btn>
        {tried ? show : null}
        {tried ? (found ? null : best('Best')) : trying.sent ? null : best('Show best')}
        {trying.sent && !tried ? <Btn busy>Checking</Btn> : askCoach}
        {found ? onward : tried ? <Btn look="primary" icon="rotate-ccw" hotkey="R" onClick={props.onRetry}>Retry</Btn> : null}
      </Foot>
    );
  }
  return (
    <Foot key="review">
      {ply === 0 ? null : show}
      {ply === 0 ? null : best('Best')}
      {again ? (
        <Btn icon="rotate-ccw" tip="Try this move again" hotkey="R" onClick={props.onRetry}>
          Retry
        </Btn>
      ) : (
        <Btn icon="gamepad-2" disabled={playAt === null} tip="Play on against Stockfish" onClick={() => navigate({ view: 'play', game: review.id, ply: playAt! })}>
          Play on
        </Btn>
      )}
      {askCoach}
      {onward}
      <span className="sr-only">
        <Turn fen={fen} />
      </span>
    </Foot>
  );
}
