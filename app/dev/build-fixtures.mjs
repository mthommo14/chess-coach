// Builds dev/fixtures/puzzles.json from the specs below, using chess.js for every
// FEN and SAN so the mock backend serves real, legal chess.
// Run from app/: node dev/build-fixtures.mjs
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Chess } = require('chess.js');

const here = dirname(fileURLToPath(import.meta.url));

function uciMove(chess, uci) {
  const move = chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    ...(uci.length > 4 ? { promotion: uci[4] } : {}),
  });
  return { uci, san: move.san };
}

/** Plays `moves` (UCI) from `start` and returns the resulting position. */
function positionAfter(start, moves) {
  const chess = start === 'startpos' ? new Chess() : new Chess(start);
  for (const uci of moves) uciMove(chess, uci);
  return chess;
}

function sanLine(fen, ucis) {
  const chess = new Chess(fen);
  return ucis.map((uci) => uciMove(chess, uci));
}

function build(spec) {
  const before = positionAfter(spec.start, spec.history ?? []);
  const fenBefore = before.fen();
  const leadIn = uciMove(before, spec.leadIn);
  const fen = before.fen();
  const orientation = before.turn() === 'w' ? 'white' : 'black';
  const solution = sanLine(fen, spec.solution ?? []);
  const acceptable = (spec.acceptable ?? []).map(({ uci, win }) => {
    const [move] = sanLine(fen, [uci]);
    return { ...move, win };
  });
  const played = spec.played
    ? { ...sanLine(fen, [spec.played.uci])[0], loss: spec.played.loss }
    : null;
  let refutation = [];
  if (spec.refutation) {
    const afterPlayed = new Chess(fen);
    uciMove(afterPlayed, spec.played.uci);
    refutation = sanLine(afterPlayed.fen(), spec.refutation);
  }
  return {
    id: spec.id,
    source: spec.source,
    kind: spec.kind,
    flavour: spec.flavour,
    fen,
    orientation,
    lead_in: leadIn,
    fen_before_lead_in: fenBefore,
    solution,
    acceptable,
    played,
    refutation,
    themes: spec.themes,
    rating: spec.rating ?? null,
    opening: spec.opening ?? null,
    phase: spec.phase,
    cluster: spec.cluster ?? null,
    game: spec.game ?? null,
    explanation: spec.explanation,
  };
}

const CLUSTERS = {
  forks: { id: 3, title: 'Missed knight forks' },
  openingTraps: { id: 5, title: 'Early queen and knight traps' },
  hanging: { id: 1, title: 'Loose pieces in the opening' },
};

const specs = [
  {
    // The player (White) missed a royal fork after Black's queen walked to c8.
    id: 'mine:143211223344:21:missed_chance',
    source: 'mine',
    kind: 'tactic',
    flavour: 'missed_chance',
    start: 'r2q1rk1/pp3ppp/3p1n2/3Np3/4P1b1/3P1N2/PPP2PPP/R2Q1RK1 b - - 3 10',
    leadIn: 'd8c8',
    solution: ['d5e7', 'g8h8', 'e7c8'],
    played: { uci: 'c2c3', loss: 0.21 },
    themes: ['fork', 'middlegame', 'short'],
    opening: 'Italian Game',
    phase: 'middlegame',
    cluster: CLUSTERS.forks,
    game: {
      id: '143211223344',
      url: 'https://www.chess.com/game/live/143211223344',
      ended_at: '2026-11-12T10:41:00Z',
      opponent: 'pawnstorm_88',
      opponent_rating: 1150,
      my_color: 'white',
      move_no: 11,
    },
    explanation:
      'Best was Ne7+, forking the king and the queen on c8 and winning the queen for a knight (+6.8). You played c3, which kept the game level (+0.4).',
  },
  {
    // The player (White) grabbed e5 into the Blackburne Shilling trap; solve as Black.
    id: 'mine:151177889900:7:refute_mine',
    source: 'mine',
    kind: 'tactic',
    flavour: 'refute_mine',
    start: 'startpos',
    history: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'c6d4'],
    leadIn: 'f3e5',
    solution: ['d8g5'],
    themes: ['doubleAttack', 'opening', 'oneMove'],
    opening: 'Italian Game: Blackburne Shilling Gambit',
    phase: 'opening',
    cluster: CLUSTERS.openingTraps,
    game: {
      id: '151177889900',
      url: 'https://www.chess.com/game/live/151177889900',
      ended_at: '2026-12-03T09:12:00Z',
      opponent: 'knightowl',
      opponent_rating: 1098,
      my_color: 'white',
      move_no: 4,
    },
    explanation:
      'Qg5 attacks the knight on e5 and the pawn on g2 at once, and White cannot cover both (-2.9 for White). Taking on e5 walked into this double attack.',
  },
  {
    // The position before that mistake: find any safe move for White.
    id: 'mine:151177889900:6:safe_move',
    source: 'mine',
    kind: 'safe_move',
    flavour: 'safe_move',
    start: 'startpos',
    history: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'],
    leadIn: 'c6d4',
    acceptable: [
      { uci: 'f3d4', win: 58 },
      { uci: 'e1g1', win: 56 },
      { uci: 'c2c3', win: 55 },
      { uci: 'b1c3', win: 55 },
      { uci: 'd2d3', win: 54 },
    ],
    played: { uci: 'f3e5', loss: 0.31 },
    refutation: ['d8g5', 'c4f7', 'e8e7', 'e1g1', 'g5e5'],
    themes: ['opening', 'defensiveMove'],
    opening: 'Italian Game: Blackburne Shilling Gambit',
    phase: 'opening',
    cluster: CLUSTERS.openingTraps,
    game: {
      id: '151177889900',
      url: 'https://www.chess.com/game/live/151177889900',
      ended_at: '2026-12-03T09:12:00Z',
      opponent: 'knightowl',
      opponent_rating: 1098,
      my_color: 'white',
      move_no: 4,
    },
    explanation:
      'Any calm developing move keeps a small edge, best was Nxd4 (58%). You played Nxe5, and Qg5 then hits e5 and g2 together (White 27%).',
  },
  {
    // The player (Black) allowed the Caro-Kann smothered mate; solve as White.
    id: 'mine:149900112233:10:refute_mine',
    source: 'mine',
    kind: 'tactic',
    flavour: 'refute_mine',
    start: 'startpos',
    history: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'b8d7', 'd1e2'],
    leadIn: 'g8f6',
    solution: ['e4d6'],
    themes: ['mate', 'mateIn1', 'smotheredMate', 'opening', 'oneMove'],
    opening: 'Caro-Kann Defense: Karpov Variation',
    phase: 'opening',
    cluster: CLUSTERS.hanging,
    game: {
      id: '149900112233',
      url: 'https://www.chess.com/game/live/149900112233',
      ended_at: '2026-11-28T11:05:00Z',
      opponent: 'e4_enjoyer',
      opponent_rating: 1187,
      my_color: 'black',
      move_no: 5,
    },
    explanation:
      'Nd6 is checkmate: the e-pawn is pinned by the queen, so nothing can take the knight, and the king is boxed in by its own pieces.',
  },
  {
    // The position before that blunder: find any safe move for Black.
    id: 'mine:149900112233:9:safe_move',
    source: 'mine',
    kind: 'safe_move',
    flavour: 'safe_move',
    start: 'startpos',
    history: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'b8d7'],
    leadIn: 'd1e2',
    acceptable: [
      { uci: 'd7f6', win: 47 },
      { uci: 'e7e6', win: 45 },
      { uci: 'd8c7', win: 44 },
      { uci: 'd7b6', win: 42 },
    ],
    played: { uci: 'g8f6', loss: 1 },
    refutation: ['e4d6'],
    themes: ['opening', 'defensiveMove'],
    opening: 'Caro-Kann Defense: Karpov Variation',
    phase: 'opening',
    cluster: CLUSTERS.hanging,
    game: {
      id: '149900112233',
      url: 'https://www.chess.com/game/live/149900112233',
      ended_at: '2026-11-28T11:05:00Z',
      opponent: 'e4_enjoyer',
      opponent_rating: 1187,
      my_color: 'black',
      move_no: 5,
    },
    explanation:
      'White threatens Nd6 mate because the queen on e2 pins the e7 pawn. Ndf6 or Nb6 free d7 for the king, and e6 or Qc7 cover d6 (best was Ndf6, 47%). You played Ngf6, which did neither, and Nd6 was mate.',
  },
  {
    // A double check sends the king to the corner; smothered mate follows.
    id: 'lichess:00sHx',
    source: 'lichess',
    kind: 'tactic',
    flavour: 'library',
    start: '4r1k1/pp4pp/1q5N/3Q4/8/8/PP3PPP/6K1 b - - 0 27',
    leadIn: 'g8h8',
    solution: ['d5g8', 'e8g8', 'h6f7'],
    themes: ['mate', 'mateIn2', 'smotheredMate', 'sacrifice', 'middlegame', 'short'],
    rating: 1340,
    phase: 'middlegame',
    explanation:
      'Qg8+ forces the rook to take, and Nf7 is then smothered mate: the king is walled in by its own rook and pawns.',
  },
  {
    // The rook check deflects the blocker, and the pawn promotes with mate.
    id: 'lichess:01K7p',
    source: 'lichess',
    kind: 'tactic',
    flavour: 'library',
    start: '4r2k/1P4pp/8/8/8/8/5PPP/2R3K1 b - - 0 38',
    leadIn: 'e8b8',
    solution: ['c1c8', 'b8c8', 'b7c8q'],
    themes: ['promotion', 'deflection', 'backRankMate', 'mateIn2', 'endgame', 'short'],
    rating: 1215,
    phase: 'endgame',
    explanation:
      'Rc8+ drags the rook off b8, and bxc8=Q is mate on the back rank because g7 and h7 box the king in.',
  },
  {
    // Black to move: the knight check forks king and queen.
    id: 'lichess:02Fq9',
    source: 'lichess',
    kind: 'tactic',
    flavour: 'library',
    start: 'r4rk1/pp3ppp/2p5/4p3/3nP3/3P4/PPP2PPP/R2Q1RK1 w - - 0 15',
    leadIn: 'd1c1',
    solution: ['d4e2', 'g1h1', 'e2c1'],
    themes: ['fork', 'middlegame', 'short'],
    rating: 1102,
    phase: 'middlegame',
    explanation:
      'Ne2+ checks the king and attacks the queen on c1. After Kh1 the knight takes the queen.',
  },
];

const puzzles = specs.map(build);
writeFileSync(join(here, 'fixtures', 'puzzles.json'), `${JSON.stringify(puzzles, null, 2)}\n`);
console.log(`Wrote ${puzzles.length} puzzles.`);
