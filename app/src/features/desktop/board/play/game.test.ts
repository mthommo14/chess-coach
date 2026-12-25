/** A game at this board from its first move to its end: the rules of the store, and what is said, asked and kept of it. */
import { setTimeZone } from '@/lib/time';

import { DEFAULT_APPEARANCE } from '../../appearance';
import { howItEnded, conceals, NO_STOCKFISH, stripOf } from '../../store/status';
import { freeBoard, START_FEN, type Board } from '../../store/model';
import { move } from '../../store/moves';
import {
  clockOff,
  clockOn,
  engineMove,
  gameForTwo,
  gameFrom,
  gameId,
  hinted,
  isGame,
  isTimed,
  isToTurn,
  letStand,
  owesMove,
  playAgain,
  playEnding,
  playFen,
  positionBoard,
  resign,
  resultOf,
  takeBack,
  toCheck,
  warn,
  warningOf,
  winnerOf,
} from '../../store/play';
import { clockFor } from './clock';
import { canLookThrough, keepGame, lookedAt, playedGame } from './kept';
import { riskOf } from './risk';
import { beginningOf, saidInGame } from './said';
import { warningOffers, warns } from './warning';
import { againstWhom, boardFor, FIRST_WISHES, isSetUp, readWishes, wishWords } from './wishes';

/** The player's moves and Stockfish's in turn, a second apart. */
function plays(board: Board, moves: string, from = 0): Board {
  return moves.split(' ').reduce((now, uci, index) => {
    const at = from + (index + 1) * 1000;
    return owesMove(now) ? engineMove(now, playFen(now), uci, 3, at) : move(now, uci, at);
  }, board);
}
const against = () => gameFrom('b1', { color: 'white', level: 3 });
const two = (turns = false) => gameForTwo('b1', { turns });
/** The rook goes to a3, where the bishop takes it. */
const loses = () => plays(against(), 'a2a4 e7e5 a1a3');
const warned = () => {
  const board = loses();
  const { fen, uci } = toCheck(board)!;
  return warn(board, playFen(board), riskOf(fen, uci)!);
};
const MATE = 'f2f3 e7e5 g2g4 d8h4';

describe('a word before a piece is lost', () => {
  test('Stockfish waits, and the board shows what can be taken by what', () => {
    const board = warned();
    expect(warningOf(board)).toEqual({ piece: 'r', square: 'a3', by: { piece: 'b', square: 'f8' } });
    expect(owesMove(board)).toBe(false);
    expect(board.clue).toMatchObject({ arrows: [{ from: 'f8', to: 'a3', tone: 'bad' }], squares: ['a3'] });
    expect(stripOf(board).left).toBe('Your rook on a3 can be taken');
    expect(warningOffers(board)?.prompt).toBe('Your rook on a3 can be taken by the bishop on f8. Take it back?');
    expect(warningOffers(board)?.options.map(({ label }) => label)).toEqual(['Take it back', 'Leave it', 'Stop warning me']);
  });

  test('taken back, it is the player\'s move again with nothing left on the board', () => {
    const board = takeBack(warned());
    expect(board.line.moves.map(({ san }) => san)).toEqual(['a4', 'e5']);
    expect([warningOf(board), board.clue, warningOffers(board)]).toEqual([null, null, null]);
  });

  test('left as it is, Stockfish answers, and for a few moves only the queen is worth another', () => {
    const left = letStand(warned());
    expect(owesMove(left)).toBe(true);
    expect(toCheck(left)).toBeNull();
    const soon = plays(left, 'f8a3 b1a3 g8f6 g1f3');
    expect(toCheck(soon)).toMatchObject({ soon: true });
    expect(toCheck(plays(soon, 'b8c6 e2e3 a7a6 d2d3'))).toMatchObject({ soon: false });
  });

  test('after taking back the next move is looked at like any other', () => {
    const board = move(takeBack(warned()), 'a1a3', 0);
    expect(toCheck(board)).toMatchObject({ uci: 'a1a3', soon: false });
    const { fen, uci } = toCheck(board)!;
    expect(warningOf(warn(board, playFen(board), riskOf(fen, uci)!))).toMatchObject({ piece: 'r', square: 'a3' });
  });

  test('one that was left counts for as long as its move stands', () => {
    const later = plays(letStand(warned()), 'f8a3 b1a3 g8f6 g1f3');
    const back = takeBack(later);
    expect(toCheck(move(back, 'e2e3', 0))).toMatchObject({ soon: true });
    const before = takeBack(takeBack(back));
    expect(before.line.moves.map(({ san }) => san)).toEqual(['a4', 'e5']);
    expect(toCheck(move(before, 'e2e3', 0))).toMatchObject({ soon: false });
  });

  test('one that comes late is dropped', () => {
    const board = loses();
    const { fen, uci } = toCheck(board)!;
    const back = takeBack(board);
    expect(warn(back, playFen(board), riskOf(fen, uci)!)).toBe(back);
  });

  test('is for who is new, for who asked, and for nobody who said no', () => {
    const [quiet, asked] = [{ watch: { asked: false, said: [] } }, { watch: { asked: true, said: [] } }];
    expect([warns(DEFAULT_APPEARANCE, 'new', quiet), warns(DEFAULT_APPEARANCE, 'beginner', quiet), warns(DEFAULT_APPEARANCE, 'club', quiet), warns(DEFAULT_APPEARANCE, null, quiet)]).toEqual([true, true, false, false]);
    expect(warns(DEFAULT_APPEARANCE, 'club', asked)).toBe(true);
    expect(warns({ speaksUp: false }, 'new', asked)).toBe(false);
  });
});

describe('a hint', () => {
  test('is the piece first, and where it goes when it is asked for again', () => {
    const board = plays(against(), 'a2a4 h7h6');
    const once = hinted(board, playFen(board), 'e2e4');
    expect(once.clue).toMatchObject({ squares: ['e2'], arrows: [] });
    expect(saidInGame(once)).toBe('Hint: the pawn on e2.');
    const twice = hinted(once, playFen(board), 'e2e4');
    expect(twice.clue).toMatchObject({ squares: ['e2'], arrows: [{ from: 'e2', to: 'e4' }] });
    expect(saidInGame(twice)).toBe('Hint: the pawn on e2 to e4.');
    expect(beginningOf(hinted(against(), START_FEN, 'g1f3'))).toBe('Hint: the knight on g1.');
  });

  test('one that comes after the next move is dropped, and none stays with a new position', () => {
    const board = plays(against(), 'a2a4 h7h6');
    const later = plays(board, 'e2e4');
    expect(hinted(later, playFen(board), 'e2e4')).toBe(later);
    expect(saidInGame(plays(hinted(board, playFen(board), 'e2e4'), 'd2d4 e7e5'))).toBe('Stockfish: pawn e5. Your move.');
  });
});

describe('the clock', () => {
  const timed = () => boardFor('b1', { ...FIRST_WISHES, against: 3, clock: '5' }, 'white', null);
  const left = (board: Board) => (board.subject.kind === 'play' && board.subject.clock ? [board.subject.clock.white, board.subject.clock.black] : null);

  test('stands until the first move, and then each side uses its own time', () => {
    expect(isTimed(timed())).toBe(false);
    expect(clockOn(timed(), 0)).toEqual(timed());
    const begun = clockOn(plays(timed(), 'e2e4'), 1000);
    expect(left(plays(begun, 'e7e5', 3000))).toEqual([300_000, 297_000]);
    expect(left(clockOff(plays(begun, 'e7e5', 3000), 10_000))).toEqual([294_000, 297_000]);
  });

  test('stands while something is laid over the board or waits for a word', () => {
    expect(isTimed(warned())).toBe(false);
    expect(isTimed({ ...plays(timed(), 'e2e4'), show: {} as Board['show'] })).toBe(false);
  });

  test('ends the game when nothing is left, for the other side if it can still win', () => {
    const late = clockOff(clockOn(plays(timed(), 'e2e4 e7e5'), 2000), 400_000);
    expect([playEnding(late), resultOf(late), howItEnded(late)]).toEqual(['time', 'lost', 'Time is up. Stockfish won']);
    expect(owesMove(late) || isGame(late)).toBe(false);
    const bare = boardFor('b1', { ...FIRST_WISHES, against: 3, clock: '5' }, 'black', '8/8/8/8/4k3/8/4p3/4K3 b - - 0 1');
    const kings = clockOff(clockOn(plays(bare, 'e4f3'), 1000), 400_000);
    expect(playEnding(kings)).toBe('time');
    expect(winnerOf(kings)).toBe('black');
    const ours = clockOff(clockOn(plays(bare, 'e4f3 e1d2'), 2000), 400_000);
    // White has only its king, so Black being late is a draw.
    expect([playEnding(ours), resultOf(ours)]).toEqual(['draw', 'drew']);
  });
});

test('a game against a Stockfish that did not start says so', () => {
  const theirs = plays(against(), 'e2e4');
  expect(owesMove(theirs)).toBe(true);
  expect(stripOf(theirs, { down: true }).right).toBe(NO_STOCKFISH);
  // A hint would not come either, so it is said on the player's own move as well.
  expect(stripOf(against(), { down: true }).right).toBe(NO_STOCKFISH);
  expect(NO_STOCKFISH.says).toBe('Stockfish did not start');
  // A board of one's own has the evaluation there, which says it itself.
  expect(stripOf(freeBoard('b1'), { down: true }).right).toBe('engine');
});

test('the evaluation is hidden from the start of a game against Stockfish, as the words over the board say, and not on a board nobody touched', () => {
  expect(stripOf(against())).toMatchObject({ right: { says: 'Evaluation hidden while you play' } });
  expect([conceals(against()), conceals(plays(against(), 'e2e4')), conceals(freeBoard('b1'))]).toEqual([true, true, false]);
});

describe('two people at one board', () => {
  test('both sides move, Stockfish does not, and nothing is said of who is better', () => {
    expect(conceals(two())).toBe(true);
    const board = plays(two(), 'e2e4 e7e5 g1f3');
    expect(board.line.moves.map(({ san, by }) => `${san} ${by}`)).toEqual(['e4 me', 'e5 me', 'Nf3 me']);
    expect([owesMove(board), conceals(board), toCheck(board)]).toEqual([false, true, null]);
    expect(stripOf(board)).toMatchObject({ side: 'black', left: 'Black to move', right: null });
    expect(takeBack(board).line.moves).toHaveLength(2);
  });

  test('the board turns to whoever is to move, where they want that', () => {
    const board = plays(two(true), 'e2e4');
    expect([isToTurn(two(true)), isToTurn(board), isToTurn({ ...board, orientation: 'black' }), isToTurn(plays(two(), 'e2e4'))]).toEqual([false, true, false, false]);
  });

  test('it ends with a winner by colour, and then the evaluation is there', () => {
    const mated = plays(two(), MATE);
    expect([howItEnded(mated), conceals(mated)]).toEqual(['Checkmate. Black won', false]);
    expect(howItEnded(resign(plays(two(), 'e2e4')))).toBe('Black gave up. White won');
    expect(playAgain(mated, 'next')).toMatchObject({ line: { moves: [] }, opponent: null, subject: { people: { turns: false }, game: 'next' } });
  });
});

test('playing again after a game that began on the free board is a game against Stockfish at once', () => {
  const again = playAgain(plays(freeBoard('b'), MATE), 'next');
  expect([isGame(again), again.line.moves.length, again.subject]).toMatchObject([true, 0, { label: 'Against Stockfish', game: 'next' }]);
});

describe('in words', () => {
  test('how a game begins', () => {
    expect(beginningOf(against())).toBe('A game against Stockfish, step 3. You are White. Your move.');
    expect(beginningOf(gameFrom('b', { color: 'black', level: 1 }))).toBe('A game against Stockfish, step 1. You are Black. Stockfish begins.');
    expect(beginningOf(two())).toBe('A game for two people. White to move.');
    expect(beginningOf(plays(against(), 'e2e4'))).toBe('');
  });

  test('what each move was, and whose turn it is', () => {
    const board = plays(against(), 'e2e4 g8f6');
    expect(saidInGame(plays(against(), 'e2e4'))).toBe('You: pawn e4.');
    expect(saidInGame(board)).toBe('Stockfish: knight f6. Your move.');
    expect(saidInGame({ ...board, line: { ...board.line, cursor: 1 } })).toBeNull();
    expect(saidInGame(plays(against(), 'd2d4 e7e6 c2c4 f8b4'))).toBe('Stockfish: bishop b4. You are in check. Your move.');
    expect(saidInGame(plays(against(), 'e2e4 f7f6 d1h5'))).toBe('You: queen h5. Check.');
    expect(saidInGame(plays(against(), MATE))).toBe('Stockfish: queen h4. Checkmate. Stockfish won.');
    expect(saidInGame(plays(two(), 'd2d4 e7e6 c2c4 f8b4'))).toBe('Black: bishop b4. White is in check. White to move.');
    // Not as if the move before had just been played, and each time in other words.
    const four = plays(against(), 'e2e4 e7e5 g1f3 b8c6');
    expect(saidInGame(takeBack(four))).toBe('Taken back. The move before: pawn e5. Your move.');
    expect(beginningOf(takeBack(takeBack(four)))).toBe('Taken back to the beginning. Your move.');
    expect(saidInGame(plays(takeBack(four), 'f1c4 g8f6'))).toBe('Stockfish: knight f6. Your move.');
    expect(beginningOf(playAgain(takeBack(takeBack(four)), 'next'))).toMatch(/^A game against Stockfish/);
    expect(saidInGame(warned())).toBe('You: rook a3. Your rook on a3 can be taken by the bishop on f8. Take it back?');
  });
});

describe('for the server', () => {
  test('the moves of both sides at the step, once Stockfish has answered', () => {
    const board = plays(against(), 'e2e4 e7e5');
    expect(playedGame(board)).toEqual({ fen: START_FEN, color: 'white', level: 3, moves: ['e2e4', 'e7e5'], resigned: false });
    expect(playedGame(resign(board))?.resigned).toBe(true);
    expect(playedGame(plays(gameFrom('b', { color: 'white' }), 'e2e4'))).toBeNull();
    expect(playedGame(plays(two(), 'e2e4 e7e5'))).toBeNull();
    expect([gameId(board), gameId(playAgain(board, 'next')), gameId(gameFrom('b', { id: 'coach-7' }))]).toEqual(['b1', 'next', 'coach-7']);
  });

  test('a game that is over can be looked through, with its result and as none of the player\'s own', () => {
    const at = new Date('2026-12-24T04:00:00Z');
    const lost = plays(against(), MATE);
    expect([canLookThrough(plays(against(), 'e2e4')), canLookThrough(lost)]).toEqual([false, true]);
    expect(lookedAt(lost)).toEqual({ opponent: 'Stockfish, step 3', outcome: 'lost' });
    const kept = keepGame(lost, at);
    expect(kept).toMatchObject({ side: 'white', yours: false, result: '0-1' });
    expect(kept.pgn).toContain('[White "You"]');
    expect(kept.pgn).toContain('[Black "Stockfish, step 3"]');
    expect(kept.pgn).toContain('[Date "2026.12.24"]');
    expect(kept.pgn).toContain('1. f3 e5 2. g4 Qh4# 0-1');
    const given = keepGame(resign(plays(two(), 'e2e4')), at);
    expect(given.pgn).toContain('[Termination "Won by resignation"]');
    expect(given).toMatchObject({ side: 'white', result: '1-0' });
  });

  test('its day is the one it is for the player, whatever the clock of the device says', () => {
    const lost = plays(against(), MATE);
    const dayAt = (at: string) => /\[Date "(.+)"\]/.exec(keepGame(lost, new Date(at)).pgn)![1];
    expect([dayAt('2026-12-23T15:59:00Z'), dayAt('2026-12-23T16:00:00Z')]).toEqual(['2026.12.23', '2026.12.24']);
    setTimeZone('Pacific/Kiritimati');
    expect(dayAt('2026-12-23T10:00:00Z')).toBe('2026.12.24');
    setTimeZone('Pacific/Honolulu');
    expect(dayAt('2026-12-24T09:59:00Z')).toBe('2026.12.23');
    setTimeZone('Australia/Perth');
  });

  test('one from a set-up position says where it began', () => {
    const fen = '8/8/4k3/8/8/4K3/4P3/8 b - - 0 40';
    const over = resign(plays(gameFrom('b', { fen, level: 3 }), 'e6e5'));
    expect(canLookThrough(over)).toBe(true);
    const { pgn } = keepGame(over, new Date('2026-12-24T04:00:00Z'));
    expect(pgn).toContain(`[FEN "${fen}"]`);
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain('40. ... Ke5');
  });
});

describe('what somebody wants of a new game', () => {
  test('any opponent, by how they play and not by a number, and a person here among them', () => {
    expect(againstWhom({ confidence: 'fair' }).map(({ label, detail }) => `${label}: ${detail}`)).toEqual([
      'Near my level: About as good as you',
      'My first games: 1 blunder in 4 moves',
      'Gentle: 1 blunder in 8 moves',
      'Balanced: 1 blunder in 30 moves',
      'Strong: 1 blunder in 100 moves',
      'Full: It gives nothing away',
      'A person here: Two of you at one board',
    ]);
    // Before enough games were looked at, nobody has counted.
    expect(againstWhom({ confidence: null })[0]!.detail).toBe('My best guess for you');
    expect(againstWhom(null)[0]!.detail).toBe('');
  });

  test('is on the board as it was asked for', () => {
    const fen = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';
    expect(boardFor('b', { ...FIRST_WISHES, against: 7 }, 'black', fen)).toMatchObject({ opponent: 7, side: 'black', orientation: 'black', line: { start: fen } });
    expect(boardFor('b', { ...FIRST_WISHES, against: 'person', turns: true, clock: '10' }, 'white', null)).toMatchObject({ opponent: null, subject: { people: { turns: true }, clock: clockFor('10') } });
  });

  test('of two people, whoever sits at the foot of the board has their pieces there, unless it turns with each move', () => {
    const sits = (turns: boolean) => boardFor('b', { ...FIRST_WISHES, against: 'person', turns }, 'black', null).orientation;
    expect([sits(false), sits(true)]).toEqual(['black', 'white']);
  });

  test('is said in one sentence before it begins', () => {
    expect(wishWords(FIRST_WISHES, 'start')).toBe('Against Stockfish near your level, without a clock.');
    expect(wishWords({ ...FIRST_WISHES, against: 3, clock: '5' }, 'here')).toBe('Against a gentle Stockfish, with 5 minutes each, from the position on your board.');
    expect(wishWords({ ...FIRST_WISHES, against: 'person' }, 'own')).toBe('Two of you at one board, without a clock, from the position you set up.');
  });

  test('is the same as last time, and what the browser has wrong falls back alone', () => {
    expect(readWishes({ against: 7, turns: true, clock: '10' })).toEqual({ against: 7, turns: true, clock: '10' });
    expect(readWishes({ against: 'person', turns: 'yes', clock: 'forever' })).toEqual({ against: 'person', turns: false, clock: 'none' });
    expect(readWishes(null)).toEqual(FIRST_WISHES);
  });

  test('begins from a position that was set up for it, and not from the end of the game before', () => {
    const fen = '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1';
    const pawns = gameFrom('b', { fen, color: 'white', level: 1 });
    expect(isSetUp(pawns)).toBe(true);
    expect(isSetUp(positionBoard('b', fen))).toBe(true);
    expect(isSetUp(positionBoard('b', START_FEN))).toBe(false);
    expect(isSetUp(positionBoard('b', fen, { caption: { left: '', right: null, under: '' } }))).toBe(false);
    expect(isSetUp(plays(pawns, 'e2e4 e7e5'))).toBe(false);
  });
});
