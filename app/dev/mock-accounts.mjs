// Accounts, players and the fetching of their games, as docs/api.md has them on the hosted copy: an email address and a
// code, one player for each account, the account on Chess.com or Lichess, and the job that fetches and looks at its games.
// mock-api.mjs has the other routes. Everything is in memory, nobody is written to, and no site is asked.
//
// What happens is chosen by what is typed. The code is always 12345678.
//
//   the address begins with    owner     the owner, with the two players of the settings
//                              closed    no code: the site is not open
//                              full      the code is right, and there is no room for another account
//                              nomail    the email cannot be sent
//                              busy      too many emails for now
//                              brief     the code runs out after three seconds
//   the name contains          nobody    there is no such account
//                              shut      it was closed
//                              away      the site does not answer
//                              busy      too many people are waiting, once it is linked
//                              empty     nobody has played on it
//                              few       it has twelve games
//                              stops     the site stops answering after 140 games
//                              queue     three players are before this one
//                              asleep    the computer is not on for a while
//
// `POST /mock` with { "account": {}, "player": {}, "job": {} } changes what is there for whoever is signed in, and stops
// what is going on by itself, so that every state can be looked at for as long as somebody likes. An account that is `full`
// keeps nothing more, and one that `rests` has used up Stockfish for the day.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REVIEW = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'review.json'), 'utf8'));
const OPPONENTS = ['sam_example', 'kim_example', 'example_friend', 'robin_example', 'jo_example'];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CODE = '12345678';
const COOKIE = 'chess_mock';

/** What adds to what a player keeps, of what the page asks for. */
const ADDS = new Set(['/api/chat', '/api/attempts', '/api/lesson-progress']);

const iso = (time) => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');
const dayText = (time) => iso(time).slice(0, 10);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const newId = (start) => `${start}${Math.random().toString(36).slice(2, 11)}`;

/** An answer that is an error. `retryAt` is when it is worth another try. */
class Refused extends Error {
  constructor(status, code, message, retryAt = null) {
    super(message);
    this.body = { error: { code, message, ...(retryAt === null ? {} : { retry_at: iso(retryAt) }) } };
    this.status = status;
  }
}

const RATINGS = { rapid: 1134, blitz: 980, bullet: null, daily: null };
const NONE = { rapid: null, blitz: null, bullet: null, daily: null };
const SITE_NAME = { 'chess.com': 'Chess.com', lichess: 'Lichess' };

const BY_RATING = { name: 'club', source: 'rating', rating: 1134, by_rating: 'club' };
const said = (level, rated) => (level ? { name: level, source: 'said', rating: 1300, by_rating: rated ? 'club' : null } : rated ? BY_RATING : { name: 'beginner', source: 'unknown', rating: 800, by_rating: null });

function newPlayer({ site = null, username = null, name = null, level = null, time_zone = 'Australia/Perth', since = null, games_asked = null, added_here = true }) {
  return {
    id: newId('p'), site, username: username ?? '', name, time_zone, time_class: 'rapid', since, games_asked, added_here,
    level: said(level, false), rating: null, games: 0, analysed_games: 0, fetched_at: null,
    saved: { puzzle_sets: 0, attempts: 0, chats: 0, lessons: 0, notes: 0 }, job: null, waiting: [],
  };
}

/** `pace` is how fast the job goes: 1 takes about as long as the real one for the first game, and 0.1 a tenth of it. */
export function createAccounts({ hosted, pace = 1 }) {
  /** By address. Without the hosted copy there is one, which nobody signs in to. */
  const accounts = new Map();
  const codes = new Map();
  const HOME = { email: '', owner: true, link_asked: true, sessions: new Map(), links: [], players: [] };
  /** Counts what was begun, so that a job which was overtaken stops. */
  let run = 0;

  // ---------- who is asking ----------

  function sessionOf(req) {
    const token = (req.headers.cookie ?? '').split(/;\s*/).find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    for (const account of accounts.values()) if (token && account.sessions.has(token)) return { account, token };
    return null;
  }
  const accountOf = (req) => (hosted ? (sessionOf(req)?.account ?? null) : HOME);

  function signedIn(req) {
    const account = accountOf(req);
    if (!account) throw new Refused(401, 'unauthorized', 'Sign in first.');
    return account;
  }

  function playerOf(req) {
    const { players } = signedIn(req);
    const wanted = req.headers['x-chess-player'];
    const player = wanted ? players.find(({ id }) => id === wanted) : players[0];
    if (!player) throw new Refused(404, 'not_found', players.length ? 'That player is not here.' : 'Nobody is set up here yet. Say who is playing first.');
    return player;
  }

  const linkFrom = ({ links }) => {
    const lately = links.filter((time) => time > Date.now() - 30 * DAY);
    return lately.length < 2 ? null : iso(lately.at(-2) + 30 * DAY);
  };
  const myAccount = (account, token) => ({
    email: account.email,
    owner: account.owner,
    link_asked: account.link_asked,
    session_ends: iso(account.sessions.get(token)),
    sessions: account.sessions.size,
    link_from: account.link_from !== undefined ? account.link_from : linkFrom(account),
  });
  const plain = ({ id, site, username, name, time_zone, time_class, since, games_asked, added_here }) => ({ id, site, username, name, time_zone, time_class, since, games_asked, added_here });

  // ---------- the code ----------

  function sendCode({ email = '', ask = null }) {
    const address = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Refused(400, 'bad_request', 'That is not an email address.');
    if (address.startsWith('closed')) throw new Refused(403, 'closed', 'ChessBrain takes nobody new just now.');
    if (address.startsWith('nomail')) throw new Refused(503, 'unavailable', 'The email could not be sent.');
    const now = Date.now();
    if (address.startsWith('busy')) throw new Refused(429, 'too_many', 'This address has had all the codes I can send it for now. Try again in 40 minutes.', now + 40 * MINUTE);
    const before = [...codes.entries()].find(([, code]) => code.email === address && code.sent > now - MINUTE);
    const blocked = [...codes.values()].find((code) => code.email === address && code.blockedUntil > now);
    if (blocked) throw new Refused(429, 'too_many', 'That were too many tries.', blocked.blockedUntil);
    if (before && !before[1].used) {
      const [known, code] = before;
      if (known !== ask) throw new Refused(429, 'too_many', 'A code was sent a moment ago.', code.sent + MINUTE);
      return { ask: known, sent: false, again_at: iso(code.sent + MINUTE), expires_at: iso(code.expires) };
    }
    const known = ask && codes.has(ask) ? ask : newId('ask_');
    const code = { email: address, sent: now, expires: now + (address.startsWith('brief') ? 3000 : 15 * MINUTE), tries: 0, used: false, blockedUntil: 0 };
    codes.set(known, code);
    return { ask: known, sent: true, again_at: iso(now + MINUTE), expires_at: iso(code.expires) };
  }

  /** Gives the cookie. */
  function enter({ ask, code: typed }) {
    const code = codes.get(ask);
    const now = Date.now();
    if (code?.blockedUntil > now) throw new Refused(429, 'too_many', 'That were too many tries.', code.blockedUntil);
    if (!code || code.used || code.expires < now) throw new Refused(400, 'expired', 'That code has run out.');
    if (String(typed).replace(/\D/g, '') !== CODE) {
      code.tries += 1;
      if (code.tries < 5) throw new Refused(400, 'bad_request', 'That code is not right.');
      code.blockedUntil = now + 15 * MINUTE;
      throw new Refused(429, 'too_many', 'That were too many tries.', code.blockedUntil);
    }
    if (code.email.startsWith('full')) throw new Refused(403, 'closed', 'ChessBrain has no room for another account just now.');
    code.used = true;
    let account = accounts.get(code.email);
    if (!account) {
      const owner = code.email.startsWith('owner');
      account = { email: code.email, owner, link_asked: owner, sessions: new Map(), links: [], players: [] };
      accounts.set(code.email, account);
      if (owner) {
        const theirs = (name, username) => ({ ...newPlayer({ site: 'chess.com', username, name, added_here: false }), level: BY_RATING, games: 400, analysed_games: 40, fetched_at: iso(now - DAY) });
        account.players.push({ ...theirs('Alex', 'example_player'), id: 'main' }, theirs('Sam', 'example_friend'));
      }
    }
    const token = newId('session_');
    account.sessions.set(token, now + 30 * DAY);
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`;
  }
  const GONE = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

  // ---------- an account on Chess.com or Lichess ----------

  const nameFrom = (text) => String(text ?? '').trim().replace(/^https?:\/\/[^/]+\/(member\/|@\/)?/i, '').replace(/^@/, '').replace(/\/.*$/, '');

  function lookUp({ site, username: typed }, players = []) {
    const username = nameFrom(typed);
    const name = username.toLowerCase();
    const where = SITE_NAME[site] ?? 'Chess.com';
    if (!/^[\w-]{2,30}$/.test(username)) throw new Refused(400, 'bad_request', `"${username}" cannot be a name on ${where}.`);
    if (name.includes('nobody')) throw new Refused(404, 'not_found', `There is no ${username} on ${where}.`);
    if (name.includes('shut')) throw new Refused(400, 'bad_request', `${where} has closed the account ${username}. Its games are not shown any more. Do you play under another name?`);
    if (name.includes('away')) throw new Refused(503, 'unavailable', `${where} is not answering.`);
    const empty = name.includes('empty');
    return {
      site, username, name: empty ? null : 'Alex Example', title: null,
      url: site === 'lichess' ? `https://lichess.org/@/${username}` : `https://www.chess.com/member/${username}`,
      joined_at: empty ? iso(Date.now() - 20 * DAY) : '2021-03-01T10:00:00Z', last_online_at: iso(Date.now() - DAY),
      ratings: empty ? NONE : RATINGS, level: empty ? null : 'club',
      player_id: players.find((one) => one.site === site && one.username.toLowerCase() === name)?.id ?? null,
    };
  }

  /** The day from which games are wanted. */
  function wantedSince(since) {
    if (since === undefined || since === null) {
      const day = new Date();
      day.setUTCMonth(day.getUTCMonth() - 3);
      return dayText(day.getTime());
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(since)) || Date.parse(since) > Date.now() + DAY) throw new Refused(400, 'bad_request', 'That day cannot be used.');
    if (since < '2007-01-01') throw new Refused(400, 'bad_request', 'Neither Chess.com nor Lichess has games from before 1 January 2007. Choose that day or a later one.');
    return since;
  }

  function link(account, player, { site, username, since, games_asked = null }) {
    const found = lookUp({ site, username });
    // With a number of games the day is known once they are fetched.
    const from = games_asked && !since ? null : wantedSince(since);
    if (hosted) {
      const free = myLinkFrom(account);
      if (free) throw new Refused(429, 'too_many', 'You have linked two accounts in the last 30 days.', Date.parse(free));
      if (found.username.toLowerCase().includes('busy')) throw new Refused(429, 'too_many', 'Many people are waiting for their first game just now. Come back tomorrow.', Date.now() + DAY);
      account.links.push(Date.now());
    }
    Object.assign(player, { site: found.site, username: found.username, since: from, games_asked, rating: found.level ? { site, time_class: 'rapid', value: 1134 } : null });
    if (found.level && player.level.source !== 'said') player.level = BY_RATING;
    begin(player, 'first');
  }
  const myLinkFrom = (account) => (account.link_from !== undefined ? account.link_from : linkFrom(account));

  // ---------- the job ----------

  const jobs = new Map();
  const isGoing = (job) => job?.status === 'queued' || job?.status === 'running';

  function newJob(kind) {
    const now = iso(Date.now());
    const job = { id: newId('job_'), kind, game_id: null, status: 'queued', step: null, done: 0, total: 0, error: null, ready: null, ahead: null, asleep: false, created_at: now, updated_at: now };
    jobs.set(job.id, job);
    return job;
  }

  function begin(player, kind) {
    if (isGoing(player.job)) return player.job;
    const rests = player.job?.kind === 'refresh' && player.job.status === 'done' && Date.parse(player.job.updated_at) > Date.now() - 10 * MINUTE;
    if (kind === 'refresh' && rests && player.refreshed === player.time_class) return player.job;
    return start(player, newJob(kind));
  }

  function start(player, job) {
    player.job = job;
    if (job.kind === 'refresh') player.refreshed = player.time_class;
    void work(player, job, ++run);
    return job;
  }

  /** A job of its own, which waits for what is going on. */
  function beginOlder(player) {
    const job = newJob('refresh');
    if (!isGoing(player.job)) return start(player, job);
    player.waiting.push(job);
    return job;
  }

  /** How many games there are since the day that was chosen, or for the number that was. */
  function gamesSince({ username, since }) {
    const name = username.toLowerCase();
    if (name.includes('empty')) return 0;
    if (since === null || since === '2007-01-01') return name.includes('few') ? 12 : 208;
    const months = Math.max(1, Math.round((Date.now() - Date.parse(since)) / (30 * DAY)));
    return name.includes('few') ? (months > 6 ? 64 : 6) : months * 104;
  }

  async function work(player, job, mine) {
    const name = player.username.toLowerCase();
    const site = SITE_NAME[player.site];
    const set = async (changes, ms) => {
      if (mine !== run && player.job !== job) return false;
      Object.assign(job, changes, { updated_at: iso(Date.now()) });
      await sleep(ms * pace);
      return player.job === job && !job.held;
    };
    const steps = async function* () {
      if (name.includes('asleep')) yield [{ asleep: true }, 20_000];
      if (name.includes('queue')) for (const ahead of [3, 2, 1]) yield [{ asleep: false, ahead }, 6000];
      yield [{ status: 'running', asleep: false, ahead: null, step: `Fetching your games from ${site}` }, 6000];
      const all = gamesSince(player);
      if (name.includes('stops') && job.kind === 'first' && !player.stopped) {
        Object.assign(player, { games: 140, fetched_at: iso(Date.now()), stopped: true });
        yield [{ status: 'failed', error: `${site} stopped answering.` }, 0];
        return;
      }
      Object.assign(player, { games: all, fetched_at: iso(Date.now()), since: player.since ?? (name.includes('few') || all === 0 ? '2007-01-01' : dayText(Date.now() - 60 * DAY)) });
      if (all === 0) return;
      const first = job.kind === 'first';
      const goal = Math.min(all, first ? (player.games_asked ?? 40) : 20);
      let ready = player.analysed_games;
      for (const part of first ? [...(ready ? [] : [1, 3]), 10, 10, 16, 16, 16, 16, 16] : [Math.max(0, 3 - ready), 10, 10]) {
        const more = Math.max(0, Math.min(part, goal - ready));
        for (let done = 0; done < more; done += 1) yield [{ status: 'running', step: 'Looking at your newest rapid games', done, total: more }, 8000];
        ready += more;
        player.analysed_games = ready;
        yield [{ status: 'queued', step: first || ready >= goal ? null : `${ready} of ${goal} games are ready.`, done: 0, total: 0, ready }, 3000];
        if (ready >= goal) return;
      }
    };
    for await (const [changes, ms] of steps()) if (!(await set(changes, ms))) return;
    if (job.status !== 'failed' && !(await set({ status: 'done', step: null, done: 0, total: 0 }, 0))) return;
    const next = player.waiting.shift();
    if (next) start(player, next);
  }

  // ---------- the games ----------

  const { report: _report, moments: _moments, moves, depth: _depth, note: _note, line: _line, start_fen: _start, opening_played: _played, player: _player, ...GAME } = REVIEW;
  const WINS = moves.map(({ win }) => Math.round(win));

  function gameOf(player, index) {
    return {
      ...GAME,
      id: `mock-${index}`,
      opponent: OPPONENTS[index % OPPONENTS.length],
      ended_at: iso(Date.parse(player.fetched_at) - (index * 7 + 2) * 60 * MINUTE),
      analysed: index < player.analysed_games,
      ...(index < player.analysed_games ? {} : { story: null, verdict: null, accuracy: null, opponent_accuracy: null, mistakes: null, blunders: null, graph: null }),
    };
  }

  function games(player, query) {
    const only = query.get('analysed');
    const words = (query.get('q') ?? '').toLowerCase();
    const all = query.get('yours') === 'false' ? [] : Array.from({ length: player.games }, (_, index) => ({ ...gameOf(player, index), ...(index < player.analysed_games ? { graph: { win: WINS, turned: null } } : {}) }))
      .filter(({ analysed, opponent }) => (only === null || String(analysed) === only) && opponent.includes(words));
    const offset = Number(query.get('offset') ?? 0);
    return { games: all.slice(offset, offset + Number(query.get('limit') ?? 50)), total: all.length, player: player.name ?? 'You', newest_game: all[0]?.ended_at ?? null, waiting: 0, fetched_at: player.fetched_at };
  }

  // ---------- the routes ----------

  /** Gives `{ status, body, cookie }`, or null for what is not about any of this. */
  function answer(req, path, query, body) {
    const route = `${req.method} ${path}`;
    const session = hosted ? sessionOf(req) : null;
    switch (route) {
      case 'GET /api/health': {
        const account = accountOf(req);
        return {
          body: {
            ok: true, version: '0.1.0-mock', build: 'mock', claude: 'ready', hosted, signed_in: account !== null,
            session_ends: session ? iso(session.account.sessions.get(session.token)) : null,
            account: session ? { email: account.email, owner: account.owner, link_asked: account.link_asked } : null,
            players: (account?.players ?? []).map(plain), counts: null,
          },
        };
      }
      case 'POST /api/sign-in/code':
        return hosted ? { body: sendCode(body) } : null;
      case 'POST /api/sign-in':
        return hosted ? { cookie: enter(body), body: { ok: true } } : null;
      case 'POST /api/sign-out':
        if (!hosted) return null;
        if (session && body.everywhere) session.account.sessions.clear();
        else session?.account.sessions.delete(session.token);
        return { cookie: GONE, body: { ok: true } };
      case 'GET /api/account':
        return hosted ? { body: myAccount(signedIn(req), session.token) } : null;
      case 'PATCH /api/account':
        if (!hosted) return null;
        signedIn(req).link_asked = true;
        return { body: myAccount(session.account, session.token) };
      case 'DELETE /api/account':
        if (!hosted) return null;
        if (signedIn(req).owner) throw new Refused(409, 'conflict', 'This account is not deleted here.');
        accounts.delete(session.account.email);
        return { cookie: GONE, body: { ok: true } };
      case 'POST /api/players/look-up':
        return { body: lookUp(body, signedIn(req).players) };
      case 'POST /api/players': {
        const account = signedIn(req);
        if (hosted && (account.owner || account.players.length > 0)) throw new Refused(409, 'conflict', 'You are here already.');
        const player = newPlayer({ name: body.name, level: body.level, time_zone: body.time_zone });
        if (body.site) link(account, player, body);
        account.players.push(player);
        account.link_asked = true;
        return { body: detailsOf(player) };
      }
      case 'GET /api/player':
        return { body: detailsOf(playerOf(req)) };
      case 'PATCH /api/player': {
        const player = playerOf(req);
        let started;
        if (hosted && !player.added_here && Object.keys(body).some((key) => key !== 'level')) throw new Refused(503, 'unavailable', 'That is changed on the computer at home.');
        if (body.site) {
          if (player.site) throw new Refused(409, 'conflict', 'There is an account here already.');
          link(signedIn(req), player, body);
        } else if (body.since !== undefined) {
          if (!player.since || wantedSince(body.since) >= player.since) throw new Refused(400, 'bad_request', 'Those games are here already.');
          player.since = body.since;
          started = beginOlder(player);
        } else if (body.games_asked !== undefined) {
          if (![20, 40, 100].includes(body.games_asked) || body.games_asked <= (player.games_asked ?? 40)) throw new Refused(400, 'bad_request', `You have asked for ${player.games_asked ?? 40} games already. Choose more than that.`);
          if (isGoing(player.job) && player.job.kind === 'first') throw new Refused(409, 'conflict', 'I am still reading your games. Ask for more when they are ready.');
          player.games_asked = body.games_asked;
          started = start(player, newJob('first'));
        }
        for (const key of ['name', 'time_zone', 'time_class']) if (key in body) player[key] = body[key];
        if ('level' in body) player.level = said(body.level, player.rating !== null);
        return { body: detailsOf(player, started) };
      }
      case 'DELETE /api/player/account': {
        const player = playerOf(req);
        if (!player.added_here) throw new Refused(503, 'unavailable', 'That is changed on the computer at home.');
        if (!player.site) throw new Refused(409, 'conflict', 'There is no account to unlink.');
        Object.assign(player, { site: null, username: '', since: null, games_asked: null, rating: null, games: 0, analysed_games: 0, fetched_at: null, job: null, waiting: [], stopped: false });
        if (player.level.source === 'rating') player.level = said(null, false);
        return { body: detailsOf(player) };
      }
      case 'GET /api/jobs': {
        const { job, waiting } = playerOf(req);
        return { body: { jobs: [job, ...waiting].filter(isGoing).reverse().map(shown) } };
      }
      case 'POST /api/jobs': {
        const player = playerOf(req);
        if (!player.added_here && hosted) throw new Refused(503, 'unavailable', 'Their games are fetched on the computer at home.');
        if (body.kind === 'game') return null;
        if (!player.site) throw new Refused(400, 'bad_request', 'There is no account to fetch games from.');
        return { body: shown(begin(player, body.kind)) };
      }
      case 'GET /api/games':
        return { body: games(playerOf(req), query) };
      case 'POST /mock': {
        const account = signedIn(req);
        Object.assign(account, body.account);
        const player = account.players[0];
        if (player) {
          Object.assign(player, body.player);
          if (body.job) player.job = { ...(player.job ?? newJob('first')), ...body.job, held: true };
          if (player.job) jobs.set(player.job.id, player.job);
        }
        return { body: { ok: true } };
      }
    }
    const job = path.match(/^\/api\/jobs\/(.+)$/);
    if (job && req.method === 'GET') {
      playerOf(req);
      if (jobs.has(job[1])) return { body: shown(jobs.get(job[1])) };
      return null;
    }
    const game = path.match(/^\/api\/games\/mock-(\d+)$/);
    if (game && req.method === 'GET') {
      const player = playerOf(req);
      const index = Number(game[1]);
      if (index >= player.games) throw new Refused(404, 'not_found', 'That game is not here.');
      const { graph: _graph, ...one } = gameOf(player, index);
      return { body: { ...REVIEW, ...one, ...(one.analysed ? {} : { moments: [], moves: [], report: null }) } };
    }
    return null;
  }
  /** What is refused to somebody who keeps as much as they can, and once Stockfish has searched long enough for a day. */
  function mind(req, path) {
    const account = accountOf(req);
    if (req.method !== 'POST' || !account) return;
    if (account.full && ADDS.has(path)) throw new Refused(413, 'full', 'This cannot be kept, because your 20 MB on this site are full. Delete conversations you no longer need. That makes room after about ten minutes.');
    if (!account.rests || path !== '/api/wrong-move') return;
    const day = new Date();
    // Midnight in Perth, whose day it is unless somebody chose another.
    day.setUTCHours(16, 0, 0, 0);
    const until = day.getTime() + (day.getTime() <= Date.now() ? DAY : 0);
    throw new Refused(503, 'unavailable', 'Stockfish on this site has thought as long as it can today for you. It is back tomorrow at 12:00 am. Reviews, puzzles and games still work.', until);
  }
  const shown = ({ held: _held, ...job }) => job;
  const detailsOf = ({ waiting: _waiting, stopped: _stopped, refreshed: _refreshed, ...player }, job = player.job) => ({ ...player, games_of_kind: player.games, analysed_of_kind: player.analysed_games, job: isGoing(job) ? shown(job) : null });

  return {
    /** Whether anybody may ask for this. */
    lets: (req) => accountOf(req) !== null,
    /** Which player it is about, for the engine that answers everything else. Null while nobody is here. */
    who: (req) => {
      try {
        return playerOf(req);
      } catch {
        return null;
      }
    },
    answer(req, path, query, body) {
      try {
        mind(req, path);
        return { status: 200, ...(answer(req, path, query, body) ?? { status: null }) };
      } catch (error) {
        if (error instanceof Refused) return { status: error.status, body: error.body };
        throw error;
      }
    },
  };
}
