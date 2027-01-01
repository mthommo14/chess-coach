// A mock of the Chess Coach backend (docs/api.md) for building and testing the app.
//
//   node dev/mock-api.mjs [--port 8010] [--hosted | --empty] [--pace 1] [--web FOLDER] [--behind URL]
//
// --hosted   is the hosted copy: signing in with a code, an account, and the fetching of its games (mock-accounts.mjs,
//            which says what to type for each thing that can go wrong).
// --empty    is a computer of one's own on which nobody has been set up yet, with the same.
// --pace     is how fast games are fetched and looked at there. 0.1 is ten times as fast as it really goes.
// --web      serves a build of the app at the same address, marked as hosted like the real one.
// --behind   sends everything that is not answered here on to a real engine, such as one of the verify skill with --empty.
//
// Listens on 127.0.0.1:8010 by default (MOCK_API_PORT or --port to change it). Requires
// `Authorization: Bearer <token>` on every /api route except /api/health when
// CHESS_COACH_TOKEN is set, like the real backend. State lives in memory.
//
// Chat behaviour, chosen from the message and the board sent with it:
// - an answer to a find-the-move (`board.answer`): says whether it was right;
// - asks for a position to solve ("solve", "find"): sends a `find_move` board event;
// - asks to be shown something ("show", "line"): sends a `line` board event;
// - "what about" or "instead" with moves on the board: talks about his last move;
// - a puzzle on the board and "why" or "wrong": explains that puzzle;
// - asks for puzzles: streams a reply with tool calls and creates a puzzle set;
// - contains the word "fail": streams a little, then sends an `error` event;
// - anything else: a short Markdown reply.
// A board with an illegal position or move gets 400, as from the real backend.
// Text streams in small chunks with delays, with `: ping` comments every 2 seconds.

import { Buffer } from 'node:buffer';
import { Chess } from 'chess.js';
import { readFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAccounts } from './mock-accounts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PUZZLES = JSON.parse(readFileSync(join(here, 'fixtures', 'puzzles.json'), 'utf8'));
const PUZZLE_BY_ID = new Map(PUZZLES.map((puzzle) => [puzzle.id, puzzle]));

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const PORT = Number(argValue('--port') ?? process.env.MOCK_API_PORT ?? 8010);
const HOST = '127.0.0.1';
const TOKEN = process.env.CHESS_COACH_TOKEN || null;
const PING_MS = 2000;
const HOSTED = process.argv.includes('--hosted');
const WEB = argValue('--web') ?? null;
const BEHIND = argValue('--behind') ?? null;
/** Every answer says that it is from here. One that does not is from something in between, and the server is away. */
const BUILD = { 'x-chess-build': 'mock' };
const accounts = HOSTED || process.argv.includes('--empty') ? createAccounts({ hosted: HOSTED, pace: Number(argValue('--pace') ?? 1) }) : null;

// ---------------------------------------------------------------------------
// Fixtures

const CLUSTERS = [
  {
    id: 3,
    title: 'Missed knight forks',
    summary: 'Your opponent leaves the king and a big piece a knight jump apart, and you play a quiet move.',
    advice: 'Before each move, look at every square your knights can reach with check.',
    events: 61,
    games: 38,
    share_of_loss: 0.21,
    top_features: [
      { feature: 'best_move_is_check', share: 0.74, lift: 2.6 },
      { feature: 'best_move_by_knight', share: 0.81, lift: 3.1 },
    ],
    puzzle_count: 44,
  },
  {
    id: 5,
    title: 'Early queen and knight traps',
    summary: 'In the first ten moves you grab material that is poisoned, or miss the trap your opponent walks into.',
    advice: 'In the opening, ask what your opponent wants before taking anything.',
    events: 37,
    games: 31,
    share_of_loss: 0.16,
    top_features: [{ feature: 'phase_opening', share: 0.95, lift: 3.4 }],
    puzzle_count: 29,
  },
  {
    id: 1,
    title: 'Loose pieces in the opening',
    summary: 'A natural developing move leaves a piece or a square undefended.',
    advice: 'Check what each developing move stops defending.',
    events: 45,
    games: 40,
    share_of_loss: 0.12,
    top_features: [{ feature: 'piece_left_hanging', share: 0.66, lift: 2.2 }],
    puzzle_count: 35,
  },
];

const SET_RECIPES = {
  default: {
    title: 'Forks, traps and mates from your games',
    rationale:
      'Your biggest cluster is missed knight forks, so this set starts with 2 forks, then 3 opening traps from your own games, then 3 library mates and promotions at your level.',
    ids: [
      'mine:143211223344:21:missed_chance',
      'lichess:02Fq9',
      'mine:151177889900:6:safe_move',
      'mine:151177889900:7:refute_mine',
      'mine:149900112233:9:safe_move',
      'lichess:00sHx',
      'mine:149900112233:10:refute_mine',
      'lichess:01K7p',
    ],
  },
  caro: {
    title: 'Your Caro-Kann mistakes',
    rationale:
      'These come from your Caro-Kann games, where the Karpov line with an early Qe2 has cost you twice. One library mate is added to finish on a win.',
    ids: ['mine:149900112233:9:safe_move', 'mine:149900112233:10:refute_mine', 'lichess:00sHx'],
  },
};

function newSetId() {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let id = 'set_';
  for (let i = 0; i < 10; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return id;
}

/** id -> { summary fields, puzzles: id[] } */
const sets = new Map();
/** set id -> Map(puzzle id -> latest attempt) */
const attemptsBySet = new Map();

function addSet({ id = newSetId(), title, rationale, ids, createdAt = new Date() }) {
  sets.set(id, { id, title, rationale, created_at: createdAt.toISOString().replace(/\.\d{3}Z$/, 'Z'), ids });
  attemptsBySet.set(id, new Map());
  return id;
}

function summary(set) {
  const attempts = [...(attemptsBySet.get(set.id)?.values() ?? [])];
  return {
    id: set.id,
    title: set.title,
    rationale: set.rationale,
    created_at: set.created_at,
    count: set.ids.length,
    attempted: attempts.length,
    solved_first_try: attempts.filter((attempt) => attempt.first_try).length,
  };
}

// One set already exists, half done, so the list has history from the start.
{
  const id = addSet({
    id: 'set_01JFZ3M0XK',
    title: 'Opening traps you walked into',
    rationale:
      'Your second biggest cluster is early traps, so these are the positions from your own games where a grab or a natural move lost on the spot.',
    ids: [
      'mine:151177889900:6:safe_move',
      'mine:151177889900:7:refute_mine',
      'mine:149900112233:9:safe_move',
      'mine:149900112233:10:refute_mine',
    ],
    createdAt: new Date('2026-12-18T09:30:00Z'),
  });
  const attempts = attemptsBySet.get(id);
  attempts.set('mine:151177889900:6:safe_move', { first_try: true, result: 'solved' });
  attempts.set('mine:151177889900:7:refute_mine', { first_try: false, result: 'solved' });
}

// ---------------------------------------------------------------------------
// HTTP helpers

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { ...BUILD, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function readJson(req) {
  // It has been read already where somebody signs in.
  if (req.body) return req.body;
  const text = (await readBody(req)).toString('utf8');
  return text ? JSON.parse(text) : {};
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Chat

/** session id -> { running: boolean, interrupted: boolean } */
const sessions = new Map();

function newSessionId() {
  return `ses_${Math.random().toString(36).slice(2, 12)}`;
}

/** Splits text into small pieces, as a model streams it. Never splits inside a surrogate pair. */
function chunksOf(text) {
  const characters = Array.from(text);
  const pieces = [];
  let index = 0;
  while (index < characters.length) {
    const size = 2 + Math.floor(Math.random() * 9);
    pieces.push(characters.slice(index, index + size).join(''));
    index += size;
  }
  return pieces;
}

function puzzleReplyScript(message) {
  const recipe = /caro/i.test(message) ? SET_RECIPES.caro : SET_RECIPES.default;
  return [
    { text: 'Missed forks cost you the most, so the set starts there.\n\n' },
    { tool: { name: 'get_profile', label: 'Reading your error clusters', summary: '3 clusters, forks are the biggest', ms: 900 } },
    { text: 'Your biggest leak is **missed knight forks** (21% of the points you lose), then **opening traps** (16%).\n\n' },
    { tool: { name: 'search_my_puzzles', label: 'Searching your games', summary: 'Found 23 puzzles', ms: 1400 } },
    { tool: { name: 'search_library', label: 'Searching the puzzle library', summary: 'Found 412 at about 1150', ms: 1100 } },
    { tool: { name: 'create_puzzle_set', label: 'Building your puzzle set', summary: `Created a set of ${recipe.ids.length}`, ms: 800, createsSet: recipe } },
    {
      text:
        'What is in it:\n\n' +
        '1. **Forks first.** Two positions where a knight check wins the queen.\n' +
        '2. **Traps from your own games.** Find a safe move, then see the tactic you walked into.\n' +
        '3. **Finish with mates**, including a promotion.\n\n' +
        '| Part | Puzzles | Focus |\n|---|---|---|\n| Forks | 2 | Checks first |\n| Traps | 3 | Safe moves |\n| Mates | 3 | Back rank |\n\n' +
        'Tip: before each move, run through `checks, captures, threats`. Lichess has a good primer on [forks](https://lichess.org/practice/basic-tactics/the-fork/Qj281y1p).\n',
    },
  ];
}

function failingReplyScript() {
  return [
    { text: 'Your recent games first.\n\n' },
    { tool: { name: 'search_my_games', label: 'Searching your games', summary: 'The game database did not answer', ms: 1200, ok: false } },
    { text: "I'm trying another way to" },
    { error: { code: 'unavailable', message: 'The coach could not finish this reply because the analysis service stopped responding.' } },
  ];
}

// ---------------------------------------------------------------------------
// The shared board

const boardEvents = new Map();
let boardNumber = 0;

/** Checks a BoardState like the backend: legal positions, legal moves in order. Returns a problem or null. */
function boardProblem(board) {
  try {
    const chess = new Chess(board.start_fen);
    for (const move of board.moves ?? []) {
      chess.move({ from: move.uci.slice(0, 2), to: move.uci.slice(2, 4), promotion: move.uci[4] });
    }
    new Chess(board.fen);
  } catch (error) {
    return `The board is not valid: ${error instanceof Error ? error.message : 'illegal'}.`;
  }
  if (board.answer && !boardEvents.has(board.answer.event_id)) return 'The board is not valid: that position to solve is not known.';
  return null;
}

function boardEvent(kind, fields) {
  boardNumber += 1;
  const event = {
    id: `board_mock_${boardNumber}`,
    kind,
    orientation: 'white',
    arrows: [],
    highlights: [],
    moves: [],
    prompt: null,
    answers: [],
    answer_kind: null,
    ...fields,
  };
  boardEvents.set(event.id, event);
  return event;
}

const FORK = PUZZLE_BY_ID.get('mine:143211223344:21:missed_chance');

function lineScript() {
  const event = boardEvent('line', {
    fen: FORK.fen,
    orientation: FORK.orientation,
    caption: 'Your game, move 11. The knight check wins the queen.',
    arrows: [{ from: 'd5', to: 'e7', tone: 'good' }],
    moves: FORK.solution.map((move, index) => ({ ...move, note: index === 0 ? 'Check, and the knight hits c8.' : null })),
  });
  return [
    { tool: { name: 'show_line', label: 'Playing a line on the board', summary: 'Played a line on the board', ms: 700, board: event } },
    { text: '\n\nNe7+ comes with check, so the queen on c8 has no time to move.\n' },
  ];
}

function findScript() {
  const event = boardEvent('find_move', {
    fen: FORK.fen,
    orientation: FORK.orientation,
    caption: 'From your game, move 11.',
    prompt: 'One move hits the king and the queen.',
    answers: [{ ...FORK.solution[0], win: 92.4 }],
    answer_kind: 'best',
  });
  return [
    { tool: { name: 'set_find_move', label: 'Setting you a position', summary: 'Set you a move to find', ms: 900, board: event } },
    { text: '\n\nIt is on your board. Look at every check first.\n' },
  ];
}

function answerScript(board) {
  const event = boardEvents.get(board.answer.event_id);
  const right = event.answers.some((answer) => answer.uci === board.answer.uci);
  return [
    {
      text: right
        ? `That's it. ${board.answer.san} gives check and hits the queen, so you win it next move.\n`
        : `Not that one. After ${board.answer.san} Black keeps the queen. Look for a check. Try again.\n`,
    },
  ];
}

function insteadScript(board) {
  const mine = (board.moves ?? []).filter((move) => move.by === 'me');
  const last = mine[mine.length - 1];
  return [
    { tool: { name: 'analyse_position', label: 'Asking Stockfish', summary: 'Stockfish prefers the line it showed', ms: 900 } },
    {
      text: last
        ? `${last.san} is playable, but it gives Black time to sort out the pieces. The line on the board keeps more pressure.\n`
        : 'No new move came through. Play the move you mean on the board, then ask again.\n',
    },
  ];
}

function puzzleExplainScript(puzzle) {
  const line = puzzle.kind === 'tactic' ? puzzle.solution.map((move) => move.san).join(' ') : puzzle.acceptable.map((move) => move.san).join(', ');
  return [
    { tool: { name: 'get_puzzle', label: 'Looking at the puzzle', summary: puzzle.themes.slice(0, 2).join(', '), ms: 700 } },
    {
      text:
        `### What happened here\n\n${puzzle.explanation}\n\n` +
        `The key line is **${line}**.\n\n` +
        (puzzle.cluster ? `This is part of your **${puzzle.cluster.title}** cluster, so it's worth a second look.\n` : 'It is a library puzzle, so it trains the same pattern from someone else\'s game.\n'),
    },
  ];
}

function generalReplyScript(message) {
  if (/finished|solved first try|summary/i.test(message)) {
    return [
      { text: 'Both misses were **knight checks**, the same as last week.\n\n' },
      { tool: { name: 'get_profile', label: 'Checking your recent results', summary: 'Forks still your biggest cluster', ms: 800 } },
      { text: 'Stay on forks for one more set, a little harder this time.\n' },
    ];
  }
  return [
    {
      text:
        'Three things work well here:\n\n' +
        '- Build a puzzle set from **your own games** or the library\n' +
        '- Explain a puzzle you just played\n' +
        '- Summarise where you lose the most points\n\n' +
        'Try asking for *10 puzzles on my biggest weakness*.\n',
    },
  ];
}

async function runChat(req, res, body) {
  const board = body.board ?? null;
  if (typeof body.message !== 'string' || (body.message.trim() === '' && !board?.answer)) {
    sendError(res, 400, 'bad_request', 'The message is empty.');
    return;
  }
  const problem = board ? boardProblem(board) : null;
  if (problem) {
    sendError(res, 400, 'bad_request', problem);
    return;
  }
  let sessionId = body.session_id ?? null;
  if (sessionId !== null && typeof sessionId !== 'string') {
    sendError(res, 400, 'bad_request', 'session_id must be a string or null.');
    return;
  }
  if (sessionId === null) sessionId = newSessionId();
  const session = sessions.get(sessionId) ?? { running: false, interrupted: false };
  if (session.running) {
    sendError(res, 409, 'conflict', 'A reply is already running in this chat. Wait for it to finish or stop it first.');
    return;
  }
  session.running = true;
  session.interrupted = false;
  sessions.set(sessionId, session);

  res.writeHead(200, {
    ...BUILD,
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  res.flushHeaders();
  res.socket?.setNoDelay(true);

  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  const stopped = () => closed || session.interrupted;
  const send = (event, data) => {
    if (!closed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const ping = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, PING_MS);

  const boardPuzzle = board?.puzzle?.puzzle_id ? PUZZLE_BY_ID.get(board.puzzle.puzzle_id) : undefined;
  const message = body.message;
  const isSummary = /finished/i.test(message);
  const script = board?.answer
    ? answerScript(board)
    : !isSummary && /\bfail\b/i.test(message)
      ? failingReplyScript()
      : /\b(solve|find)\b/i.test(message)
        ? findScript()
        : /\b(show|line)\b/i.test(message)
          ? lineScript()
          : board && /what about|instead/i.test(message)
            ? insteadScript(board)
            : boardPuzzle && /why|wrong/i.test(message)
              ? puzzleExplainScript(boardPuzzle)
              : !isSummary && /puzzle/i.test(message)
                ? puzzleReplyScript(message)
                : generalReplyScript(message);

  try {
    send('session', { session_id: sessionId, turn: Date.now() });
    await sleep(350);
    let toolNumber = 0;
    for (const step of script) {
      if (stopped()) break;
      if (step.text) {
        for (const piece of chunksOf(step.text)) {
          if (stopped()) break;
          send('text_delta', { text: piece });
          await sleep(20 + Math.random() * 45);
        }
      } else if (step.tool) {
        toolNumber += 1;
        const id = `tool_${toolNumber}`;
        send('tool_start', { id, name: step.tool.name, label: step.tool.label });
        const until = Date.now() + step.tool.ms;
        while (Date.now() < until && !stopped()) await sleep(50);
        if (stopped()) break;
        send('tool_end', { id, ok: step.tool.ok ?? true, summary: step.tool.summary });
        if (step.tool.board) send('board', step.tool.board);
        if (step.tool.createsSet) {
          const recipe = step.tool.createsSet;
          const setId = addSet({ title: recipe.title, rationale: recipe.rationale, ids: recipe.ids });
          send('puzzle_set', { set: summary(sets.get(setId)) });
        }
        await sleep(150);
      } else if (step.error) {
        send('error', step.error);
        break;
      }
    }
    send('done', {});
  } finally {
    clearInterval(ping);
    session.running = false;
    session.interrupted = false;
    if (!closed) res.end();
  }
}

// ---------------------------------------------------------------------------
// The app itself, and the engine behind

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };

function sendFile(res, path) {
  const inside = normalize(decodeURIComponent(path)).replace(/^[\\/]+/, '');
  let file = inside && !inside.startsWith('..') ? join(WEB, inside) : join(WEB, 'index.html');
  let body;
  try {
    body = readFileSync(file);
  } catch {
    file = join(WEB, 'index.html');
    body = readFileSync(file);
  }
  // As scripts/deploy.sh marks the page of the hosted copy.
  if (HOSTED && file.endsWith('index.html')) body = Buffer.from(body.toString('utf8').replace('<html ', '<html data-hosted="yes" '));
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}

/** Who a player of the mock is at the engine behind, where they have no account and their games are not. */
const behind = new Map();

async function whoBehind({ id, name, level, time_zone }) {
  if (!behind.has(id)) {
    const known = fetch(`${BEHIND}/api/players`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: null, username: null, name, level: level.name, time_zone }) });
    behind.set(id, known.then((answer) => answer.json()).then((player) => {
      if (player.error) throw new Error(`The engine behind took nobody new: ${player.error.message}`);
      return player.id;
    }));
  }
  return behind.get(id);
}

async function sendOn(req, res, body, player) {
  const headers = { ...req.headers, host: new URL(BEHIND).host };
  delete headers.cookie;
  delete headers.origin;
  delete headers['x-chess-player'];
  if (player) headers['x-chess-player'] = await whoBehind(player);
  await new Promise((resolve) => {
    const on = request(`${BEHIND}${req.url}`, { method: req.method, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...BUILD });
      answer.pipe(res);
      answer.on('end', resolve);
      answer.on('error', resolve);
    });
    on.on('error', () => {
      if (!res.headersSent) sendError(res, 502, 'unavailable', 'The engine behind does not answer.');
      resolve();
    });
    res.on('close', () => {
      on.destroy();
      resolve();
    });
    on.end(body);
  });
}

// ---------------------------------------------------------------------------
// Routes

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? HOST}`);
  const path = url.pathname;
  const started = Date.now();
  res.on('finish', () => console.log(`${req.method} ${path} ${res.statusCode} ${Date.now() - started}ms`));

  try {
    if (WEB && !path.startsWith('/api/') && path !== '/mock') {
      sendFile(res, path);
      return;
    }
    if (accounts) {
      const raw = await readBody(req);
      let body = {};
      if (raw.length > 0 && !(BEHIND && path.startsWith('/api/speech'))) {
        try {
          body = JSON.parse(raw.toString('utf8'));
        } catch {
          sendError(res, 400, 'bad_request', 'The request body is not valid JSON.');
          return;
        }
      }
      const answer = accounts.answer(req, path, url.searchParams, body);
      if (answer.status !== null) {
        if (answer.cookie) res.setHeader('set-cookie', answer.cookie);
        sendJson(res, answer.status, answer.body);
        return;
      }
      if (!accounts.lets(req)) {
        sendError(res, 401, 'unauthorized', 'Sign in first.');
        return;
      }
      if (req.method === 'POST' && path === '/api/training-sets') {
        const ids = PUZZLES.slice(0, Math.min(body.count ?? 5, PUZZLES.length)).map(({ id }) => id);
        sendJson(res, 200, summary(sets.get(addSet({ title: body.title ?? 'Five to begin with', rationale: 'Five that fit how much you have played.', ids }))));
        return;
      }
      const own = path.match(/^\/api\/puzzle-sets\/([^/]+)$/);
      if (BEHIND && !(own && sets.has(decodeURIComponent(own[1]))) && !(path === '/api/attempts' && sets.has(body.set_id))) {
        await sendOn(req, res, raw, accounts.who(req));
        return;
      }
      req.body = body;
    }

    if (req.method === 'GET' && path === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        version: '0.1.0-mock',
        claude: 'ready',
        hosted: false,
        signed_in: true,
        session_ends: null,
        account: null,
        players: [{ id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: 'Australia/Perth', time_class: 'rapid', since: null, games_asked: null, added_here: false }],
        counts: null,
      });
      return;
    }

    if (!path.startsWith('/api/')) {
      sendError(res, 404, 'not_found', `There is nothing at ${path}.`);
      return;
    }

    if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) {
      sendError(res, 401, 'unauthorized', 'The app sent a missing or wrong token.');
      return;
    }

    if (req.method === 'GET' && path === '/api/profile') {
      sendJson(res, 200, {
        player: {
          username: 'example_player',
          rapid_rating: 1134,
          analysed_games: 230, games_of_kind: 2100, analysed_of_kind: 226,
          analysed_from: '2026-10-01T01:10:30Z',
          analysed_to: '2026-12-19T12:00:00Z',
        },
        clusters: CLUSTERS,
        suggestions: [
          'Give me 10 puzzles on my biggest weakness',
          '10 puzzles from my Caro-Kann games',
          'Where do I lose the most points?',
          'Why did my last game fail?',
        ],
      });
      return;
    }

    if (req.method === 'POST' && path === '/api/chat') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        sendError(res, 400, 'bad_request', 'The request body is not valid JSON.');
        return;
      }
      await runChat(req, res, body);
      return;
    }

    const interrupt = path.match(/^\/api\/chat\/([^/]+)\/interrupt$/);
    if (req.method === 'POST' && interrupt) {
      const session = sessions.get(decodeURIComponent(interrupt[1]));
      if (session?.running) session.interrupted = true;
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'PUT' && /^\/api\/chat\/[^/]+\/turns\/\d+\/heard$/.test(path)) {
      const { verdict, words = null } = await readJson(req);
      sendJson(res, 200, { heard: verdict && { verdict, words } });
      return;
    }

    if (req.method === 'GET' && path === '/api/puzzle-sets') {
      const list = [...sets.values()].map(summary).sort((a, b) => b.created_at.localeCompare(a.created_at));
      sendJson(res, 200, { sets: list });
      return;
    }

    const setMatch = path.match(/^\/api\/puzzle-sets\/([^/]+)$/);
    if (req.method === 'GET' && setMatch) {
      const id = decodeURIComponent(setMatch[1]);
      const set = sets.get(id);
      if (!set) {
        sendError(res, 404, 'not_found', `Puzzle set ${id} does not exist.`);
        return;
      }
      sendJson(res, 200, { ...summary(set), puzzles: set.ids.map((puzzleId) => PUZZLE_BY_ID.get(puzzleId)) });
      return;
    }

    if (req.method === 'POST' && path === '/api/attempts') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        sendError(res, 400, 'bad_request', 'The request body is not valid JSON.');
        return;
      }
      const problem = validateAttempt(body);
      if (problem) {
        sendError(res, 400, 'bad_request', problem);
        return;
      }
      if (body.set_id !== null) {
        const attempts = attemptsBySet.get(body.set_id);
        if (!attempts) {
          sendError(res, 404, 'not_found', `Puzzle set ${body.set_id} does not exist.`);
          return;
        }
        attempts.set(body.puzzle_id, { first_try: body.first_try, result: body.result });
      }
      console.log(`  attempt ${body.puzzle_id}: ${body.result}, first try ${body.first_try}, ${body.mistakes} mistakes, ${body.hints} hints, ${body.ms}ms`);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendError(res, 404, 'not_found', `There is no ${req.method} ${path} endpoint.`);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendError(res, 500, 'internal', 'The mock backend hit an unexpected error.');
    else res.end();
  }
});

function validateAttempt(body) {
  if (typeof body !== 'object' || body === null) return 'The attempt must be an object.';
  if (body.set_id !== null && typeof body.set_id !== 'string') return 'set_id must be a string or null.';
  if (typeof body.puzzle_id !== 'string' || !PUZZLE_BY_ID.has(body.puzzle_id)) return `Puzzle ${body.puzzle_id} does not exist.`;
  if (!['solved', 'failed', 'skipped'].includes(body.result)) return 'result must be solved, failed or skipped.';
  if (typeof body.first_try !== 'boolean') return 'first_try must be a boolean.';
  if (body.first_try && body.result !== 'solved') return 'first_try can only be true for a solved puzzle.';
  for (const field of ['mistakes', 'hints', 'ms']) {
    if (!Number.isInteger(body[field]) || body[field] < 0) return `${field} must be a whole number of at least 0.`;
  }
  return null;
}

server.listen(PORT, HOST, () => {
  console.log(`Chess Coach mock API on http://${HOST}:${PORT}${TOKEN ? ' (token required)' : ''}`);
  console.log(`${PUZZLES.length} fixture puzzles, ${sets.size} existing set(s).`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
