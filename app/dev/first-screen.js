// Puts the first screen into the page that Expo has exported: the frames of src/features/desktop/early/frames.tsx as our own
// components draw them, the script that lays them (early/draw.ts), and every style inside the page, so that nothing has to
// be fetched before something is seen. docs/desktop-ux.md has what somebody who changes a component must know.
const { readFileSync } = require('node:fs');
const { join, posix, relative, sep } = require('node:path');

const { JSDOM } = require('jsdom');
const terser = require('terser');

const { compiled, fileOf, src, takeTheApp } = require('./load-app');

const early = join(src, 'features', 'desktop', 'early');

// ---------- the frames ----------

/** A window for the components to ask what they ask at once: how large it is, and what is kept. Nothing is, so nothing is anybody's. */
function openWindow() {
  const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  window.matchMedia = (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} });
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.visualViewport = null;
  for (const name of Object.getOwnPropertyNames(window)) if (!(name in globalThis)) globalThis[name] = window[name];
  globalThis.window = window;
  globalThis.document = window.document;
  return window;
}

/** What only a hand, a screen reader or a program has a use for, and what stands under other names on every page. */
const UNSEEN = '.sr-only, .skips, .grid, .grip, [popover], link, script, template';
const UNREAD = /^(id|for|name|title|role|tabindex|autocomplete|autocapitalize|autocorrect|enterkeyhint|maxlength|popovertarget|draggable|inert|data-(tip|key|testid|fen|board|ahead).*|aria-(label|labelledby|description|describedby|controls|haspopup|hidden|live|orientation|value.*))$/;

/** Takes away what nobody sees of a drawn page. */
function clear(node) {
  for (const one of node.querySelectorAll(UNSEEN)) one.remove();
  for (const one of [node, ...node.querySelectorAll('*')]) {
    for (const { name } of [...one.attributes]) if (UNREAD.test(name)) one.removeAttribute(name);
  }
}

/** Says of everything on a board which square it stands on, in place of how far that is on the board that was drawn here. */
function place(node) {
  for (const wrap of node.querySelectorAll('.board-wrap')) {
    const cell = parseFloat(wrap.style.width) / 8;
    wrap.removeAttribute('style');
    for (const one of wrap.querySelectorAll('[style*="translate"]')) {
      const [x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(one.style.transform).slice(1).map((far) => Number(far) / cell);
      one.removeAttribute('style');
      one.setAttribute('data-at', `${x} ${y}`);
    }
    // One of each piece and of each mark: draw.ts puts as many of them on the board as there are.
    for (const one of wrap.querySelectorAll('.pc')) {
      const image = one.querySelector('img');
      one.removeAttribute('data-on');
      one.setAttribute('data-piece', /([wb][PNBRQK])\.svg/.exec(image.getAttribute('src'))[1]);
      // They are small, and seen before the app can be, so they do not wait behind it.
      image.setAttribute('fetchpriority', 'high');
    }
    for (const one of wrap.querySelectorAll('.under > .sq')) one.setAttribute('data-mark', one.classList[1]);
  }
}

/** Leaves of a thing only what it stands on: nobody knows yet what will be on it. */
function bare(node) {
  if (node.matches('[data-ground]') && node.matches('[data-thing]')) return node.replaceChildren();
  for (const one of [...node.children]) {
    if (one.matches('.ground')) continue;
    if (one.matches('[data-ground]')) for (const inside of [...one.children]) inside.matches('.ground') || inside.remove();
    else if (one.querySelector('[data-ground]')) bare(one);
    else one.remove();
  }
}

/** The start of the app with the board as a pattern, and each thing of the table that it can have. */
function appFrame(app, page, rest) {
  const things = (node) => new Map([...node.querySelectorAll('[data-thing]')].map((one) => [one.dataset.thing, one]));
  const [here, there] = [things(app), things(page)];
  const board = here.get('board');
  for (const one of board.querySelectorAll('.side-line')) one.remove();
  board.querySelector('.on-stage').removeAttribute('data-names');
  for (const one of board.querySelectorAll('.shares > b, .engine > span')) one.replaceChildren();
  const seen = new Set();
  for (const one of board.querySelectorAll('[data-piece]')) {
    if (seen.has(one.dataset.piece)) one.remove();
    seen.add(one.dataset.piece);
  }
  const marks = new Map([...rest.querySelectorAll('[data-mark]')].map((one) => [one.dataset.mark, one]));
  board.querySelector('.under').replaceChildren(...marks.values());
  const others = ['leaf', 'talk', 'score', 'list', 'pill'].flatMap((name) => here.get(name) ?? there.get(name) ?? []);
  for (const one of others) bare(one);
  const all = [board, ...others, ...rest.querySelectorAll('.tongue')];
  app.replaceChildren(...all.map((one) => one.cloneNode(true)));
  return app;
}

/** Every frame by its name, as HTML, and what draw.ts is told besides. */
function drawFrames() {
  const window = openWindow();
  takeTheApp();
  const React = require('react');
  const runtime = require('react/jsx-runtime');
  const { renderToStaticMarkup } = require('react-dom/server');
  // There is no server here and nothing to agree with later, so what a browser would read first is what is drawn.
  const { useSyncExternalStore } = React;
  React.useSyncExternalStore = (subscribe, read) => useSyncExternalStore(subscribe, read, read);

  const { SCENES, WINDOWS, thingOf, told } = require(join(early, 'frames.tsx'));
  const { onViewport } = require(join(src, 'features', 'desktop', 'shell', 'viewport.ts'));
  // An element that is a thing of the table says which one.
  for (const name of ['jsx', 'jsxs']) {
    const make = runtime[name];
    runtime[name] = (type, props, key) => {
      const thing = typeof type === 'string' && typeof props.ref === 'function' ? thingOf(props.ref) : null;
      return make(type, thing ? { ...props, 'data-thing': thing } : props, key);
    };
  }

  const drawn = {};
  for (const scene of ['app', 'first', 'signIn', 'rest', 'page']) {
    for (const [hold, [width, height]] of Object.entries(WINDOWS)) {
      Object.assign(window, { innerWidth: width, innerHeight: height });
      onViewport(() => undefined)();
      const box = window.document.createElement('div');
      box.innerHTML = renderToStaticMarkup(SCENES[scene]());
      clear(box);
      place(box);
      drawn[`${scene}-${hold}`] = scene === 'rest' ? box : box.querySelector('.app');
    }
  }
  const frames = {};
  for (const hold of Object.keys(WINDOWS)) {
    frames[`app-${hold}`] = appFrame(drawn[`app-${hold}`], drawn[`page-${hold}`], drawn[`rest-${hold}`]).outerHTML;
    for (const scene of ['first', 'signIn']) frames[`${scene}-${hold}`] = drawn[`${scene}-${hold}`].outerHTML;
  }
  return { frames, told: told() };
}

// ---------- the script ----------

/** Of the packages only React is named by what draw.ts imports, for parts of those files that nothing here uses. */
const STAND_INS = { react: 'module.exports = {};' };

/** draw.ts and everything it imports, as one small script. */
async function packScript() {
  const names = new Map();
  const parts = [];
  const add = (path) => {
    if (names.has(path)) return names.get(path);
    const name = names.size;
    names.set(path, name);
    const text = path in STAND_INS ? STAND_INS[path] : compiled(path).replace(/\brequire\("([^"]+)"\)/g, (_, wanted) => `need(${add(fileOf(wanted, path) ?? known(wanted, path))})`);
    parts[name] = `function (module, exports) {${text}\n}`;
    return name;
  };
  const known = (wanted, path) => {
    if (wanted in STAND_INS) return wanted;
    throw new Error(`The first screen imports ${wanted}, by way of ${posix.join(...relative(src, path).split(sep))}. That is too much to have in the page.`);
  };
  add(join(early, 'draw.ts'));
  const all = `(function () { var made = []; var parts = [${parts.join(',\n')}]; function need(name) { if (!made[name]) { made[name] = { exports: {} }; parts[name](made[name], made[name].exports); } return made[name].exports; } need(0).begin(); })();`;
  const { code } = await terser.minify(all, { compress: { passes: 2 }, mangle: true, format: { inline_script: true } });
  return code;
}

// ---------- the page ----------

const SHEET = /(?:<link rel="preload" href="[^"]+\.css" as="style">\s*)?<link rel="stylesheet" href="(\/_expo\/[^"]+\.css)">\s*/g;

/** The page with every style sheet inside it, in the order that it named them. `read` gives a file of the export. */
function withStyles(page, read) {
  const sheets = [...page.matchAll(SHEET)].map(([, href]) => read(href));
  if (sheets.length === 0) throw new Error('The page names no style sheet.');
  const css = sheets.join('\n');
  // What a sheet fetches by a place beside itself would be looked for beside the page. A `#` is inside of a picture.
  if (/<\/style/i.test(css) || /url\(["']?(?!["']?(data:|\/|#|%23))/.test(css)) throw new Error('A style sheet cannot stand in the page as it is.');
  return page.replace(SHEET, '').replace('</head>', () => `<style>${css}</style></head>`);
}

/** What is otherwise on the first screen than in the app, which has a hand on what is seen, and has measured it. */
const OWN = [
  // Nothing moves: the app under it is where it will be from its first moment.
  '#first-screen *{animation:none!important;transition:none!important}',
  // The bar is as long as what is on it. Without anything on it, it is as long as its place.
  '#first-screen [data-thing]>.pill>.ground{inset:0;width:auto;border-radius:inherit}',
  '#first-screen[data-waits] .pc{visibility:hidden}',
  // The app shows a sign that something loads only when that takes a while.
  '#first-screen .skeleton{visibility:hidden}',
  // The app puts the cursor into the field of the sign-in page. Here the edge of it is lit already.
  '#first-screen .first .entry>.box{box-shadow:inset 0 0 0 1.5px var(--ink-3)}',
].join('');

const attribute = (value) => JSON.stringify(value).replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('<', '&lt;');

/** The page with its first screen. */
async function withFirstScreen(page, read) {
  const { frames, told } = drawFrames();
  const script = await packScript();
  const parts = Object.entries(frames).map(([name, html], at) => {
    const says = at === 0 ? Object.entries(told).map(([key, value]) => ` data-${key}='${attribute(value)}'`).join('') : '';
    return `<template data-frame="${name}"${says}>${html}</template>`;
  });
  const root = '<div id="root"></div>';
  if (!page.includes(root)) throw new Error('The page has no place for the app.');
  const all = `${root}\n    <div id="first-screen" inert aria-hidden="true"></div>\n    <style>${OWN}</style>\n   ${parts.join('\n    ')}\n    <script>${script}</script>`;
  return withStyles(page, read).replace(root, () => all);
}

module.exports = { withFirstScreen };

// By itself it gives the page to look at: node dev/first-screen.js <folder of an export>
if (require.main === module) {
  const folder = process.argv[2];
  const read = (path) => readFileSync(join(folder, path), 'utf8');
  withFirstScreen(read('index.html'), read).then((page) => {
    process.stdout.write(page, () => process.exit(0));
  });
}
