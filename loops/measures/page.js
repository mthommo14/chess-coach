// What `browser.py` puts into the page before the app: a recorder of where everything lies in each frame, a look for what is
// cut off or covered, and stand-ins for Stockfish and for the coach, so that the same thing happens in every run.
(() => {
  const given = /* GIVEN */ {};

  // ---------- frames ----------

  // The things that are watched, by the names that the app has for them. A round that renames one renames it here too, by
  // asking for it: without a thing the measure stops.
  const THINGS = {
    board: 'main.stage .grid',
    bar: 'main.stage .shares',
    pill: 'footer.pill-place .pill',
    score: '[data-sheet="score"]',
    talk: '[data-sheet="talk"]',
    list: '[data-sheet="list"]',
    leaf: 'section.leaf',
    box: '.box:has(textarea)',
    title: 'section.leaf h1',
  };
  const inSight = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.closest('[data-away]') === null;
  const find = (selector) => [...document.querySelectorAll(selector)].find(inSight) ?? null;

  let frames = [];
  let on = null;
  let count = 0;
  let hand = null;
  const waiting = [];
  const round = (x) => Math.round(x * 1000) / 1000;

  // The browser itself says where a thing is painted, with the frame that it is painted in. To ask for it would lay the
  // page out once more, and that is one of the things that are counted.
  function record() {
    const frame = { n: count, w: innerWidth, h: innerHeight, hand, at: {}, told: false };
    frames.push(frame);
    const observer = new IntersectionObserver((entries) => {
      for (const { target, boundingClientRect: r } of entries) {
        if (r.width || r.height) frame.at[names.get(target)] = [r.x, r.y, r.width, r.height].map(round); // else it has just gone
      }
      frame.told = true;
      observer.disconnect();
    });
    const names = new Map();
    for (const [name, selector] of Object.entries(THINGS)) {
      const e = find(selector);
      if (e && !names.has(e)) names.set(e, name);
    }
    if (on.words) {
      const talk = find('.talk');
      const rows = [...(talk?.children ?? [])];
      rows.slice(-4).forEach((row) => row.dataset.row && names.set(row, `row ${row.dataset.row}`));
      const last = [...(rows.at(-1)?.querySelectorAll('.words > *') ?? [])];
      last.slice(-12).forEach((e) => names.set(e, `part ${last.indexOf(e)}`));
    }
    if (on.line?.isConnected) names.set(on.line, 'line');
    if (names.size === 0) frame.told = true;
    for (const e of names.keys()) observer.observe(e);
  }

  const goesOn = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime));

  function tick() {
    count += 1;
    if (on) record();
    for (const one of [...waiting]) if (one()) waiting.splice(waiting.indexOf(one), 1);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
    addEventListener(type, (event) => (hand = type === 'pointerup' ? null : [event.clientX, event.clientY]), true);
  }

  /** After so many frames. */
  const after = (many) => new Promise((done) => {
    const until = count + many;
    waiting.push(() => count >= until && (done(count), true));
  });

  const shape = (f) => JSON.stringify(f.at);
  /** What is worth keeping: the frames in which something was elsewhere than in the one before. */
  const kept = (all) => all.filter((f, i) => i === 0 || shape(f) !== shape(all[i - 1])).map(({ w, h, hand, at }) => ({ w, h, hand, at }));

  /**
   * What was seen since this was asked last, once nothing has moved for so many frames and no movement goes on. With a size
   * it is what was seen in a window of that size.
   */
  const settled = (size = null, least = 3, most = 2000) => new Promise((done, fail) => {
    const until = count + most;
    waiting.push(() => {
      const mine = frames.filter((f) => f.told && (!size || (f.w === size[0] && f.h === size[1])));
      const last = mine.slice(-least);
      if (last.length === least && last.every((f) => shape(f) === shape(last[0])) && goesOn().length === 0) {
        frames = [];
        done(kept(mine));
        return true;
      }
      if (count < until) return false;
      fail(new Error(`The table does not come to rest at ${innerWidth} by ${innerHeight}.`));
      return true;
    });
  });

  // ---------- a movement, looked at by its own time ----------

  /** Stops every movement at its beginning and goes through it in equal steps, so a slow frame changes nothing. */
  async function through(step = 20) {
    const ending = () => document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    for (let n = 0; n < 20 && ending().length === 0; n += 1) await after(1);
    await after(5); // what begins a moment after the first one belongs to it
    const all = ending();
    const ends = Math.max(0, ...all.map((a) => a.effect.getComputedTiming().endTime));
    all.forEach((a) => a.pause());
    const path = [];
    for (let at = 0; at <= ends; at += step) {
      all.forEach((a) => (a.currentTime = Math.min(at, a.effect.getComputedTiming().endTime - 0.01)));
      path.push(now());
    }
    all.forEach((a) => a.finish());
    path.push(now());
    return path;
  }

  function now() {
    const out = {};
    for (const [name, selector] of Object.entries(THINGS)) {
      const r = find(selector)?.getBoundingClientRect();
      if (r) out[name] = [r.x, r.y, r.width, r.height].map(round);
    }
    return out;
  }

  // ---------- what is cut off, covered or soft ----------

  const PRESSED = 'button, a[href], textarea, input, select, [role="button"], [role="switch"], [role="separator"]';
  const name = (e) => {
    const kind = e.id ? `#${e.id}` : e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : '';
    const words = (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${e.tagName.toLowerCase()}${/^#.*_r_/.test(kind) ? '' : kind} "${words}"`;
  };
  const meet = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const wide = (r) => r.right - r.left;
  const high = (r) => r.bottom - r.top;
  const HEARD = '.sr-only, [aria-hidden="true"], [inert], .skips';
  // Of the boards that hang at the edge of the window only their own edge is meant to be seen.
  const HANGS = '.rail';

  /** What of an element can be seen, and whether something that does not scroll has cut it. */
  function seen(e) {
    const whole = e.getBoundingClientRect();
    let left = { left: whole.left, top: whole.top, right: whole.right, bottom: whole.bottom };
    let cut = false;
    for (let up = e.parentElement; up && up !== document.documentElement; up = up.parentElement) {
      const { overflowX: x, overflowY: y, clipPath } = getComputedStyle(up);
      if (clipPath === 'inset(50%)') return { left: { left: 0, top: 0, right: 0, bottom: 0 }, cut: false, scrolls: false }; // only read out
      if (x === 'visible' && y === 'visible') continue;
      const box = up.getBoundingClientRect();
      const next = meet(left, { left: x === 'visible' ? -1e9 : box.left, right: x === 'visible' ? 1e9 : box.right, top: y === 'visible' ? -1e9 : box.top, bottom: y === 'visible' ? 1e9 : box.bottom });
      const scrolls = (/auto|scroll/.test(x) && up.scrollWidth > up.clientWidth) || (/auto|scroll/.test(y) && up.scrollHeight > up.clientHeight);
      if (scrolls && (wide(next) < wide(left) - 1 || high(next) < high(left) - 1)) return { left: next, cut: false, scrolls: true };
      cut ||= wide(next) < wide(left) - 1 || high(next) < high(left) - 1;
      left = next;
    }
    const page = document.documentElement;
    const window_ = page.hasAttribute('data-scrolls') ? { left: 0, top: -1e9, right: page.clientWidth, bottom: 1e9 } : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const next = meet(left, window_);
    cut ||= wide(next) < wide(left) - 1 || high(next) < high(left) - 1;
    return { left: next, cut, scrolls: false };
  }

  function look() {
    const found = [];
    const add = (what, e, by) => found.push(by ? `${what}: ${name(e)} by ${name(by)}` : `${what}: ${name(e)}`);
    const page = document.documentElement;
    if (page.scrollWidth > page.clientWidth) found.push(`sideways: ${page.scrollWidth - page.clientWidth} px`);
    let press = 0;
    for (const e of document.querySelectorAll(PRESSED)) {
      if (!inSight(e) || e.closest('.sr-only, [inert], [popover]:not(:popover-open), .skips')) continue;
      const { left: r, cut, scrolls } = seen(e);
      if (wide(r) < 2 || high(r) < 2) {
        if (cut && !scrolls && e.getBoundingClientRect().width > 0) add('gone', e);
        continue;
      }
      press += 1;
      if (cut && !e.closest(HANGS)) add('cut', e);
      // In the middle, and at the middle of each side: the corner of a round button is not the button.
      const [dx, dy, mx, my] = [Math.min(4, wide(r) / 3), Math.min(4, high(r) / 3), (r.left + r.right) / 2, (r.top + r.bottom) / 2];
      for (const [x, y] of [[mx, my], [r.left + dx, my], [r.right - dx, my], [mx, r.top + dy], [mx, r.bottom - dy]]) {
        const over = document.elementFromPoint(x, y);
        if (!over || e.contains(over) || over.contains(e) || over.closest('label')?.contains(e)) continue;
        add('covered', e, over);
        break;
      }
    }
    const texts = [];
    const walk = document.createTreeWalker(document.querySelector('.cc.app') ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const e = node.parentElement;
      if (!node.data.trim() || !e || !inSight(e) || e.closest(HEARD)) continue;
      const style = getComputedStyle(e);
      const range = document.createRange();
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
      if (boxes.length === 0) continue;
      const { left: r, cut } = seen(e);
      if (wide(r) < 2 || high(r) < 2) continue;
      if (cut && style.textOverflow !== 'ellipsis') add('words cut', e);
      if (style.overflowX !== 'visible' && style.textOverflow !== 'ellipsis' && !/auto|scroll/.test(style.overflowX) && e.scrollWidth > e.clientWidth + 1) add('words cut', e);
      for (const box of boxes) {
        const b = meet(box, r);
        if (wide(b) > 1 && high(b) > 1) texts.push({ e, b });
      }
    }
    for (let i = 0; i < texts.length; i += 1) {
      for (let j = i + 1; j < texts.length; j += 1) {
        const [one, two] = [texts[i], texts[j]];
        if (one.e === two.e || one.e.contains(two.e) || two.e.contains(one.e)) continue;
        const both = meet(one.b, two.b);
        // A line of text has some air over and under its letters.
        if (wide(both) > 2 && high(both) > 0.45 * Math.min(high(one.b), high(two.b))) add('words on words', one.e, two.e);
      }
    }
    const board = find(THINGS.board)?.getBoundingClientRect();
    if (board && (Math.abs(board.width - board.height) > 0.01 || Math.abs(board.width / 8 - Math.round(board.width / 8)) > 0.01)) found.push(`not square: ${round(board.width)} by ${round(board.height)}`);
    for (const [what, r] of Object.entries(now())) {
      if (what === 'title' || what === 'box') continue;
      if (r.some((x) => Math.abs(x * devicePixelRatio - Math.round(x * devicePixelRatio)) > 0.02)) found.push(`soft: ${what}`);
    }
    return { found: [...new Set(found)].sort(), press, words: texts.length };
  }

  // ---------- the coach ----------

  const say = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let changed = 0; // when something in the page did, by its clock
  const talk = { every: 0, given: 0, whole: 0, held: false };
  const ask = window.fetch.bind(window);

  /** Until what came last is on the page, and for so many frames after it: a piece that shows nothing is not waited for. */
  const drawnFor = async (many) => {
    const [had, from] = [changed, count];
    while (changed === had && count - from < 12) await after(1);
    await after(many);
  };

  /** An answer of the coach as docs/api.md has it: a piece in each so many frames, or all of it at once. */
  function answer(id, text) {
    const bytes = new TextEncoder();
    const parts = talk.every === 0 ? [text] : (text.match(/[\s\S]{1,12}/g) ?? []);
    Object.assign(talk, { given: 0, whole: parts.length });
    const body = new ReadableStream({
      start(out) {
        out.enqueue(bytes.encode(say('session', { session_id: id, turn: talk.whole + 1 })));
        const next = () => {
          if (talk.held) return void after(1).then(next);
          if (talk.given < parts.length) {
            out.enqueue(bytes.encode(say('text_delta', { text: parts[talk.given] })));
            talk.given += 1;
            drawnFor(Math.max(1, talk.every)).then(next);
          } else {
            out.enqueue(bytes.encode(say('done', {})));
            out.close();
          }
        };
        after(3).then(next);
      },
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }

  const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (what, init) => {
    const { pathname } = new URL(typeof what === 'string' ? what : (what.url ?? String(what)), location.href);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (pathname === '/api/chat' && method === 'POST') {
      const { message } = JSON.parse(init.body);
      const key = Object.keys(given.answers ?? {}).find((question) => question === message) ?? null;
      if (key === null) throw new Error(`No answer is kept for "${message}".`);
      return answer(`measured-${Object.keys(given.answers).indexOf(key)}`, given.answers[key]);
    }
    const [, id, rest] = /^\/api\/chat\/measured-(\d+)(\/.*)?$/.exec(pathname) ?? [];
    if (id === undefined) return ask(what, init);
    if (rest || method !== 'GET') return json({ ok: true, heard: null });
    const [message, text] = Object.entries(given.answers)[Number(id)];
    const turn = { id: 1, message, board: null, status: 'done', events: [{ event: 'text_delta', data: { text } }], created_at: given.day, heard: null };
    return json({ session_id: `measured-${id}`, turns: [turn] });
  };

  // ---------- Stockfish ----------

  // What the real one says to a question is kept the first time, and said again in the same words ever after, a line in
  // each frame. It looks less deep than the app asks, because the time that takes is not what is measured.
  const known = given.stockfish ?? {};
  const heard = {};
  const RealWorker = window.Worker;
  let busy = 0;
  window.Worker = function Worker(url, options) {
    if (!String(url).includes('/engine/')) return new RealWorker(url, options);
    let real = null;
    let [set, at, asked, turn, cut] = [{}, '', null, 0, false];
    const out = { onmessage: null, onerror: null, terminate: () => (real?.terminate(), (turn += 1)) };
    const tell = (data) => out.onmessage?.({ data });
    const begin = () => {
      real = new RealWorker(url, options);
      real.onerror = (event) => out.onerror?.(event);
      real.onmessage = ({ data }) => {
        const text = String(data);
        if (!asked || !/^(info .* pv |bestmove )/.test(text)) return;
        heard[asked].push(text);
        if (text.startsWith('bestmove')) {
          if (cut) delete heard[asked];
          [asked, busy, cut] = [null, busy - 1, false];
        }
        // The app may ask for the next one while it hears this.
        tell(text);
      };
      real.postMessage('uci');
      real.postMessage('isready');
    };
    const again = (said) => {
      const mine = (turn += 1);
      busy += 1;
      let line = 0;
      const next = () => {
        if (mine !== turn) return void (busy -= 1);
        tell(said[line]);
        line += 1;
        if (line < said.length) after(1).then(next);
        else busy -= 1;
      };
      after(1).then(next);
    };
    out.postMessage = (message) => {
      if (message === 'uci') return void setTimeout(() => tell('uciok'));
      if (message === 'isready') return void setTimeout(() => tell('readyok'));
      if (message.startsWith('setoption')) {
        const [, option, value] = /name (.+) value (.+)/.exec(message);
        set = { ...set, [option]: value };
        return undefined;
      }
      if (message.startsWith('position')) return void (at = message);
      if (message === 'stop') {
        if (asked) {
          cut = true;
          real.postMessage('stop');
        } else if (busy) {
          turn += 1;
          setTimeout(() => tell('bestmove 0000'));
        }
        return undefined;
      }
      if (!message.startsWith('go')) return undefined;
      const question = `${url} ${JSON.stringify(Object.entries(set).sort())} ${at} ${message}`;
      const said = known[question] ?? (heard[question]?.at(-1)?.startsWith('bestmove') ? heard[question] : null);
      if (said) return again(said);
      if (!real) begin();
      asked = question;
      heard[question] = [];
      busy += 1;
      for (const [option, value] of Object.entries(set)) real.postMessage(`setoption name ${option} value ${value}`);
      real.postMessage(at);
      real.postMessage(message.replace(/depth (\d+)/, (_, depth) => `depth ${Math.min(12, depth)}`));
      return undefined;
    };
    return out;
  };

  // ---------- when nothing is on its way any more ----------

  const asking = [];
  const count_ = window.fetch;
  window.fetch = (...all) => {
    const one = String(all[0]?.url ?? all[0]);
    asking.push(one);
    return count_(...all).finally(() => asking.splice(asking.indexOf(one), 1));
  };
  new MutationObserver(() => (changed = performance.now())).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });

  /** Nothing is asked for, Stockfish rests, and the page has not changed for so long. */
  const quiet = (ms = 350, most = 60000) => new Promise((done) => {
    const from = performance.now();
    waiting.push(() => {
      const here = performance.now();
      const rests = document.querySelector('.cc.app main.stage, .cc.app section.leaf') && asking.length === 0 && busy === 0 && here - changed > ms && goesOn().length === 0;
      if (!rests && here - from < most) return false;
      done(rests ? 'quiet' : `asking for ${asking.join(' ') || 'nothing'}, busy ${busy}, changed ${Math.round(here - changed)} ms ago, ${goesOn().length} movements`);
      return true;
    });
  });

  // ---------- what comes and goes in the page ----------

  let comings = null;
  const drawn = {
    start() {
      const out = { came: 0, went: 0, written: 0 };
      const watch = new MutationObserver((all) => all.forEach(({ type, addedNodes, removedNodes }) => {
        if (type === 'characterData') out.written += 1;
        out.came += addedNodes.length;
        out.went += removedNodes.length;
      }));
      watch.observe(document.querySelector('[data-sheet="talk"]') ?? document.body, { subtree: true, childList: true, characterData: true });
      comings = { out, watch };
    },
    stop() {
      comings.watch.disconnect();
      return comings.out;
    },
  };

  const slow = { all: [] };
  if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => slow.all.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.blockingDuration)]))).observe({ type: 'long-animation-frame', buffered: true });
  }

  window.__measure = {
    after, settled, quiet, through, now, look, drawn, talk, heard, slow,
    start(options = {}) {
      frames = [];
      const lines = [...(find('.talk')?.querySelectorAll('p, li, h3') ?? [])];
      const scroller = find('.talk')?.parentElement?.getBoundingClientRect();
      // The line that somebody reads: the first whole one in sight.
      const line = options.line && scroller ? lines.find((e) => e.getBoundingClientRect().top >= scroller.top) : null;
      on = { ...options, line };
    },
    /** What was seen since it was started, or since `settled`. */
    stop() {
      on = null;
      return kept(frames.filter((f) => f.told));
    },
  };
})();
