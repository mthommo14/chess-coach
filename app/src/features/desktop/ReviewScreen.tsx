import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { GameReview, ReviewMoment, ReviewMove } from '@/api/types';
import type { PieceCode } from '@/features/board/pieceSvgs';
import { useChat } from '@/features/chat/ChatProvider';
import { usePractice } from '@/features/practice/PracticeProvider';

import { DeskBoard, PieceImage } from './DeskBoard';
import { EvalBar, EvalGraph } from './EvalGraph';
import { focusComposer } from './focus';
import { baseSeconds, clocksAt, clockText, howText, LABEL_TONE, OUTCOME, plyName, resultText, scoreText, secondsText, timeControlText } from './format';
import { startJob, useJobs, isGoing } from './jobs';
import { material } from './material';
import { reload, useResource } from './resource';
import { lineAfter, momentPlace, momentText, nextMomentPly, openingPly, playPly, positionName, positions, sanSquares } from './reviewModel';
import { navigate } from './route';
import { useScheme } from './scheme';
import { showToast } from './toast';
import { Blank, Btn, DockHead, Glyph, IconBtn, Skeleton, Tag, Turn, useDesk, Workspace } from './ui';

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

function Review({ review, asked }: { readonly review: GameReview; readonly asked: number | undefined }) {
  const at = useDesk();
  const total = review.moves.length;
  const ply = Math.min(total, asked ?? openingPly(review));
  const [turned, setTurned] = useState(false);
  const [shownBest, setShownBest] = useState<number | null>(null);
  const all = positions(review.moves);
  const here = all[ply]!;
  const mine = review.color;
  const orientation = turned ? (mine === 'white' ? 'black' : 'white') : mine;

  const seek = (to: number) => {
    const next = Math.max(0, Math.min(total, to));
    if (next !== ply) navigate({ view: 'review', game: review.id, ply: next }, { replace: true });
  };
  useKeys(ply, total, seek);

  const moment = review.moments.find((one) => one.ply === ply + 1) ?? null;
  const best = moment && shownBest === moment.ply ? sanSquares(moment.fen, moment.best_move) : null;
  const next = review.moves[ply];
  const arrows = moment && next ? [
    { from: next.uci.slice(0, 2), to: next.uci.slice(2, 4), tone: 'bad' as const, faded: best !== null },
    ...(best ? [{ ...best, tone: 'good' as const }] : []),
  ] : [];
  const clocks = clocksAt(review.moves, ply, baseSeconds(review.time_control));
  const taken = material(here.fen);
  const names = { [mine]: review.player, [mine === 'white' ? 'black' : 'white']: review.opponent } as Record<'white' | 'black', string>;
  const ratings = { [mine]: review.rating, [mine === 'white' ? 'black' : 'white']: review.opponent_rating } as Record<'white' | 'black', number | null>;
  const turn = here.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const top = orientation === 'white' ? 'black' : 'white';
  const side = (color: 'white' | 'black') => (
    <Player
      name={names[color]}
      rating={ratings[color]}
      color={color}
      clock={clocks[color]}
      active={turn === color && ply < total}
      taken={taken[color]}
    />
  );
  const cp = here.move?.eval_cp ?? null;

  return (
    <Workspace
      dockLabel="Game review"
      above={side(top)}
      bar={<EvalBar cp={cp} flipped={orientation === 'black'} />}
      board={<DeskBoard fen={here.fen} orientation={orientation} size={at.board} lastMove={here.lastMove} interactive={false} arrows={arrows} />}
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
        <div className="review-title">
          <h2 className="clip" title={review.opening ?? undefined}>
            {review.opening ?? 'Unknown opening'}
          </h2>
          <div className="between">
            <Tag tone={review.outcome === 'won' ? 'good' : review.outcome === 'lost' ? 'bad' : 'plain'}>
              {`${OUTCOME[review.outcome]} ${howText(review.how)} · ${resultText(review.outcome, review.color)}`}
            </Tag>
            <span className="small">
              {timeControlText(review.time_control)}
              {review.accuracy === null ? null : <span className="review-accuracy">{` · Accuracy ${review.accuracy.toFixed(1)}%`}</span>}
              {' · '}
              <a href={review.url} target="_blank" rel="noreferrer">
                Chess.com
              </a>
            </span>
          </div>
        </div>
        <EvalGraph review={review} ply={ply} height={at.short ? 68 : 88} onSeek={seek} />
        <Moments
          review={review}
          moment={moment}
          best={shownBest}
          onShowBest={(one) => setShownBest(one.ply)}
          onSelect={(one) => seek(one.ply - 1)}
          verdict={review.verdict}
        />
        <div className="between moves-head">
          <h3>Moves</h3>
          <span className="small">{here.move ? spentText(here.move) : 'Starting position'}</span>
        </div>
        <Moves moves={review.moves} ply={ply} next={moment ? moment.ply : null} onSeek={seek} />
      </div>
      <Actions review={review} ply={ply} fen={here.fen} onSeek={seek} />
    </Workspace>
  );
}

function spentText(move: ReviewMove): string {
  const name = `${Math.ceil(move.ply / 2)}${move.ply % 2 === 1 ? '.' : '...'}${move.san}`;
  return move.spent_s === null ? name : `${name} · ${secondsText(move.spent_s)} spent`;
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

function Moments(props: {
  readonly review: GameReview;
  readonly moment: ReviewMoment | null;
  readonly verdict: string | null;
  readonly best: number | null;
  readonly onShowBest: (moment: ReviewMoment) => void;
  readonly onSelect: (moment: ReviewMoment) => void;
}) {
  const { moments } = props.review;
  const now = props.moment;
  return (
    <div className="moments">
      <div className="between">
        <h3>Key moments</h3>
        <span className="small legend">
          <i className="dot-mine" /> Yours <i className="dot-theirs" /> Theirs
        </span>
      </div>
      <div>
        <div className="moment-chips">
          {moments.map((moment) => (
            <button
              key={moment.ply}
              type="button"
              className={`chip${moment.ply === now?.ply ? ' chip-on' : ''}`}
              aria-current={moment.ply === now?.ply ? 'step' : undefined}
              aria-label={`${moment.move}, ${moment.label}, ${moment.by === 'you' ? 'your move' : 'their move'}`}
              onClick={() => props.onSelect(moment)}
            >
              <i className={moment.by === 'you' ? 'dot-mine' : 'dot-theirs'} />
              {moment.move}
            </button>
          ))}
        </div>
      </div>
      <div className="moment-text">
        {now ? (
          <>
            <h4>{momentPlace(now)}</h4>
            <p>
              {momentText(now, props.review.moves[now.ply - 2]?.eval_cp ?? null)} {now.pattern ? <span className="muted">{now.pattern}.</span> : null}
            </p>
            <div className="moment-row">
              {now.best_move === null ? null : props.best === now.ply ? (
                <p className="best-line grow">
                  <Glyph name="star" size={14} fill />
                  <b>{plyName(now.ply, now.best_move)}</b>
                </p>
              ) : (
                <Btn look="link" icon="eye" onClick={() => props.onShowBest(now)}>
                  Show the best move
                </Btn>
              )}
              {props.review.moves[now.ply - 1]?.puzzles.length ? <Practise review={props.review} ply={now.ply} /> : null}
            </div>
            {props.best === now.ply && lineAfter(now).length > 0 ? (
              <p className="best-rest">
                {lineAfter(now).map((pair, index) => (
                  <span key={index}>{pair} </span>
                ))}
              </p>
            ) : null}
          </>
        ) : (
          <p>{moments.length === 0 ? 'No key moments found.' : (props.verdict ?? 'Choose a moment to see what happened.')}</p>
        )}
      </div>
    </div>
  );
}

/** The puzzle made from this move, as a set of its own. */
function Practise({ review, ply }: { readonly review: GameReview; readonly ply: number }) {
  const practice = usePractice();
  const [making, setMaking] = useState(false);
  const practise = () => {
    setMaking(true);
    api.makeTrainingSet({ game_id: review.id, ply }).then(
      (set) => {
        practice.openSet(set.id, { restart: true });
        navigate({ view: 'solve', set: set.id });
      },
      (error: unknown) => {
        setMaking(false);
        showToast(error instanceof ApiError ? error.message : 'The puzzle could not be opened.', 'error');
      },
    );
  };
  return (
    <Btn look="link" icon="puzzles" busy={making} onClick={practise}>
      Practise it
    </Btn>
  );
}

const MARK = { Inaccuracy: '?!', Mistake: '?', Blunder: '??' } as const;
const GLYPH = { Best: 'star', Excellent: 'thumb', Good: 'check' } as const;

export function LabelMark({ label }: { readonly label: ReviewMove['label'] }) {
  return (
    <small className={`label label-${LABEL_TONE[label]}`}>
      <i aria-hidden>
        {label in GLYPH ? <Glyph name={GLYPH[label as keyof typeof GLYPH]} size={12} fill={label === 'Best'} /> : MARK[label as keyof typeof MARK]}
      </i>
      {label}
    </small>
  );
}

/** `next` is the move being talked about, which has not been played yet on the board. */
function Moves({ moves, ply, next, onSeek }: { readonly moves: readonly ReviewMove[]; readonly ply: number; readonly next: number | null; readonly onSeek: (ply: number) => void }) {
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
              <button key={half} type="button" className={move.ply === next ? 'move-next' : ''} aria-current={on ? 'step' : undefined} onClick={() => onSeek(move.ply)}>
                <b>{move.san}</b>
                <LabelMark label={move.label} />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Actions({ review, ply, fen, onSeek }: { readonly review: GameReview; readonly ply: number; readonly fen: string; readonly onSeek: (ply: number) => void }) {
  const chat = useChat();
  const practice = usePractice();
  const playAt = playPly(review, ply);
  const nextMoment = nextMomentPly(review, ply);

  const ask = () => {
    if (chat.draft.trim()) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    practice.openPosition(fen, review.color);
    chat.setDraft(
      ply === 0
        ? `What should I look for at the start of my game against ${review.opponent}?`
        : `In my game against ${review.opponent}, what should I look for after ${positionName(review, ply)}?`,
    );
    navigate({ view: 'coach' });
    focusComposer();
  };

  return (
    <div className="dock-foot">
      <Btn look="primary" icon="coach" className="full" onClick={ask}>
        Ask the coach about this
      </Btn>
      <Btn disabled={playAt === null} onClick={() => playAt !== null && navigate({ view: 'play', game: review.id, ply: playAt })}>
        Play from here
      </Btn>
      <Btn iconEnd="next" disabled={nextMoment === null} onClick={() => nextMoment !== null && onSeek(nextMoment)}>
        Next key moment
      </Btn>
      <span className="sr-only">
        <Turn fen={fen} />
      </span>
    </div>
  );
}
