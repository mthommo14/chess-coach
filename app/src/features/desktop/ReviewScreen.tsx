import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { GameReview, ReviewMove, TriedMove } from '@/api/types';
import type { PieceCode } from '@/features/board/pieceSvgs';
import { useChat } from '@/features/chat/ChatProvider';
import { usePractice } from '@/features/practice/PracticeProvider';

import { DeskBoard, PieceImage } from './DeskBoard';
import { EvalBar, EvalGraph } from './EvalGraph';
import { GradeMark } from './GradeMark';
import { focusComposer } from './focus';
import { baseSeconds, clocksAt, clockText, howText, OUTCOME, plyName, resultText, scoreText, timeControlText } from './format';
import { startJob, useJobs, isGoing } from './jobs';
import { material } from './material';
import { reload, useResource } from './resource';
import { gradeCounts, gradeOf, gradeSays, lineSteps, nextStop, playPly, positionName, positions } from './reviewModel';
import { navigate } from './route';
import { useScheme } from './scheme';
import { showToast } from './toast';
import { Blank, Btn, DockHead, Glyph, IconBtn, Logo, Skeleton, Turn, useDesk, Workspace, type GlyphName } from './ui';

export function ReviewScreen({ game, ply }: { readonly game: string; readonly ply: number | undefined }) {
  const key = `game:${game}`;
  const { data, error, missing } = useResource(key, () => api.game(game));
  const at = useDesk();
  if (data && data.moves.length > 0) return <Review key={game} review={data} asked={ply} />;

  const back = (
    <Btn look="link" onClick={() => navigate({ view: 'games' })}>
      All games
    </Btn>
  );
  return (
    <Workspace
      dockLabel="Game review"
      above={<Skeleton lines={1} width="180px" />}
      board={<div className="board board-empty" style={{ width: at.board, height: at.board }} />}
      below={null}
    >
      <DockHead title="Game review">{back}</DockHead>
      <div className="dock-body pad">
        {error && !data ? (
          <Blank
            alert
            title="Review unavailable"
            detail={error}
            action={
              missing ? (
                <Btn look="primary" onClick={() => navigate({ view: 'games' })}>All games</Btn>
              ) : (
                <Btn look="primary" icon="refresh" onClick={() => reload(key)}>Try again</Btn>
              )
            }
          />
        ) : data ? (
          <NotAnalysed review={data} />
        ) : (
          <>
            <Skeleton lines={2} width="55%" />
            <Skeleton lines={3} width="100%" />
            <Skeleton lines={5} width="90%" />
          </>
        )}
      </div>
    </Workspace>
  );
}

function NotAnalysed({ review }: { readonly review: GameReview }) {
  const job = useJobs().find((one) => one.game_id === review.id);
  const going = job ? isGoing(job) : false;
  return (
    <Blank
      title="Not analysed yet"
      detail={going ? (job?.step ?? 'Waiting to start') : 'Stockfish looks at every move first. A game takes a minute or two.'}
      action={
        <Btn look="primary" busy={going} onClick={() => void startJob({ kind: 'game', game: review.id }, review.opponent)}>
          {going ? 'Analysing' : 'Analyse this game'}
        </Btn>
      }
    />
  );
}

const STEP_MS = 850;

/** A line being played out on the board: Stockfish's better move, or what comes after the move. */
interface Playing {
  readonly ply: number;
  readonly kind: 'best' | 'show';
  readonly at: number;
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
  const mine = review.color;
  const orientation = turned ? (mine === 'white' ? 'black' : 'white') : mine;

  const seek = (to: number) => {
    const next = Math.max(0, Math.min(total, to));
    setPlaying(null);
    setTrying(null);
    if (next !== ply) navigate({ view: 'review', game: review.id, ply: next }, { replace: true });
  };
  useKeys(ply, total, seek);

  // A line belongs to one move, so it ends by itself when the review moves on.
  const line = playing && playing.ply === ply && move ? playing : null;
  // So does another try at it.
  const again = trying && trying.ply === ply && move ? trying : null;
  const tried = again?.tried ?? null;
  const steps = line && move ? (line.kind === 'best' ? lineSteps(move.fen_before, move.best_line) : lineSteps((tried ?? here).fen, (tried ?? move).reply_line)) : [];
  const step = line && line.at > 0 ? steps[line.at - 1]! : null;
  const more = line !== null && line.at < steps.length;
  useEffect(() => {
    if (!more) return undefined;
    const timer = setTimeout(() => setPlaying((now) => (now ? { ...now, at: now.at + 1 } : now)), line?.at === 0 ? 350 : STEP_MS);
    return () => clearTimeout(timer);
  }, [more, line?.at]);
  const toggle = (kind: Playing['kind']) => {
    if (kind === 'best') setTrying(null);
    setPlaying(line?.kind === kind ? null : { ply, kind, at: 0 });
  };
  const retry = () => {
    setPlaying(null);
    setTrying(again && !tried ? null : { ply, sent: null, tried: null });
  };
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
  const shownFen = step ? step.fen : (sent?.fen ?? before ?? tried?.fen ?? here.fen);
  const lastMove = step
    ? squares(step.move.uci)
    : sent
      ? squares(again!.sent!)
      : before
        ? (all[ply - 1]?.lastMove ?? null)
        : tried
          ? squares(tried.uci)
          : here.lastMove;
  const grade = tried ? gradeOf(tried) : move ? gradeOf(move) : null;
  const badge = step
    ? line!.kind === 'best' && line!.at === 1
      ? ('best' as const)
      : null
    : before
      ? null
      : grade;

  const clocks = clocksAt(review.moves, ply, baseSeconds(review.time_control));
  const taken = material(shownFen);
  const names = { [mine]: review.player, [mine === 'white' ? 'black' : 'white']: review.opponent } as Record<'white' | 'black', string>;
  const ratings = { [mine]: review.rating, [mine === 'white' ? 'black' : 'white']: review.opponent_rating } as Record<'white' | 'black', number | null>;
  const turn = shownFen.split(' ')[1] === 'b' ? 'black' : 'white';
  const top = orientation === 'white' ? 'black' : 'white';
  const side = (color: 'white' | 'black') => (
    <Player name={names[color]} rating={ratings[color]} color={color} clock={clocks[color]} active={turn === color && ply < total} taken={taken[color]} />
  );
  // Stockfish's own line keeps the score it started from.
  const cp = before ? (review.moves[ply - 2]?.eval_cp ?? null) : ((tried ?? move)?.eval_cp ?? null);

  return (
    <Workspace
      dockLabel="Game review"
      above={side(top)}
      bar={<EvalBar cp={cp} flipped={orientation === 'black'} />}
      board={
        <DeskBoard
          fen={shownFen}
          orientation={orientation}
          size={at.board}
          lastMove={lastMove}
          interactive={again !== null && again.sent === null && !line}
          onMove={send}
          badge={badge && lastMove ? { square: lastMove.to, tone: badge, children: <GradeMark grade={badge} /> } : null}
        />
      }
      below={
        <>
          {side(orientation)}
          <div className="controls">
            <IconBtn icon="reset" label="Start of the game" disabled={ply === 0} onClick={() => seek(0)} />
            <IconBtn icon="left" label="Back one move" disabled={ply === 0} onClick={() => seek(ply - 1)} />
            <IconBtn icon="right" label="Forward one move" disabled={ply === total} onClick={() => seek(ply + 1)} />
            <IconBtn icon="flip" label="Flip the board" onClick={() => setTurned(!turned)} />
          </div>
        </>
      }
    >
      <DockHead title="Game review">
        <Btn look="link" onClick={() => navigate({ view: 'games' })}>
          All games
        </Btn>
      </DockHead>
      <div className={`review${at.short ? ' review-short' : ''}`}>
        <Coach review={review} move={move} trying={again} line={line} steps={steps.map((one) => one.move.san)} cp={cp} />
        <EvalGraph review={review} ply={ply} height={at.short ? 56 : 80} onSeek={seek} />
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
  const grade = move ? gradeOf(move) : null;
  let title = `${OUTCOME[review.outcome]} ${howText(review.how)}`;
  let text = review.verdict ?? '';
  let mark = grade;
  if (move && line?.kind === 'best') {
    title = `${plyName(move.ply, props.steps[0] ?? '')} was best`;
    mark = 'best';
  } else if (move && line) title = 'What comes next';
  else if (move && trying && !trying.tried) {
    title = trying.sent ? 'Checking your move' : 'Find a better move';
    text = trying.sent ? 'Stockfish is looking at it.' : `You played ${move.san} here. Play something else on the board.`;
    mark = null;
  } else if (move) {
    // The move number is under the graph; here it would push the grade out of the bubble.
    const said = trying?.tried ?? move;
    title = `${said.san} ${gradeSays(gradeOf(said))}`;
    text = trying?.tried?.played ? `That is the move you played. ${said.comment}` : said.comment;
    mark = gradeOf(said);
  }
  const first = move ? (line?.kind === 'best' ? move.ply : move.ply + 1) : 0;
  return (
    <div className="says">
      <span className="says-face" aria-hidden>
        <Logo />
      </span>
      <div className="says-bubble" role="status">
        <div className="between">
          <div className="says-title">
            {mark && line?.kind !== 'show' ? (
              <span className={`grade grade-${mark}`}>
                <GradeMark grade={mark} />
              </span>
            ) : null}
            <h2 className="clip">{title}</h2>
          </div>
          {props.cp === null ? null : <b className={`score-chip${props.cp < 0 ? ' score-black' : ''}`}>{scoreText(props.cp)}</b>}
        </div>
        {line ? (
          <p className="says-line">
            {props.steps.map((san, index) => {
              const ply = first + index;
              const name = ply % 2 === 1 || index === 0 ? plyName(ply, san) : san;
              return (
                <span key={index} className={index + 1 === line.at ? 'says-now' : index + 1 > line.at ? 'muted' : ''}>
                  {name}
                </span>
              );
            })}
          </p>
        ) : (
          <p>{text}</p>
        )}
      </div>
    </div>
  );
}

/** How both sides played, before the walk through the moves. */
function Report({ review }: { readonly review: GameReview }) {
  const percent = (value: number | null) => (value === null ? '–' : value.toFixed(1));
  return (
    <div className="report-card">
      <h3 className="clip" title={review.opening ?? undefined}>
        {review.opening ?? 'Unknown opening'}
      </h3>
      <p className="small">
        {resultText(review.outcome, review.color)} · {timeControlText(review.time_control)} ·{' '}
        <a href={review.url} target="_blank" rel="noreferrer">
          Chess.com
        </a>
      </p>
      <table className="grades">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Kind of move</span>
            </th>
            <th scope="col" className="clip">{review.player}</th>
            <th scope="col" className="clip">{review.opponent}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="grades-accuracy">
            <th scope="row">Accuracy</th>
            <td>
              <b>{percent(review.accuracy)}</b>
            </td>
            <td>
              <b>{percent(review.opponent_accuracy)}</b>
            </td>
          </tr>
          {gradeCounts(review.moves).map((row) => (
            <tr key={row.grade}>
              <th scope="row">
                <span className={`grade grade-${row.grade}`}>
                  <GradeMark grade={row.grade} />
                </span>
                {row.name}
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

/** Left and right step through the game, Home and End go to its ends, wherever the focus is. */
function useKeys(ply: number, total: number, seek: (ply: number) => void) {
  const latest = useRef({ ply, total, seek });
  useLayoutEffect(() => {
    latest.current = { ply, total, seek };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select')) return;
      const now = latest.current;
      const to = { ArrowLeft: now.ply - 1, ArrowRight: now.ply + 1, Home: 0, End: now.total }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      now.seek(to);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

export function Player(props: {
  readonly name: string;
  readonly rating?: number | null;
  readonly color: 'white' | 'black';
  readonly clock?: number | null;
  readonly active?: boolean;
  readonly taken?: ReturnType<typeof material>['white'];
}) {
  // One colour for all of them, the one that shows on this theme: whose they were is clear from the row.
  const scheme = useScheme();
  return (
    <div className="player">
      <i className={`stone${props.color === 'black' ? ' stone-black' : ''}`} />
      <div className="player-name">
        <span className="clip">
          <b>{props.name}</b>
          {props.rating ? <span className="muted"> {props.rating}</span> : null}
        </span>
        {props.taken ? (
          <span className="taken" aria-label={props.taken.lead > 0 ? `${props.taken.lead} points ahead` : undefined}>
            {props.taken.taken.map((code, index) => (
              <span key={index} className={index > 0 && props.taken!.taken[index - 1] !== code ? 'taken-gap' : ''}>
                <PieceImage code={`${scheme === 'dark' ? 'w' : 'b'}${code[1]!}` as PieceCode} size={18} />
              </span>
            ))}
            {props.taken.lead > 0 ? <small>+{props.taken.lead}</small> : null}
          </span>
        ) : null}
      </div>
      {props.clock === undefined ? null : (
        <span className={`clock${props.active ? ' clock-on' : ''}`} aria-label={props.clock === null ? 'Clock unavailable' : `Clock ${clockText(props.clock)}`}>
          {clockText(props.clock)}
        </span>
      )}
    </div>
  );
}

function Moves({ moves, ply, onSeek }: { readonly moves: readonly ReviewMove[]; readonly ply: number; readonly onSeek: (ply: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Keep the move on the board in view: centred when it would be out of sight, left alone otherwise.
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
  }, [ply]);
  const rows = Math.ceil(moves.length / 2);
  return (
    <div className="moves" ref={list} aria-label="Moves" role="list">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="move-row" role="listitem">
          <small>{row + 1}.</small>
          {[0, 1].map((half) => {
            const move = moves[row * 2 + half];
            if (!move) return <span key={half} />;
            const on = move.ply === ply;
            return (
              <button key={half} type="button" aria-label={`${plyName(move.ply, move.san)}, ${gradeOf(move)}`} aria-current={on ? 'step' : undefined} onClick={() => onSeek(move.ply)}>
                <span className={`grade grade-${gradeOf(move)}${move.stop ? '' : ' grade-quiet'}`}>
                  <GradeMark grade={gradeOf(move)} />
                </span>
                <b>{move.san}</b>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The last question the Ask button wrote. */
let written = '';

function Actions(props: {
  readonly review: GameReview;
  readonly ply: number;
  readonly fen: string;
  readonly playing: Playing['kind'] | null;
  readonly trying: Trying | null;
  readonly onPlay: (kind: Playing['kind']) => void;
  readonly onRetry: () => void;
  readonly onSeek: (ply: number) => void;
}) {
  const { review, ply, fen, playing, trying } = props;
  const chat = useChat();
  const practice = usePractice();
  const [making, setMaking] = useState(false);
  const move = review.moves[ply - 1] ?? null;
  const next = nextStop(review.moves, ply);
  const slipped = move !== null && move.by === 'you' && ['Inaccuracy', 'Mistake', 'Blunder'].includes(move.label);
  const playAt = playPly(review, ply);
  const tried = trying?.tried ?? null;
  const practise = next === null && review.moves.some((one) => one.puzzles.length > 0);

  const ask = () => {
    // A question this button wrote is replaced; one the player has typed or changed is not.
    if (chat.draft.trim() && chat.draft !== written) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    practice.openPosition(fen, review.color);
    written =
      move === null
        ? `What should I learn from my game against ${review.opponent}?`
        : tried && !tried.played
          ? `In my game against ${review.opponent}, is ${plyName(ply, tried.san)} better than ${positionName(review, ply)}, and why?`
          : slipped
          ? `In my game against ${review.opponent}, why was ${positionName(review, ply)} ${move.label === 'Inaccuracy' ? 'an' : 'a'} ${move.label.toLowerCase()}?`
          : `In my game against ${review.opponent}, what should I look for after ${positionName(review, ply)}?`;
    chat.setDraft(written);
    navigate({ view: 'coach' });
    focusComposer();
  };
  const finish = () => {
    if (!practise) return navigate({ view: 'games' });
    setMaking(true);
    api.makeTrainingSet({ game_id: review.id }).then(
      (set) => {
        practice.openSet(set.id);
        navigate({ view: 'solve', set: set.id, game: review.id, ply });
      },
      (error: unknown) => {
        setMaking(false);
        showToast(error instanceof ApiError ? error.message : 'The puzzles could not be opened.', 'error');
      },
    );
  };

  return (
    <div className="dock-foot review-foot">
      <Tool icon="eye" label="Show" on={playing === 'show'} disabled={!move || (trying !== null && !tried) || (tried ?? move).reply_line.length === 0} hint="Play out what comes next" onClick={() => props.onPlay('show')} />
      <Tool icon="star" label="Best" on={playing === 'best'} disabled={!move || move.best_line.length === 0} hint="Show Stockfish’s move" onClick={() => props.onPlay('best')} />
      {slipped ? (
        <Tool icon="undo" label="Retry" on={trying !== null && !tried} disabled={trying !== null && trying.sent !== null && !tried} hint="Try this move again" onClick={props.onRetry} />
      ) : (
        <Tool icon="play" label="Play on" disabled={playAt === null} hint="Play on against Stockfish" onClick={() => navigate({ view: 'play', game: review.id, ply: playAt! })} />
      )}
      <Tool icon="coach" label="Ask" hint="Ask the coach about this" onClick={ask} />
      <Btn look="primary" className="big-next" busy={making} onClick={() => (next === null ? finish() : props.onSeek(next))}>
        {ply === 0 ? 'Start review' : practise ? 'Practise mistakes' : next === null ? 'All games' : 'Next'}
      </Btn>
      <span className="sr-only">
        <Turn fen={fen} />
      </span>
    </div>
  );
}

function Tool(props: {
  readonly icon: GlyphName;
  readonly label: string;
  readonly hint: string;
  readonly on?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className={`tool${props.on ? ' tool-on' : ''}`} disabled={props.disabled} aria-pressed={props.on} title={props.hint} onClick={props.onClick}>
      <Glyph name={props.icon} size={21} />
      {props.label}
    </button>
  );
}
