import { api } from '@/api/client';
import type { GameReview } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';
import { usePractice } from '@/features/practice/PracticeProvider';

import { blunderIdea, gamesToRead, turningIdea, type Idea } from './idea';
import { plural } from './format';
import { checkForGames, useGame, useGames } from './games';
import { isGoing, useJobs } from './jobs';
import { useResource } from './resource';
import { navigate } from './route';
import { usePractise } from './training';
import { Btn, CoachNote, Skeleton } from './ui';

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

/** The dock before the first message: a moment to look at again, what to carry on with, and what to ask. */
export function CoachStart({ start, shown }: { readonly start: Start; readonly shown: boolean }) {
  const { idea, loading, none } = start;
  const refresh = useJobs().find((job) => job.kind === 'refresh');
  const checking = refresh !== undefined && isGoing(refresh);
  if (loading) {
    return (
      <div className="start">
        <CoachNote title="Reading your last games">
          <Skeleton lines={3} width="90%" />
        </CoachNote>
      </div>
    );
  }
  return (
    <div className="start">
      {idea && shown ? (
        <>
          <CoachNote title={idea.title}>
            <p>{idea.text}</p>
          </CoachNote>
          <Btn look="primary" onClick={() => navigate({ view: 'review', game: idea.game, ply: idea.ply })}>
            Open the game here
          </Btn>
        </>
      ) : none ? (
        <>
          <CoachNote title="Let’s look at your games">
            <p>{checking ? 'Stockfish is looking at every move of them. You can carry on meanwhile.' : 'None of them is analysed yet. Fetch the last seven days and Stockfish looks at every move.'}</p>
          </CoachNote>
          <Btn look="primary" busy={checking} onClick={checkForGames}>
            {checking ? 'Checking' : 'Check for new games'}
          </Btn>
        </>
      ) : (
        <CoachNote title="What should we practise?">
          <p>Ask about a move, or pick something below.</p>
        </CoachNote>
      )}
      <CarryOn />
    </div>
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
        <div>
          <h3>Or carry on with</h3>
          {mistake ? (
            <div className="between carry">
              <div>
                <b>{mistake.title}</b>
                <small>{`${plural(mistake.count, 'time')} in ${mistake.games} of your last ${plural(progress.data!.analysed_games, 'game')}`}</small>
              </div>
              <Btn look="link" busy={making !== null} onClick={() => practise(mistake.pattern)} aria-label={`Practise: ${mistake.title}`}>
                Practise
              </Btn>
            </div>
          ) : null}
          {lesson ? (
            <div className="between carry">
              <div>
                <b>{lesson.title}</b>
                <small>{lesson.drilled_lines === 0 ? plural(lesson.line_count, 'line') : `${lesson.drilled_lines} of ${plural(lesson.line_count, 'line')} drilled`}</small>
              </div>
              <Btn look="link" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })} aria-label={`${lesson.drilled_lines === 0 ? 'Start' : 'Continue'}: ${lesson.title}`}>
                {lesson.drilled_lines === 0 ? 'Start' : 'Continue'}
              </Btn>
            </div>
          ) : null}
        </div>
      ) : null}
      {suggestions.length > 0 ? (
        <div className="asks">
          <h3>Or ask</h3>
          {suggestions.map((suggestion) => (
            <Btn key={suggestion} look="link" onClick={() => sendMessage(suggestion)}>
              {suggestion}
            </Btn>
          ))}
        </div>
      ) : null}
    </>
  );
}
