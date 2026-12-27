import { freeBoard, type Board } from '../../store/model';
import { engineMove, playFen, playMove, resign } from '../../store/play';
import { LEVEL_NAME } from './levels';
import { back, named, newVisit, noteOf, PLAYED, questionOf, startsFor, stepsBack, typedAnswer, wayOf, without, YOURS } from './visit';

const fresh = freeBoard('b', { opponent: 1 });
const moved = playMove(fresh, 'e2e4', 0);
const answered = engineMove(moved, playFen(moved), 'g8f6', 1);
/** On a computer of their own, where a name is asked for, and on the hosted copy. */
const HOME = newVisit(true);
const HOSTED = newVisit(false);

describe('an answer that is typed', () => {
  const labels = PLAYED.map(({ level }) => LEVEL_NAME[level]);

  it('is known by its number and by its words', () => {
    expect(typedAnswer(labels, '3')).toBe(2);
    expect(typedAnswer(labels, ' club LEVEL. ')).toBe(1);
  });

  it('is none of them when it says something else', () => {
    expect(typedAnswer(labels, '5')).toBeNull();
    expect(typedAnswer(labels, 'How does a knight move?')).toBeNull();
    expect(typedAnswer(labels, '')).toBeNull();
  });
});

describe('the questions of a first visit', () => {
  it('begins with four answers, and with three once a piece was moved', () => {
    expect(startsFor(fresh).map(({ way }) => way)).toEqual(['learn', 'rules', 'account', 'play']);
    expect(questionOf(HOME, fresh).lead).toBe('Hello. I am your chess coach.');
    expect(startsFor(moved).map(({ label }) => label)).toEqual(['Yes, play on', 'Teach me from the beginning', 'Look at my games']);
    expect(questionOf(HOME, moved).lead).toBe('You have started. Shall we play on?');
  });

  it('asks who has never played for a name only, and who knows the rules how well they play', () => {
    const learn = wayOf(HOME, 'learn')!;
    expect(learn.step).toBe('name');
    expect(named(learn)).toBeNull();
    const rules = named(wayOf(HOME, 'rules')!)!;
    expect(rules.step).toBe('level');
    expect(questionOf(rules, fresh).lead).toBe('How well do you play?');
    expect(PLAYED.map(({ level }) => level)).toEqual(['beginner', 'club', 'strong', 'master']);
  });

  it('asks for no name on the hosted copy', () => {
    expect(wayOf(HOSTED, 'learn')).toBeNull();
    expect(wayOf(HOSTED, 'rules')?.step).toBe('level');
  });

  it('has a way back from every step, and keeps what was typed', () => {
    const rules = named({ ...wayOf(HOME, 'rules')!, name: 'Alex' })!;
    expect(back(rules)).toMatchObject({ step: 'name', name: 'Alex' });
    expect(back(back(rules)!)?.step).toBe('start');
    expect(stepsBack(rules)).toBe(2);
    expect(back(HOME)).toBeNull();
    expect(back(wayOf(HOSTED, 'rules')!)?.step).toBe('start');
  });

  it('goes on without an account that could not be linked, and asks for no name then', () => {
    const sought = { site: 'chess.com', username: 'example_player', why: 'away' } as const;
    const level = without(HOME, sought);
    expect(level).toMatchObject({ step: 'level', sought });
    expect(back(level)?.step).toBe('start');
    // Another answer after all leaves it behind.
    expect(wayOf(back(level)!, 'rules')?.sought).toBeNull();
  });
});

describe('the line under the board', () => {
  const checkmated = ['f2f3', 'e7e5', 'g2g4', 'd8h4'].reduce<Board>((board, uci, index) => (index % 2 === 0 ? playMove(board, uci, 0) : engineMove(board, playFen(board), uci, 1)), fresh);

  it('invites, says who thinks, and says the answer in words', () => {
    expect(noteOf(fresh)).toBe(YOURS);
    expect(noteOf(moved)).toBe('Black is thinking.');
    expect(noteOf(answered)).toBe('Black played knight f6. Your move.');
  });

  it('says how a game that is already over came out', () => {
    expect(noteOf(checkmated)).toBe('Checkmate. Black won.');
    expect(noteOf(resign(answered))).toBe('Black won.');
  });
});
