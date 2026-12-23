import { api } from '@/api/client';
import { useSite } from '@/api/site';
import type { GameReview } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';
import { usePractice } from '@/features/practice/PracticeProvider';

import { focusComposer } from './focus';
import { plural, plyName, scoreText } from './format';
import { checkForGames, useGame, useGames } from './games';
import { Icon } from './Icon';
import { blunderIdea, gamesToRead, turningIdea, type Idea } from './idea';
import { isGoing, useJobs } from './jobs';
import { useResource } from './resource';
import { gradeOf, whatItCost, type Tried } from './reviewModel';
import { navigate } from './route';
import { usePractise } from './training';
import { Btn, Moves, Say, Skeleton } from './ui';

export interface Start {
  readonly idea: Idea | null;
  readonly review: GameReview | null;
  readonly loading: boolean;
  /** Nothing has been analysed yet. */
  readonly none: boolean;
}

/** The moment to open with. Games are read one after another, because the first nearly always has it. */
export function useStart(on: boolean): Start {
  const page = useGames('all', on ? 0 : null);
  const ids = on && page.data ? gamesToRead(page.data.games) : [];
  const first = useGame(ids[0] ?? null);
  const more = (game: { readonly data: GameReview | null; readonly error: string | null }) => (game.data ? !blunderIdea(game.data) : game.error !== null);
  const second = useGame(ids[0] && more(first) ? (ids[1] ?? null) : null);
  const third = useGame(ids[1] && more(first) && more(second) ? (ids[2] ?? null) : null);
  const read = [first, second, third].slice(0, ids.length);
  for (const { data } of read) {
    const idea = data && blunderIdea(data);
    if (idea) return { idea, review: data, loading: false, none: false };
  }
  const loading = on && (page.data ? read.some((game) => !game.data && !game.error) : !page.error);
  const newest = page.data?.games.find((game) => game.analysed)?.id;
  const review = loading ? null : (read.find((game) => game.data?.id === newest)?.data ?? null);
  return { idea: review && turningIdea(review), review, loading, none: page.data !== null && ids.length === 0 };
}

/** The move played in answer to "What would you play instead?", and what Stockfish makes of it. */
export interface Answer {
  readonly uci: string;
  readonly status: 'checking' | 'judged' | 'failed';
  readonly tried: Tried | null;
  /** Why it could not be judged. */
  readonly problem: string | null;
}

export interface Question {
  readonly start: Start;
  /** The idea's position, or play on from it, is on the board. */
  readonly shown: boolean;
  readonly answer: Answer | null;
  /** Stockfish's own move stands on the board in place of the player's. */
  readonly best: boolean;
  readonly onRetry: () => void;
  readonly onCheckAgain: () => void;
  readonly onShowBest: () => void;
}

/** The dock before the first message: a moment to look at again, what to carry on with, and what to ask. */
export function CoachStart(props: Question) {
  const { idea, loading } = props.start;
  if (loading) {
    return (
      <div className="start">
        <div className="intro" role="status" aria-label="Reading your last games">
          <Skeleton lines={4} width="90%" />
        </div>
      </div>
    );
  }
  return (
    <div className="start">
      <div className="intro">{idea && props.shown ? <Moment {...props} idea={idea} /> : <Opening none={props.start.none} />}</div>
      <CarryOn />
    </div>
  );
}

/** The question about one move, and the verdict on the answer in its place. */
function Moment({ idea, start, answer, best, onRetry, onCheckAgain, onShowBest }: Question & { readonly idea: Idea }) {
  const open = (look: 'primary' | 'outline') => (
    <Btn look={look} icon="square-arrow-out-up-right" onClick={() => navigate({ view: 'review', game: idea.game, ply: idea.ply })}>
      View game review
    </Btn>
  );
  const move = idea.askPly === null ? undefined : start.review?.moves[idea.askPly - 1];
  const gave = move ? whatItCost(move) : null;
  const cost = gave ? (
    <p>
      <Moves>{gave}</Moves>
    </p>
  ) : null;
  const again = (look: 'outline' | 'plain') => (
    <Btn look={look} icon="rotate-ccw" onClick={onRetry}>
      Try again
    </Btn>
  );
  if (best && move) {
    return (
      <>
        <Say title={`${plyName(move.ply, move.best_line[0]?.san ?? move.best ?? '')} was best`} grade="best">
          <p>
            <Moves>{move.best_comment ?? 'Stockfish’s first choice here.'}</Moves>
          </p>
          {cost}
        </Say>
        <div className="row acts">
          {open('primary')}
          {again('plain')}
        </div>
      </>
    );
  }
  if (!answer || !move) {
    return (
      <>
        <Say title={idea.title}>
          <p>
            {idea.said[0]} <strong>{idea.said[1]}</strong> {idea.said[2]}
          </p>
        </Say>
        {/* The question is answered on the board, so until then the way out of it is not the main button. */}
        <div className="row acts">{open(move ? 'outline' : 'primary')}</div>
      </>
    );
  }
  const { tried } = answer;
  if (!tried) {
    const failed = answer.status === 'failed';
    return (
      <>
        <Say title={failed ? 'Your move was not checked' : 'Checking your move'}>
          <p>{failed ? answer.problem : 'Stockfish is looking at it.'}</p>
        </Say>
        <div className="row acts">
          {failed ? <Btn look="primary" icon="rotate-ccw" onClick={onCheckAgain}>Check it again</Btn> : <Btn look="primary" busy>Checking</Btn>}
          {again('plain')}
        </div>
      </>
    );
  }
  const right = tried.label === 'Best';
  return (
    <>
      <Say title={plyName(move.ply, tried.san)} grade={gradeOf(tried)} named score={scoreText(tried.eval_cp)}>
        <p>
          {tried.played ? 'That is the move from the game. ' : ''}
          {tried.level ? <strong>As good as the best move. </strong> : null}
          <Moves>{tried.comment}</Moves>
        </p>
        {right && !tried.played ? cost : null}
      </Say>
      <div className="row acts">
        {open('primary')}
        {right ? null : again('outline')}
        {right || move.best_line.length === 0 ? null : (
          <Btn look="outline" icon="star" onClick={onShowBest}>
            Show the best move
          </Btn>
        )}
      </div>
    </>
  );
}

function Opening({ none }: { readonly none: boolean }) {
  const { hosted } = useSite();
  const refresh = useJobs().find((job) => job.kind === 'refresh');
  const checking = refresh !== undefined && isGoing(refresh);
  if (!none) {
    return (
      <Say title="What should we practise?">
        <p>Ask about a move, or pick something below.</p>
      </Say>
    );
  }
  if (hosted) {
    return (
      <Say title="No games here yet">
        <p>Fetch and analyse them on your computer, then publish them from there.</p>
      </Say>
    );
  }
  return (
    <>
      <Say title="Let’s look at your games">
        <p>{checking ? 'Stockfish is looking at every move of them. You can carry on meanwhile.' : 'None of them is analysed yet. Fetch the last seven days and Stockfish looks at every move.'}</p>
      </Say>
      <div className="row acts">
        <Btn look="primary" icon="refresh-cw" busy={checking} onClick={checkForGames}>
          {checking ? 'Checking' : 'Check for new games'}
        </Btn>
      </div>
    </>
  );
}

/** The mistake that costs the most, the lesson under way, and questions worth asking. Shown together, so none of them moves another. */
function CarryOn() {
  const { profile } = useChat();
  const { sendMessage } = usePractice();
  const progress = useResource('progress', () => api.progress());
  const lessons = useResource('lessons', () => api.lessons());
  const { making, practise } = usePractise();
  if ((!progress.data && !progress.error) || (!lessons.data && !lessons.error)) return null;
  const mistake = progress.data?.mistakes[0];
  const lesson = lessons.data?.find((one) => one.drilled_lines < one.line_count);
  const suggestions = profile?.suggestions ?? [];
  return (
    <>
      {mistake || lesson ? (
        <section className="group">
          <h3>Or carry on with</h3>
          {mistake ? (
            <button type="button" className="carry" disabled={making !== null} aria-busy={making !== null || undefined} aria-label={`Practise: ${mistake.title}`} onClick={() => practise(mistake.pattern)}>
              <Icon name={making === null ? 'puzzle' : 'loader-circle'} className={making === null ? '' : 'spinner'} />
              <span className="grow">
                {mistake.title}
                <small>{`${plural(mistake.count, 'time')} in ${mistake.games} of your last ${plural(progress.data!.analysed_games, 'game')}`}</small>
              </span>
              <span>Practise</span>
            </button>
          ) : null}
          {lesson ? (
            <button
              type="button"
              className="carry"
              aria-label={`${lesson.drilled_lines === 0 ? 'Start' : 'Continue'}: ${lesson.title}`}
              onClick={() => navigate({ view: 'lesson', lesson: lesson.id })}
            >
              <Icon name="book-open" />
              <span className="grow">
                {lesson.title}
                <small>{lesson.drilled_lines === 0 ? plural(lesson.line_count, 'line') : `${lesson.drilled_lines} of ${plural(lesson.line_count, 'line')} drilled`}</small>
              </span>
              <span>{lesson.drilled_lines === 0 ? 'Start' : 'Continue'}</span>
            </button>
          ) : null}
        </section>
      ) : null}
      {suggestions.length > 0 ? (
        <section className="group">
          <h3>Or ask</h3>
          {suggestions.map((suggestion) => (
            // These are about the player, not about the position that happens to be on the board.
            <button
              key={suggestion}
              type="button"
              className="prompt"
              onClick={() => {
                focusComposer();
                sendMessage(suggestion, false);
              }}
            >
              <Icon name="corner-up-right" />
              {suggestion}
            </button>
          ))}
        </section>
      ) : null}
    </>
  );
}
