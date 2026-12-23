// The one line the coach's column holds before anything is asked: a question about the board, or a fact the server
// already worked out. No model is asked for it. Pure.
import type { GameReview, Lesson } from '@/api/types';

import { startHere } from '../lessonModel';
import { gradeOf, isBad } from '../reviewModel';
import { moveName, shownFen } from '../store/line';
import { colorName, turnOf, type Tab } from '../store/model';
import { sessionOf } from '../store/subjects';
import { firstSentences, plural } from '../format';

function aboutMove(review: GameReview, ply: number): string | null {
  const move = review.moves[ply - 1];
  if (!move || !isBad(gradeOf(move))) return null;
  if (move.by === 'opponent') return 'How can you punish that?';
  // The better move takes on the same square, so the question can say where.
  const best = move.best_line[0];
  const square = best?.uci.slice(2, 4);
  return best?.san.includes('x') && square === move.uci.slice(2, 4) && move.san.includes('x') ? `What else could take on ${square}?` : 'What would you play instead?';
}

function aboutLesson(lesson: Lesson): string {
  const start = startHere(lesson);
  if (!start) return firstSentences(lesson.intro, 1);
  const { leave, move } = start;
  const games = lesson.your_record?.games ?? 0;
  const count = games >= leave.games ? `${leave.games} of ${plural(games, 'game')}` : plural(leave.games, 'game');
  return `You played **${moveName(leave.fen, leave.move.san)}** in ${count}. Try **${moveName(leave.fen, move.san)}** instead.`;
}

export function promptOf(tab: Tab, review: GameReview | null, lesson: Lesson | null): string | null {
  if (tab.trial) return tab.trial.judged ? firstSentences(tab.trial.judged.comment, 1) : (tab.trial.find?.caption ?? null);
  switch (tab.subject.kind) {
    case 'game':
      return review?.analysed ? aboutMove(review, tab.retry ?? tab.line.cursor) : null;
    case 'puzzles':
      return sessionOf(tab)?.puzzle?.phase === 'solving' ? `Find ${colorName(turnOf(shownFen(tab)))}’s best reply.` : null;
    case 'lesson':
      return lesson && !tab.subject.drill ? aboutLesson(lesson) : null;
    case 'play':
      return null;
  }
}
