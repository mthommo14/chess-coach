import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { api, ApiError } from '@/api/client';
import type { GameReview, ReviewMove, TriedMove } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';

import { useAsk } from './ask';
import { DeskBoard } from './DeskBoard';
import { EvalBar, EvalGraph } from './EvalGraph';
import { focusBoard } from './focus';
import { baseSeconds, clocksAt, howText, OUTCOME, plyName, resultText, scoreText, secondsText, timeControlText } from './format';
import { GradeMark } from './GradeMark';
import { startJob, useJobs, isGoing } from './jobs';
import { material } from './material';
import { Player } from './Player';
import { reload, useResource } from './resource';
import { canRetry, gradeCounts, gradeName, gradeOf, isMarked, lineSteps, nextStop, playPly, positionName, positions, START, type Grade } from './reviewModel';
import { navigate } from './route';
import { showToast } from './toast';
import { trainOn } from './training';
import { Blank, Btn, CoachNote, DockHead, Foot, IconBtn, Meter, Skeleton, Turn, useDesk, Workspace } from './ui';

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
        <div className="dock-body">
          <Blank
            alert
            title="Review unavailable"
            detail={missing ? 'This game is not among your downloaded games. If you have just played it, check for new games first.' : error}
            action={
              missing ? (
                <Btn look="primary" onClick={() => navigate({ view: 'games' })}>All games</Btn>
              ) : (
                <Btn look="primary" onClick={() => reload(key)}>Try again</Btn>
              )
            }
          />
        </div>
      ) : (
        <div className="review">
          {/* The same boxes the review fills, so nothing moves when it arrives. */}
          <CoachNote title="Loading the game">{null}</CoachNote>
          <div className="graph-group graph-waiting" />
          <Skeleton lines={5} width="90%" />
        </div>
      )}
    </Workspace>
  );
}

function AllGames() {
  return (
    <Btn look="link" onClick={() => navigate({ view: 'games' })}>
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
      <div className="dock-body">
        <Facts review={review} />
        {job && going ? (
          <Blank
            title="Analysing your game"
            detail={job.step ?? 'Waiting to start'}
            action={job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} moves`} /> : <span className="meter meter-busy" />}
          />
        ) : (
          <Blank
            alert={job !== undefined}
            title={job ? 'The analysis did not finish' : 'Not analysed yet'}
            detail={job ? job.error : 'Stockfish looks at every move first. A game takes about three minutes.'}
            action={
              <Btn look="primary" onClick={() => void startJob({ kind: 'game', game: review.id }, review.opponent)}>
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
  readonly tried: TriedMove | null;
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
  const escape = () => {
    if (line) setPlaying(null);
    else setTrying(null);
  };
  // The step keys and buttons walk through the line while one is on the board, and through the game otherwise.
  const [shown, last] = line ? [line.at, steps.length] : [ply, total];
  const step = (to: number) => {
    if (line) setPlaying({ ...line, at: Math.max(0, Math.min(last, to)), auto: false });
    else seek(to);
  };
  useKeys(shown, last, step, escape);
  const send = (uci: string) => {
    if (!again || again.sent) return;
    const mine = { ply, sent: uci, tried: null };
    setTrying(mine);
    api.tryMove(review.id, ply, uci).then(
      (found) => setTrying((now) => (now === mine ? { ...mine, tried: found } : now)),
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
  const side = (color: 'white' | 'black') => <Player {...both[color]} color={color} clock={clocks[color]} taken={taken[color]} />;
  // Stockfish's own line keeps the score it started from.
  const cp = before ? (review.moves[ply - 2]?.eval_cp ?? null) : (said?.eval_cp ?? null);

  return (
    <Workspace
      dockLabel="Game review"
      above={side(OTHER[orientation])}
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
        <>
          {side(orientation)}
          <div className="controls">
            <IconBtn icon="start" label={line ? 'Start of the line' : 'Start of the game'} disabled={shown === 0} onClick={() => step(0)} />
            <IconBtn icon="back" label="Back one move" disabled={shown === 0} onClick={() => step(shown - 1)} />
            <IconBtn icon="forward" label="Forward one move" disabled={shown === last} onClick={() => step(shown + 1)} />
            <IconBtn icon="flip" label="Flip the board" onClick={() => setTurned(!turned)} />
          </div>
        </>
      }
    >
      <DockHead title="Game review">
        <AllGames />
      </DockHead>
      <div className="review">
        <Coach review={review} move={move} trying={again} line={line} steps={steps.map((one) => one.move.san)} cp={cp} />
        <EvalGraph review={review} ply={ply} onSeek={seek} />
        {ply === 0 ? <Report review={review} /> : <Moves moves={review.moves} ply={ply} onSeek={seek} />}
      </div>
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

/** The coach's word on the move on the board, in the same place for every move. */
function Coach(props: {
  readonly review: GameReview;
  readonly move: ReviewMove | null;
  readonly trying: Trying | null;
  readonly line: Playing | null;
  readonly steps: readonly string[];
  readonly cp: number | null;
}) {
  const { review, move, line, trying } = props;
  if (!move) {
    return (
      <CoachNote title={`${OUTCOME[review.outcome]} ${howText(review.how)}`} score={props.cp === null ? null : scoreText(props.cp)}>
        <p>{review.verdict}</p>
      </CoachNote>
    );
  }
  // Without a score: the note has none for the positions of a line.
  if (line) {
    const best = line.kind === 'best';
    const first = best ? move.ply : move.ply + 1;
    return (
      <CoachNote title={best ? `${props.steps[0] ?? ''} was best` : 'What comes next'} grade={best ? 'best' : null}>
        <p className="note-line">
          {props.steps.map((san, index) => {
            const ply = first + index;
            return (
              <Fragment key={index}>
                <span className={index + 1 === line.at ? 'note-now' : ''}>{ply % 2 === 1 || index === 0 ? plyName(ply, san) : san}</span>{' '}
              </Fragment>
            );
          })}
        </p>
        {best && move.best_comment ? <p>{move.best_comment}</p> : null}
      </CoachNote>
    );
  }
  if (trying && !trying.tried) {
    return trying.sent ? (
      <CoachNote title="Checking your move">
        <p>Stockfish is looking at it.</p>
      </CoachNote>
    ) : (
      <CoachNote title="Find a better move">
        <p>
          {review.color === 'white' ? 'White' : 'Black'} to move. Try another move in place of {move.san}.
        </p>
      </CoachNote>
    );
  }
  const said = trying?.tried ?? move;
  const found = trying?.tried?.label === 'Best';
  // The move number is over the graph; here it would push the grade out of the note.
  return (
    <CoachNote
      title={found ? `${said.san} is best` : trying?.tried?.played ? `${said.san} again` : said.san}
      grade={gradeOf(said)}
      named={!found}
      score={scoreText(said.eval_cp)}
    >
      <p>{said.comment}</p>
    </CoachNote>
  );
}

/** The opening, the result and where the game was played. */
function Facts({ review }: { readonly review: GameReview }) {
  const opening = review.opening ?? 'Unknown opening';
  return (
    <div className="facts">
      <h3>{opening}</h3>
      <small className="bits">
        <span>{resultText(review.outcome, review.color)}</span>
        <span>{timeControlText(review.time_control)}</span>
        <a href={review.url} target="_blank" rel="noreferrer">
          Chess.com
        </a>
      </small>
    </div>
  );
}

/** How both sides played, before the walk through the moves. */
function Report({ review }: { readonly review: GameReview }) {
  const percent = (value: number | null) => (value === null ? '–' : value.toFixed(1));
  const side = (name: string, color: 'white' | 'black') => (
    <th scope="col">
      <span className="grades-player" title={name}>
        <i className={`stone stone-${color}`} />
        <span className="clip">{name}</span>
      </span>
    </th>
  );
  return (
    <div className="report-card">
      <Facts review={review} />
      <table className="grades">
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
          <tr className="grades-accuracy">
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

/** Left and right step through the moves, Home and End go to the ends, and Escape leaves a line or another try, wherever the focus is. */
function useKeys(at: number, last: number, step: (to: number) => void, escape: () => void) {
  const latest = useRef({ at, last, step, escape });
  useLayoutEffect(() => {
    latest.current = { at, last, step, escape };
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select')) return;
      const now = latest.current;
      // While a pawn is being promoted, Escape belongs to that.
      if (event.key === 'Escape' && !document.querySelector('.promotion')) now.escape();
      const to = { ArrowLeft: now.at - 1, ArrowRight: now.at + 1, Home: 0, End: now.last }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      now.step(to);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

function Moves({ moves, ply, onSeek }: { readonly moves: readonly ReviewMove[]; readonly ply: number; readonly onSeek: (ply: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Keep the move on the board in view: centred when it would be out of sight, left alone otherwise.
  // The focus goes with it while it is in the list.
  useLayoutEffect(() => {
    const box = list.current;
    const on = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box) return;
    if (!on) {
      if (ply === 0) box.scrollTop = 0;
      return;
    }
    const top = on.offsetTop;
    if (top < box.scrollTop + 8 || top + on.offsetHeight > box.scrollTop + box.clientHeight - 8) {
      box.scrollTop = top - box.clientHeight / 2 + on.offsetHeight / 2;
    }
    if (box.contains(document.activeElement)) on.focus({ preventScroll: true });
  }, [ply]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: ply - 1, ArrowRight: ply + 1, ArrowUp: ply - 2, ArrowDown: ply + 2, Home: 1, End: moves.length }[event.key];
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (to >= 1 && to <= moves.length) onSeek(to);
  };
  const rows = Math.ceil(moves.length / 2);
  return (
    <div className="moves" ref={list} aria-label="Moves" role="list" onKeyDown={onKeyDown}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="move-row" role="listitem">
          <small>{row + 1}.</small>
          {[0, 1].map((half) => {
            const move = moves[row * 2 + half];
            if (!move) return <span key={half} />;
            const on = move.ply === ply;
            return (
              <button
                key={half}
                type="button"
                className={isMarked(move) ? `grade-${gradeOf(move)}` : undefined}
                aria-label={`${plyName(move.ply, move.san)}, ${gradeName(gradeOf(move)).toLowerCase()}`}
                aria-current={on ? 'step' : undefined}
                // One stop for the Tab key; the arrow keys move inside the list.
                tabIndex={on ? 0 : -1}
                onClick={() => onSeek(move.ply)}
              >
                <b>{move.san}</b>
                {isMarked(move) ? <GradeMark grade={gradeOf(move)} /> : null}
                {move.spent_s === null ? null : <small>{secondsText(move.spent_s)}</small>}
              </button>
            );
          })}
        </div>
      ))}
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
  const askAbout = useAsk();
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
    askAbout(question, { fen, orientation: review.color });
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

  const show = (
    <Btn look="plain" aria-pressed={playing === 'show'} disabled={!move || (tried ?? move).reply_line.length === 0} title="Play out what comes next" onClick={() => props.onPlay('show')}>
      Show
    </Btn>
  );
  const best = (label: string) => (
    <Btn look="plain" aria-pressed={playing === 'best'} disabled={!move || move.best_line.length === 0} title="Show Stockfish’s move" onClick={() => props.onPlay('best')}>
      {label}
    </Btn>
  );
  const askCoach = (
    <Btn look="plain" title="Ask the coach about this" onClick={ask}>
      Ask
    </Btn>
  );
  const onward = (
    <Btn look="primary" busy={making} onClick={() => (next === null ? finish() : props.onSeek(next))}>
      {ply === 0 ? 'Start review' : practise ? 'Practise mistakes' : next === null ? 'All games' : 'Next'}
    </Btn>
  );
  if (trying) {
    const found = tried?.label === 'Best';
    return (
      <Foot key={tried ? 'tried' : 'trying'} className={`review-foot${tried ? '' : ' review-foot-open'}`}>
        <Btn look="plain" aria-label="Back to review" onClick={props.onBack}>
          {tried && !found ? 'Back' : 'Back to review'}
        </Btn>
        {tried ? show : null}
        {tried ? (found ? null : best('Best')) : trying.sent ? null : best('Show best')}
        {trying.sent && !tried ? <Btn look="plain" disabled>Checking…</Btn> : askCoach}
        {found ? onward : tried ? <Btn look="primary" onClick={props.onRetry}>Try again</Btn> : null}
      </Foot>
    );
  }
  return (
    <Foot key="review" className="review-foot">
      {show}
      {best('Best')}
      {move && canRetry(move) ? (
        <Btn look="plain" title="Try this move again" onClick={props.onRetry}>
          Retry
        </Btn>
      ) : (
        <Btn look="plain" disabled={playAt === null} title="Play on against Stockfish" onClick={() => navigate({ view: 'play', game: review.id, ply: playAt! })}>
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
