// What a person could see, press or hear of on the page now, as plain data. It changes nothing on the page.
// checks.py says what is wrong with it, and player.py finds the thing to press again by the number it has here.
() => {
  const W = innerWidth, H = innerHeight;
  const round = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  const styles = new Map();
  const styleOf = (el) => styles.get(el) ?? (styles.set(el, getComputedStyle(el)), styles.get(el));
  // Heads and words that only a screen reader has are cut away to nothing, and so is all that is in them.
  const forEars = (el) => { for (let at = el; at; at = at.parentElement) if (styleOf(at).clipPath === 'inset(50%)') return true; return false; };
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) && !forEars(el);
  const isHeard = (el) => !el.closest('[inert], [aria-hidden="true"], [aria-hidden=""]');
  const scrolls = (el, way) => {
    const s = styleOf(el);
    const how = way === 'x' ? s.overflowX : s.overflowY;
    const more = way === 'x' ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;
    return /auto|scroll/.test(how) && more;
  };
  // A thing on the way out or in is not judged: it is gone, or there, in a moment.
  const moving = new Set(document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.effect?.target).filter(Boolean));
  const isMoving = (el) => { for (let at = el; at; at = at.parentElement) if (moving.has(at)) return true; return false; };

  /** The part of a box that is left of it after every area that cuts it, and whether one of them can be scrolled to it. */
  const within = (el, box, itself = false) => {
    let { left, top, right, bottom } = box, canScroll = false;
    for (let at = itself ? el : el.parentElement; at; at = at.parentElement) {
      const s = styleOf(at);
      if (scrolls(at, 'x') || scrolls(at, 'y')) canScroll = true;
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.includes('paint')) {
        if (at === document.body || at === document.documentElement) continue;
        const r = at.getBoundingClientRect();
        if (s.overflowX !== 'visible') { left = Math.max(left, r.left); right = Math.min(right, r.right); }
        if (s.overflowY !== 'visible') { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
      }
      if (s.position === 'fixed') break;
    }
    const page = document.scrollingElement;
    if (page.scrollHeight > page.clientHeight + 1) canScroll = true;
    return { left, top, right, bottom, canScroll };
  };

  const wordsOf = (el) => {
    let out = '';
    const go = (node) => {
      if (node.nodeType === 3) out += node.data;
      else if (node.nodeType === 1) {
        if (node.getAttribute('aria-hidden') === 'true' || node.getAttribute('aria-hidden') === '' || styleOf(node).display === 'none') return;
        if (node.hasAttribute('aria-label')) { out += ` ${node.getAttribute('aria-label')} `; return; }
        if (node.tagName === 'IMG') { out += ` ${node.alt} `; return; }
        const own = styleOf(node).display;
        if (own !== 'inline') out += ' ';
        node.childNodes.forEach(go);
        if (own !== 'inline') out += ' ';
      }
    };
    el.childNodes.forEach(go);
    return out;
  };
  const tidy = (text) => text.replace(/\s+/g, ' ').trim();
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    if (by) { const said = tidy(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')); if (said) return said; }
    if (tidy(el.getAttribute('aria-label') ?? '')) return tidy(el.getAttribute('aria-label'));
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return tidy([...(el.labels ?? [])].map((l) => l.textContent).join(' ')) || tidy(el.placeholder ?? '') || tidy(el.title ?? '');
    return tidy(wordsOf(el)) || tidy(el.title ?? '');
  };
  const roleOf = (el) => el.getAttribute('role') ?? { BUTTON: 'button', A: 'link', TEXTAREA: 'text', SELECT: 'select', SUMMARY: 'button' }[el.tagName] ?? (el.tagName === 'INPUT' ? (/^(checkbox|radio|range|button|submit|file)$/.test(el.type) ? el.type : 'text') : 'thing');

  // A menu, a list or a window that is open lies over things on purpose, and so do a tip and a hanging board that comes down.
  const layers = [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="listbox"], select:open, dialog[open], .unfold')].filter((el) => seen(el) && !el.closest('[inert]'));
  const isUnder = (el) => layers.length > 0 && !layers.some((layer) => layer.contains(el));
  const PASSING = '[role="tooltip"], .tip, .rail, .toast';
  const onTop = (el, x, y) => {
    const hit = document.elementFromPoint(x, y);
    return !hit || el.contains(hit) || hit.contains(el) || hit.closest('label')?.control === el || hit.closest(PASSING) ? null : hit;
  };
  // What floats over a list, such as its head or a round button at its foot, stays while the rows go by under it. The list
  // has to be able to go far enough that the row comes out.
  const passes = (el, hit) => {
    let list = el.parentElement, floats = hit;
    while (list && !scrolls(list, 'y')) list = list.parentElement;
    list ??= document.scrollingElement;
    if (list.scrollHeight <= list.clientHeight + 1) return false;
    while (floats && floats !== list && !/sticky|absolute|fixed/.test(styleOf(floats).position)) floats = floats.parentElement;
    if (!floats || floats === list || floats.contains(el)) return false;
    const [r, over] = [el.getBoundingClientRect(), floats.getBoundingClientRect()];
    return r.bottom - over.top < list.scrollHeight - list.clientHeight - list.scrollTop || over.bottom - r.top < list.scrollTop;
  };
  const called = (el) => {
    const at = el.closest('button, a, [role], [data-sheet], [class]') ?? el;
    return tidy(nameOf(at)).slice(0, 50) || at.getAttribute('class')?.split(' ')[0] || at.tagName.toLowerCase();
  };

  // ---------- what can be pressed ----------
  const PRESS = 'button, a[href], input, textarea, select, summary, [role="button"], [role="switch"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="checkbox"], [role="radio"], [role="slider"], [role="separator"][tabindex], [tabindex="0"]';
  const all = [...document.querySelectorAll(PRESS)];
  const controls = [];
  all.forEach((el, id) => {
    if (el.getAttribute('role') === 'gridcell' || !seen(el) || el.closest('[inert]')) return;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return;
    const s = styleOf(el);
    const cut = within(el, box);
    const w = Math.min(cut.right, W) - Math.max(cut.left, 0), h = Math.min(cut.bottom, H) - Math.max(cut.top, 0);
    const inSight = w > 1 && h > 1;
    const one = {
      id, role: roleOf(el), name: nameOf(el), box: round(box), heard: isHeard(el), moving: isMoving(el), scrolls: cut.canScroll, inSight,
      off: el.disabled || el.getAttribute('aria-disabled') === 'true' || undefined,
      on: ['aria-selected', 'aria-checked', 'aria-pressed', 'aria-current', 'aria-expanded'].map((a) => el.getAttribute(a)).find((v) => v !== null && v !== 'false') ?? undefined,
      href: el.tagName === 'A' ? el.getAttribute('href') : undefined,
      area: el.closest('[data-sheet], .leaf, .rail, .pill-place, .unfold, dialog, [role="menu"]')?.getAttribute?.('data-sheet') ?? el.closest('.leaf, .pill-place, .unfold, dialog, [role="menu"]')?.className?.toString().split(' ')[0] ?? '',
      // The part of it that can be seen, where nothing can be scrolled to bring in the rest.
      left: cut.canScroll ? undefined : [Math.max(0, Math.round(w)), Math.max(0, Math.round(h))],
    };
    if (inSight && s.pointerEvents !== 'none') {
      const x = Math.max(cut.left, 0), y = Math.max(cut.top, 0);
      const spots = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]].map(([a, b]) => [x + a * w, y + b * h]);
      const hits = spots.map(([a, b]) => onTop(el, a, b));
      one.under = hits.every(Boolean) && !isUnder(el) && !hits.every((hit) => passes(el, hit)) ? called(hits[0]) : undefined;
      const free = hits.findIndex((hit) => !hit);
      if (free >= 0) one.at = spots[free].map(Math.round);
      // Its middle is under something, or most of it is scrolled away.
      if (free > 2 || (cut.canScroll && (h < box.height * 0.6 || w < box.width * 0.6))) one.edge = true;
    } else if (inSight) one.dead = true;
    controls.push(one);
  });

  // ---------- words that are cut off, or lie over others ----------
  const cutWords = [], lines = [], read = [];
  /** The words of a text that lie open in the window: all of them, or those on the lines that are not cut away. */
  const open = (node, el, boxes) => {
    const lies = (r) => {
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2], cut = within(el, r, true);
      if (x < 0 || y < 0 || x > W || y > H || x < cut.left || x > cut.right || y < cut.top || y > cut.bottom) return false;
      const hit = document.elementFromPoint(x, y);
      return !!hit && (el.contains(hit) || hit.contains(el));
    };
    const there = boxes.map(lies);
    if (there.every(Boolean) || !there.some(Boolean)) return there[0] ? tidy(node.data) : '';
    const range = document.createRange();
    return [...node.data.matchAll(/\S+/g)].filter(({ 0: word, index }) => {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      return lies(range.getBoundingClientRect());
    }).map(([word]) => word).join(' ');
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = tidy(node.data);
    const el = node.parentElement;
    if (words.length < 2 || !el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(el.tagName) || !seen(el) || el.closest('[inert]') || isMoving(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (boxes.length === 0) continue;
    // The nearest thing that cuts these words without a way to scroll to the rest and without dots at the end.
    let [dots, cutter] = [false, null];
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      const s = styleOf(at);
      if (s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none')) dots = true;
      const [x, y] = [s.overflowX !== 'visible', s.overflowY !== 'visible'];
      if (!x && !y) continue;
      if (scrolls(at, 'x') || scrolls(at, 'y') || /auto|scroll/.test(s.overflowX + s.overflowY)) break;
      const r = at.getBoundingClientRect();
      if (r.width < 3 || r.height < 3) { cutter = null; break; }
      // What is out of sight as a whole is hidden, not cut: a head that only a screen reader has, a sheet that is put away.
      const worst = boxes.map((b) => {
        const [l, up, rr, foot] = [x ? Math.max(b.left, r.left) : b.left, y ? Math.max(b.top, r.top) : b.top, x ? Math.min(b.right, r.right) : b.right, y ? Math.min(b.bottom, r.bottom) : b.bottom];
        return { left: (Math.max(0, rr - l) * Math.max(0, foot - up)) / (b.width * b.height), by: Math.round(Math.max(b.width - (rr - l), b.height - (foot - up))) };
      }).filter(({ left }) => left > 0.15).sort((p, q) => p.left - q.left)[0];
      if (!worst) { dots = true; break; }
      if (worst.left < 0.88 && worst.by > 2) { cutter = { by: worst.by, thing: called(at) }; break; }
    }
    const first = boxes[0], sight = open(node, el, boxes);
    if (sight) read.push(sight);
    if (cutter && !dots) cutWords.push({ words: words.slice(0, 80), by: cutter.by, box: round(first) });
    for (const b of boxes) {
      const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
      if (cx < 0 || cy < 0 || cx > W || cy > H) continue;
      const clip = within(el, b, true);
      if (cx < clip.left || cx > clip.right || cy < clip.top || cy > clip.bottom || el.closest(PASSING) || isUnder(el)) continue;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && (hit === el || el.contains(hit) || hit.contains(el))) lines.push({ words, b: { left: Math.max(b.left, clip.left), right: Math.min(b.right, clip.right), top: Math.max(b.top, clip.top), bottom: Math.min(b.bottom, clip.bottom), height: b.height }, el });
    }
  }
  // Words on a ground of their own cover what is under them, and cannot be mixed up with it.
  const hasGround = (el, top) => { for (let at = el; at && at !== top; at = at.parentElement) { const s = styleOf(at); if (s.backgroundImage !== 'none' || !/^rgba\(.*, 0(\.[0-4]\d*)?\)$|^transparent$/.test(s.backgroundColor)) return true; } return false; };
  const shared = (a, b) => { let at = a; while (at && !at.contains(b)) at = at.parentElement; return at; };
  const over = [];
  for (let i = 0; i < lines.length && over.length < 5; i++) for (let j = i + 1; j < lines.length; j++) {
    const [p, q] = [lines[i], lines[j]];
    if (p.el === q.el || p.el.contains(q.el) || q.el.contains(p.el)) continue;
    const w = Math.min(p.b.right, q.b.right) - Math.max(p.b.left, q.b.left), h = Math.min(p.b.bottom, q.b.bottom) - Math.max(p.b.top, q.b.top);
    if (w < 5 || h < 0.45 * Math.min(p.b.height, q.b.height)) continue;
    const top = shared(p.el, q.el);
    if (!hasGround(p.el, top) && !hasGround(q.el, top)) over.push([p.words.slice(0, 60), q.words.slice(0, 60)]);
  }

  // ---------- pictures that stick out of what they lie on ----------
  const sticks = [];
  for (const img of document.querySelectorAll('img')) {
    if (img.closest('.pc, [inert]') || !seen(img) || isMoving(img) || isUnder(img)) continue;
    const r = img.getBoundingClientRect();
    if (r.width < 4 || r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;
    let card = img.parentElement;
    while (card && card !== document.body && !(hasGround(card, card.parentElement) && card.clientWidth > 90)) card = card.parentElement;
    if (!card || card === document.body) continue;
    const c = card.getBoundingClientRect(), cut = within(img, r);
    const by = Math.round(Math.max(Math.min(r.right, cut.right) - c.right, c.left - Math.max(r.left, cut.left)));
    if (by > 2 && !sticks.some((s) => s.of === called(img.parentElement))) sticks.push({ of: called(img.parentElement), by, card: called(card) });
  }

  // ---------- the boards one can play on ----------
  // What lies over the whole board and cannot be seen: the pieces are there, and no hand gets to them.
  const glass = (el, box) => {
    if (layers.length > 0) return undefined;
    const hits = [];
    for (const a of [0.2, 0.5, 0.8]) for (const b of [0.2, 0.5, 0.8]) {
      const [x, y] = [box.left + a * box.width, box.top + b * box.height];
      // Here also something that the board lies in counts: what it draws over its own inside is over the board.
      const hit = x > 0 && y > 0 && x < W && y < H ? document.elementFromPoint(x, y) : null;
      if (hit) hits.push(el.contains(hit) || hit.closest(PASSING) ? null : hit);
    }
    const first = hits[0];
    return hits.length > 3 && hits.every(Boolean) && !hits.some((hit) => hasGround(hit, shared(el, hit))) ? called(first) : undefined;
  };
  const boards = [...document.querySelectorAll('[data-testid="desk-board"]')].filter((el) => seen(el) && !el.closest('[inert]')).map((el) => {
    const box = el.getBoundingClientRect();
    const cells = [...el.querySelectorAll('[data-square]')];
    const turned = cells[0]?.dataset.square === 'h1';
    const cell = box.width / 8;
    return {
      fen: el.dataset.fen ?? '', box: { x: box.left, y: box.top, w: box.width, h: box.height }, turned, busy: el.getAttribute('aria-busy') === 'true',
      name: el.querySelector('[role="grid"]')?.getAttribute('aria-label') ?? '', free: el.querySelector('[role="grid"]')?.getAttribute('aria-readonly') !== 'true',
      inSight: box.top > -box.height / 2 && box.top < H && box.left > -box.width / 2 && box.left < W,
      heard: Object.fromEntries(cells.map((c) => [c.dataset.square, (c.getAttribute('aria-label') ?? '').split(', ')[1] ?? ''])),
      // Whose pieces the hand can take. While the other side thinks a move can be lined up, and then it is not whose turn it is.
      own: ((p) => p && (/^white/.test((el.querySelector(`[data-square="${p.dataset.on}"]`)?.getAttribute('aria-label') ?? '').split(', ')[1] ?? '') ? 'w' : 'b'))(el.querySelector('.pc.mine')) ?? null,
      picked: cells.find((c) => c.getAttribute('aria-selected') === 'true')?.dataset.square ?? null,
      asks: !!el.parentElement?.querySelector('.promotion, [role="dialog"], [role="menu"]'),
      under: glass(el, box),
      pieces: [...el.querySelectorAll('.pc:not(.taken)')].map((p) => {
        const r = p.getBoundingClientRect(), s = getComputedStyle(p), img = p.querySelector('img');
        const col = Math.round((r.left - box.left) / cell), row = Math.round((r.top - box.top) / cell);
        const at = col < 0 || row < 0 || col > 7 || row > 7 ? null : turned ? 'hgfedcba'[col] + (row + 1) : 'abcdefgh'[col] + (8 - row);
        const src = img?.getAttribute('src') ?? '';
        return { on: p.dataset.on, at, off: Math.round(Math.max(Math.abs(r.left - box.left - col * cell), Math.abs(r.top - box.top - row * cell))), art: src.length > 60 ? `${src.length}:${[...src].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)}` : src, there: !!img?.complete && img.naturalWidth > 0, seen: Number(s.opacity) > 0.5 && !p.classList.contains('lifted') };
      }),
      moving: isMoving(el) || [...moving].some((m) => el.contains(m)),
    };
  });

  const focus = document.activeElement;
  const root = document.scrollingElement;
  const shares = [...document.querySelectorAll('.shares')].filter((el) => seen(el) && !el.closest('[inert]')).map((el) => [...el.querySelectorAll('b')].map((b) => tidy(b.textContent)));
  return {
    path: location.pathname, width: W, height: H,
    controls, cutWords, over, sticks, boards, shares,
    read,
    sideways: Math.max(0, root.scrollWidth - root.clientWidth),
    down: scrollY,
    focus: focus && focus !== document.body && focus !== document.documentElement ? { name: focus.dataset?.square ?? nameOf(focus).slice(0, 60), role: roleOf(focus), id: all.indexOf(focus), sight: seen(focus) && !focus.closest('[inert]') } : null,
    waits: [...document.querySelectorAll('.skeleton, [aria-busy="true"]')].filter((el) => seen(el) && !el.closest('[inert]')).length,
    dialog: layers.length > 0,
    said: tidy([...document.querySelectorAll('[role="alert"], [role="status"]')].filter(seen).map((el) => el.textContent).join(' | ')).slice(0, 300),
    words: tidy(document.body.innerText).length,
  };
}
