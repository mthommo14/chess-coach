import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { newBoard, PLAY, START_FEN, type Board, type Show, type Subject } from '../store/model';
import { controlsOf, isMeant, onlyLooks, type Control, type Facts } from './controlTable';

const FACTS: Facts = { phase: null, follows: null, back: null, can: { back: true, on: true }, over: false, graded: false, slips: false, playing: false, gone: false, failed: false, down: false };
const MOVES = [
  { uci: 'e2e4', san: 'e4', by: 'me', fen: '', note: null },
  { uci: 'e7e5', san: 'e5', by: 'engine', fen: '', note: null },
] as const;
const at = (cursor: number, count = 2) => ({ start: '', moves: MOVES.slice(0, count), cursor });
const board = (subject: object, set: Partial<Board> = {}) => newBoard('b', subject as Subject, set);

const name = ({ label, look, off }: Control) => `${label}${look === 'ink' ? ' (ink)' : ''}${off ? ' (off)' : ''}`;
const row = (one: Board, facts: Partial<Facts> = {}) => {
  const { left, right } = controlsOf(one, { ...FACTS, ...facts });
  return `${left.map(name).join(', ')} | ${right.map(name).join(', ')}`;
};
const steps = (main: string) => `To the start, Back one move, ${main ? `${main}, ` : ''}On one move, To the end`;

describe('a lesson on the board', () => {
  const walk = board({ kind: 'walk' });
  test('the coach is showing', () => expect(row(walk, { phase: 'showing' })).toBe(`${steps('Pause')} | Let me play`));
  test.each(['paused', 'answered', 'waiting'] as const)('%s', (phase) => expect(row(walk, { phase })).toBe(`${steps('Go on')} | `));
  test('it waits for a move', () => expect(row(walk, { phase: 'asking' })).toBe('Hint, Show me | '));
  test('nothing changes its place while the move is looked at', () => expect(row(walk, { phase: 'looking' })).toBe('Hint (off), Show me (off) | '));
  test('past the moves on the board there is another step', () =>
    expect(row(walk, { phase: 'waiting', can: { back: true, on: true, start: true, end: false } })).toBe('To the start, Back one move, Go on, On one move, To the end (off) | '));
  test('done: there is what comes after it, and nothing to go on with', () => {
    expect(row(walk, { phase: 'done', follows: 'Next lesson' })).toBe(`${steps('')} | Next lesson (ink)`);
    expect(row(walk, { phase: 'done' })).toBe(`${steps('')} | `);
  });
  test('while it goes on, what the coach offers stands only over the text box', () =>
    expect(row(walk, { phase: 'waiting', follows: 'Next lesson' })).toBe(`${steps('Go on')} | `));
});

describe('what is laid over a board', () => {
  const trial = { line: at(1, 1), before: null, retryOf: null, judged: null, find: null, lead: 0 };
  const show = (set: Partial<Show>) => ({ steps: [{}, {}], at: 0, playing: false, ...set }) as unknown as Show;
  test('trying moves', () => expect(row(board({ kind: 'game' }, { trial } as Partial<Board>), { back: 'Back to the game' })).toBe(`${steps('')} | Back to the game (ink)`));
  test('a line that plays can be paused', () => expect(row(board({ kind: 'puzzles' }, { show: show({ playing: true }) }), { back: 'Back to the puzzle' })).toBe(`${steps('Pause')} | Back to the puzzle (ink)`));
  test('and goes on until its end', () => {
    expect(row(board({ kind: 'walk' }, { show: show({ at: 1 }) }), { back: 'Back to the lesson' })).toBe(`${steps('Go on')} | Back to the lesson (ink)`);
    expect(row(board({ kind: 'walk' }, { show: show({ at: 2 }) }), { back: 'Back to the lesson' })).toBe(`${steps('Go on (off)')} | Back to the lesson (ink)`);
  });
  test('a position without moves has nothing to play', () => expect(row(board({ kind: 'game' }, { show: show({ steps: [] }) }), { back: 'Back to the game' })).toBe(`${steps('')} | Back to the game (ink)`));
  test('a move of the game that is tried again', () => expect(row(board({ kind: 'game' }, { retry: 12 }), { back: 'Back to the game' })).toBe('Hint, Show me | Back to the game (ink)'));
  test('and the same on a page that shows it, where there is nothing to go back to', () => expect(row(board({ kind: 'game' }, { retry: 12 }))).toBe('Hint, Show me | '));
});

describe('a game', () => {
  const game = board({ kind: 'game', ready: true }, { line: at(1) });
  test('on a mistake of the player it can be tried again or played out, and on every other move the buttons keep their places', () => {
    expect(row(game, { graded: true, slips: true })).toBe(`${steps('Play')} | Try it again, Play it out`);
    expect(row(game, { slips: true })).toBe(`${steps('Play')} | Try it again (off), Play it out (off)`);
  });
  test('without a mistake there is nothing to try again', () => expect(row(game)).toBe(`${steps('Play')} | `));
  test('without moves there is nothing to play', () => expect(row(board({ kind: 'game' }), { can: { back: false, on: false } })).toContain('Play (off)'));
  test('while its moves are played', () => expect(row(game, { playing: true })).toBe(`${steps('Pause')} | `));
  test('at the ends the steps stay where they are', () => {
    expect(row(game, { can: { back: false, on: true } })).toBe('To the start (off), Back one move (off), Play, On one move, To the end | ');
    expect(row(game, { can: { back: true, on: false } })).toBe('To the start, Back one move, Play, On one move (off), To the end (off) | ');
  });
});

describe('what the server no longer has', () => {
  test('leads on to more of the same', () => {
    expect(row(board({ kind: 'puzzles', session: null }), { gone: true })).toBe(' | Other puzzles (ink)');
    expect(row(board({ kind: 'game', ready: false }), { gone: true })).toBe(' | Other games (ink)');
    expect(row(board({ kind: 'walk' }), { gone: true, phase: 'asking' })).toBe(' | Other lessons (ink)');
  });
  test('and the moves that are here can still be gone through', () => expect(row(board({ kind: 'lesson', drill: null }, { line: at(1) }), { gone: true })).toBe(`${steps('')} | Other lessons (ink)`));
  test('but first out of what is laid over it', () => expect(row(board({ kind: 'walk' }, { show: { steps: [] } as unknown as Show }), { gone: true, back: 'Back to the lesson' })).toBe(`${steps('')} | Back to the lesson (ink)`));
});

test('what could not be read can be asked for again, and nothing else', () => {
  expect(row(board({ kind: 'game', ready: false }), { failed: true })).toBe('Try again | ');
  expect(row(board({ kind: 'puzzles', session: null }), { failed: true })).toBe('Try again | ');
  expect(row(board({ kind: 'walk' }), { failed: true, phase: 'loading' })).toBe('Try again | ');
});

test('the second of two quick presses is not for the button that has come in its place', () => {
  expect(isMeant('next', 1)).toBe(true);
  expect(isMeant('hint', 2)).toBe(false);
  expect(isMeant('skip', 2)).toBe(false);
  // The keyboard has no clicks to count.
  expect(isMeant('hint', 0)).toBe(true);
  expect(isMeant('takeBack', 3)).toBe(true);
});

describe('a puzzle', () => {
  const puzzle = (phase: string | null, index = 0, progress: object = EMPTY_PROGRESS) => board({ kind: 'puzzles', session: { set: { puzzles: [{ id: 'a' }, { id: 'b' }] }, index, progress, puzzle: phase && { phase } } });
  test.each(['intro', 'solving', 'replying'])('%s', (phase) => expect(row(puzzle(phase))).toBe('Back one move, Hint, Show me | Skip'));
  test.each(['weighing', 'refuted'])('nothing changes its place while a move is looked at, or goes back: %s', (phase) => expect(row(puzzle(phase))).toBe('Back one move, Hint (off), Show me (off) | Skip (off)'));
  test('after a good move it can be played on, or the better one looked for', () => {
    expect(row(puzzle('choosing'))).toBe('Back one move, Find the better one, Keep playing (ink) | ');
    const stalemate = { start: '7k/5Q2/6K1/8/8/8/8/8 b - - 1 1', moves: [], cursor: 0 };
    expect(row({ ...puzzle('choosing'), line: stalemate })).toBe('Back one move, Find the better one, Leave it at that (ink) | ');
  });
  test('while the answer plays there is a way on and a pause, and the way on stays where it is after it', () => {
    expect(row(puzzle('revealing'))).toBe('Next puzzle (ink) | Pause');
    expect(row(puzzle('revealing', 1))).toBe('See how it went (ink) | Pause');
  });
  test.each(['solved', 'good', 'failed', 'skipped'])('%s', (phase) => expect(row(puzzle(phase))).toBe('Back one move, Next puzzle (ink) | Try it again'));
  test('the last one leads to the count', () => expect(row(puzzle('solved', 1))).toBe('Back one move, See how it went (ink) | Try it again'));
  test('and from the last one it goes on to those that were passed over, until none is left', () => {
    const [left, none] = [{ picked: true, results: {} }, { picked: true, results: { a: {} } }];
    expect(row(puzzle('revealing', 1, left))).toBe('Next puzzle (ink) | Pause');
    expect(row(puzzle('solved', 1, { picked: true, results: { b: {} } }))).toBe('Back one move, Next puzzle (ink) | Try it again');
    // The one on the board gets its result only when its answer has been played.
    expect(row(puzzle('revealing', 1, none))).toBe('See how it went (ink) | Pause');
    expect(row(puzzle('solved', 1, { picked: true, results: { a: {}, b: {} } }))).toBe('Back one move, See how it went (ink) | Try it again');
  });
  test('one by itself has none after it', () => {
    const single = (phase: string) => board({ kind: 'puzzles', session: { set: { puzzles: [{}] }, index: 0, progress: EMPTY_PROGRESS, puzzle: { phase } } });
    expect(row(single('solving'))).toBe('Back one move, Hint, Show me | ');
    expect(row(single('revealing'))).toBe('Pause | ');
    expect(row(single('solved'))).toBe('Back one move, Try it again | ');
    expect(row(single('solved'), { follows: 'Next step: Pins' })).toBe('Back one move, Try it again | Next step: Pins (ink)');
  });
  test('practice without an end always has a next one', () => {
    const endless = (phase: string | null) => board({ kind: 'puzzles', session: { set: { puzzles: [{}], endless: true }, index: 0, progress: EMPTY_PROGRESS, puzzle: phase && { phase } } });
    expect(row(endless('solving'))).toBe('Back one move, Hint, Show me | Skip');
    expect(row(endless('solved'))).toBe('Back one move, Next puzzle (ink) | Try it again');
    expect(row(endless(null))).toBe('Next puzzle (ink) | ');
  });
  test('at an earlier move there are the steps, and the way back to the question or on from it', () => {
    const earlier = (phase: string) => ({ ...puzzle(phase), line: at(1) });
    expect(row(earlier('solving'))).toBe(`${steps('')} | Back to the puzzle (ink)`);
    expect(row(earlier('solved'))).toBe(`${steps('')}, Next puzzle (ink) | Try it again`);
  });
  test('before anything was played there is no step back', () => expect(row(puzzle('intro'), { can: { back: false, on: false } })).toBe('Back one move (off), Hint, Show me | Skip'));
  test('once the set is over the light button leads on, and the same puzzles again are the small one beside it', () => {
    expect(row(puzzle(null, 2), { follows: 'Next step: Pins' })).toBe(' | Once more, Next step: Pins (ink)');
    // Not known yet: nothing is there to be pressed that says something else a moment later.
    expect(row(puzzle(null, 2), { follows: undefined })).toBe(' | Once more');
  });
  test('the set is over, or not here yet', () => {
    expect(row(puzzle(null, 2))).toBe('Once more (ink) | ');
    expect(row(board({ kind: 'puzzles', session: null, waits: null }))).toBe(' | ');
  });
});

describe('at one board', () => {
  const risk = { piece: 'r', square: 'a3', by: { piece: 'b', square: 'f8' } };
  test('two people get no hint, and can take back and give up', () =>
    expect(row(board({ ...PLAY, people: { turns: true } }, { opponent: null, line: at(2) }), { playing: true })).toBe('Take back | Resign'));
  test('there is no hint while the player is asked whether to take a move back', () =>
    expect(row(board({ ...PLAY, warning: risk }, { line: at(1, 1) }), { playing: true })).toBe('Hint (off), Take back | Resign'));
});

describe('against Stockfish', () => {
  test('while it goes on', () => expect(row(board(PLAY, { line: at(2) }))).toBe('Hint, Take back | Resign'));
  test('before the first move there is nothing to take back or to resign', () => {
    expect(row(board(PLAY))).toBe('Hint | ');
    expect(row(board({ ...PLAY, people: { turns: true } }, { opponent: null }))).toBe(' | ');
  });
  test('without Stockfish nobody gives a hint', () => {
    expect(row(board(PLAY, { line: at(2) }), { down: true })).toBe('Hint (off), Take back | Resign');
    expect(row(board(PLAY), { down: true })).toBe('Hint (off) | ');
  });
  test('looking back', () => expect(row(board(PLAY, { line: at(1) }))).toBe(`${steps('')} | Go to now`));
  test('over', () => expect(row(board(PLAY, { line: at(2) }), { over: true })).toBe('Again (ink) | Go through it, Other colour'));
  test('and between two people nobody has a colour to change', () =>
    expect(row(board({ ...PLAY, people: { turns: false } }, { line: at(2), opponent: null }), { over: true })).toBe('Again (ink) | Go through it'));
  test('and gone through', () => expect(row(board(PLAY, { line: at(0) }), { over: true })).toBe(`${steps('')} | Again (ink)`));
  test('alone on a board, both sides move', () => {
    expect(row(board(PLAY, { line: at(2), opponent: null } as unknown as Partial<Board>))).toBe(`${steps('')} | Take back`);
    expect(row(board(PLAY, { opponent: null } as unknown as Partial<Board>))).toBe(`${steps('')} | Take back (off)`);
  });
  test('only the newest of the player\'s own moves can be taken back, and none of a game that was pasted', () => {
    const pasted = { start: '', moves: MOVES.map((move) => ({ ...move, by: 'engine' as const })), cursor: 2 };
    for (const line of [at(1), pasted]) expect(row(board(PLAY, { line, opponent: null } as unknown as Partial<Board>))).toBe(`${steps('')} | Take back (off)`);
  });
});

describe('a game that goes on from a puzzle', () => {
  const on = (index: number, count: number, cursor = 2) => board({ ...PLAY, after: { kind: 'puzzles', session: { set: { puzzles: Array(count).fill({}) }, index, progress: EMPTY_PROGRESS, puzzle: { phase: 'good' } } } }, { line: at(cursor) });
  test('has the way to the next puzzle at hand, in place of giving up', () => {
    expect(row(on(0, 2))).toBe('Hint, Take back | Next puzzle');
    expect(row(on(1, 2))).toBe('Hint, Take back | See how it went');
    expect(row({ ...on(0, 2), line: at(0, 0) })).toBe('Hint | Next puzzle');
    expect(row(on(0, 2, 1))).toBe(`${steps('')} | Go to now`);
  });
  test('and leads on there when it is over', () => {
    expect(row(on(0, 2), { over: true })).toBe('Again, Next puzzle (ink) | Go through it');
    expect(row(on(0, 2, 1), { over: true })).toBe(`${steps('')} | Next puzzle (ink)`);
  });
  test('after a puzzle by itself it is a game like any other', () => {
    expect(row(on(0, 1))).toBe('Hint, Take back | Resign');
    expect(row(on(0, 1), { over: true })).toBe('Again (ink) | Go through it, Other colour');
  });
});

describe('a game between AIs', () => {
  const ai = (status: string | null, cursor = 2, mine: string | null = null) => board({ kind: 'ai', status, mine }, { line: { start: START_FEN, moves: MOVES.map((move) => ({ ...move, fen: START_FEN })), cursor } });
  test('at its newest move', () => expect(row(ai('playing'))).toBe(`${steps('Pause the game')} | Take a side`));
  test('looking back does not pause it', () => expect(row(ai('playing', 1))).toBe(`${steps('Pause the game')} | Go to now`));
  test('paused', () => expect(row(ai('paused'))).toBe(`${steps('Go on with the game')} | Take a side`));
  test('over: it is played through like any game', () => expect(row(ai('done', 1))).toBe(`${steps('Play')} | Take a side`));
  test('who plays in it has a side, and can end it', () => {
    expect(row(ai('your_move', 2, 'white'))).toBe(`${steps('Pause the game (off)')} | End it`);
    expect(row(ai('playing', 2, 'white'))).toBe(`${steps('Pause the game')} | End it`);
    expect(row(ai('done', 1, 'white'))).toBe(`${steps('Play')} | Take a side`);
  });
  test('nobody takes a side in a position that is over', () => {
    const mate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const line = { ...at(2), moves: [MOVES[0], { ...MOVES[1], fen: mate }] };
    expect(row(board({ kind: 'ai', status: 'done', mine: null }, { line }))).toBe(`${steps('Play')} | Take a side (off)`);
  });
});

test('a line of an opening, and a board of a note', () => {
  const drill = (played: number) => board({ kind: 'lesson', drill: { line: { moves: [{}, {}] }, at: played } });
  expect(row(board({ kind: 'lesson', drill: null }))).toBe(`${steps('')} | `);
  expect(row(drill(1))).toBe('Hint, Show me | ');
  expect(row(drill(2))).toBe('Once more (ink) | ');
  expect(row(board({ kind: 'note', answer: { uci: 'e5d6', san: 'exd6' } }))).toBe('Hint, Show me | ');
  expect(row(board({ kind: 'note', answer: null }, { line: at(1) }))).toBe(`${steps('')} | `);
  // A position alone has nothing to go through.
  expect(row(board({ kind: 'note', answer: null }))).toBe(' | ');
});

test('beside a page the moves can be gone through, and nothing is begun, skipped or helped with', () => {
  const beside = (one: Board, facts: Partial<Facts> = {}) => {
    const { left, right } = onlyLooks(one, controlsOf(one, { ...FACTS, ...facts }));
    return `${left.map(name).join(', ')} | ${right.map(name).join(', ')}`;
  };
  expect(beside(board({ kind: 'puzzles', session: { set: { endless: false, puzzles: [{}, {}] }, index: 0, progress: EMPTY_PROGRESS, puzzle: { phase: 'intro' } } }))).toBe(' | ');
  expect(beside(board({ kind: 'game' }, { retry: 12 }))).toBe(' | ');
  expect(beside(board(PLAY, { opponent: 'near' } as Partial<Board>))).toBe(' | ');
  expect(beside(board({ kind: 'game', ready: true }, { line: at(1) }), { graded: true, slips: true })).toBe(`${steps('Play')} | `);
  const line = { start: START_FEN, moves: [], cursor: 0 };
  expect(beside(board({ kind: 'ai', status: 'done' }, { line }))).toBe(`${steps('Play (off)')} | `);
  expect(beside(board({ kind: 'ai', status: 'playing' }, { line }))).toBe(`${steps('')} | `);
  expect(beside(board({ kind: 'walk' }), { phase: 'waiting' })).toBe(`${steps('')} | `);
  // A note asks for a move on its page itself.
  expect(beside(board({ kind: 'note', answer: { uci: 'e5d6', san: 'exd6' } }))).toBe('Hint, Show me | ');
});

test('there is never more than one ink button', () => {
  const all = [
    controlsOf(board(PLAY), { ...FACTS, over: true }),
    controlsOf(board({ kind: 'game' }), { ...FACTS, back: 'Back to the game', graded: true, slips: true }),
  ];
  for (const { left, right } of all) expect([...left, ...right].filter((one) => one.look === 'ink')).toHaveLength(1);
});
