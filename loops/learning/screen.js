// What somebody sees on the page and can press there, found by what it says and by its role, never by where it is in the
// code: a round may build the page anew. Runs in the page and returns plain data.
() => {
  const wide = window.innerWidth;
  const high = window.innerHeight;
  const inSight = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return null;
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    if (x < 0 || y < 0 || x > wide || y > high) return null;
    const top = document.elementFromPoint(x, y);
    return top && (el.contains(top) || top.contains(el)) ? { x, y } : null;
  };
  // Words count as seen wherever they stand on the page, also under a handle that can be pulled.
  const onPage = (el) => { const box = el.getBoundingClientRect(); return box.width > 1 && box.height > 1 && box.left >= 0 && box.right <= wide + 1 && box.top >= 0 && box.bottom <= high + 1; };
  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const board = [...document.querySelectorAll('[data-testid=desk-board]')].find((one) => one.getBoundingClientRect().width > 150);
  const top = (square) => board?.querySelector(`[data-square=${square}]`)?.getBoundingClientRect().top;
  const frame = document.querySelector('[role=group][aria-label="The board"]');
  // The words between the buttons there: "Black to play and win", "Your move".
  // A phone has them at the head of the talk.
  const told = clean([...document.querySelectorAll('[role=group][aria-label="The board"] span, span.says span')].filter((one) => !one.closest('button, [aria-hidden=true]') && one.children.length === 0 && onPage(one) && getComputedStyle(one).visibility === 'visible').map((one) => one.textContent).join(' '));
  const enter = [...document.querySelectorAll('kbd')].find((one) => clean(one.textContent) === 'Enter' && one.closest('button') && inSight(one.closest('button')));
  const buttons = [...document.querySelectorAll('button, a[href], [role=button]')]
    .filter((one) => !one.disabled && !one.closest('[role=grid], [role=tablist], [inert], [role=menu]'))
    .flatMap((one) => {
      const at = inSight(one);
      if (!at) return [];
      const lines = one.innerText.split('\n').map(clean).filter(Boolean);
      return [{ ...at, label: lines[0] ?? clean(one.getAttribute('aria-label')), whole: clean(lines.join('. ')), named: clean(one.getAttribute('aria-label')), pressed: one.getAttribute('aria-checked') ?? one.getAttribute('aria-pressed') }];
    });
  // A phone has no Enter: there it is the light button at the right end of the pill.
  const light = [...(frame?.querySelectorAll('.main, .ink') ?? [])].find((one) => one.tagName === 'BUTTON' && !one.disabled && clean(one.innerText) !== 'Ask' && inSight(one));
  const main = enter ? enter.closest('button') : (light ?? null);
  // Where there is more to press below the edge of something that scrolls, such as the talk.
  const scrolls = (one) => { for (let at = one.parentElement; at; at = at.parentElement) if (at.scrollHeight > at.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at; return null; };
  const under = [...document.querySelectorAll('button, a[href]')].find((one) => !one.disabled && one.innerText.trim() && !one.closest('[role=grid], [role=tablist], [inert], [role=menu]') && scrolls(one) && inSight(scrolls(one)) && one.getBoundingClientRect().top + one.getBoundingClientRect().height / 2 > scrolls(one).getBoundingClientRect().bottom);
  // Each line of text that is in sight, without the board, the frame and the sheet of moves.
  const lines = [];
  for (const one of document.querySelectorAll('h1, h2, h3, p, li, small, b')) {
    if (one.closest('[role=grid], [role=tablist], [role=status], .sr') || one.querySelector('p, li')) continue;
    const words = clean(one.innerText);
    if (words.length > 3 && inSight(one)) lines.push(words);
  }
  return {
    // Something is still on its way: a button that waits for its answer, or the grey shape of what comes.
    busy: [...document.querySelectorAll('[aria-busy=true], .skeleton')].some((one) => inSight(one)),
    url: location.pathname,
    fen: board?.dataset.fen ?? null,
    below: top('a1') > top('a8') ? 'w' : 'b', // whose pieces are at the bottom: the player's own
    told,
    main: main ? { ...inSight(main), label: clean(main.innerText).replace(/ ?Enter$/, '') || clean(main.getAttribute('aria-label')) } : null,
    buttons,
    more: under ? inSight(scrolls(under)) : null,
    lines: [...new Set(lines)],
  };
}
