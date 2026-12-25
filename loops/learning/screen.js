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
  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const board = [...document.querySelectorAll('[data-testid=desk-board]')].find((one) => one.getBoundingClientRect().width > 150);
  const top = (square) => board?.querySelector(`[data-square=${square}]`)?.getBoundingClientRect().top;
  const frame = document.querySelector('[role=group][aria-label="The board"]');
  // The words between the buttons there: "Black to play and win", "Your move".
  const told = frame ? clean([...frame.querySelectorAll('span')].filter((one) => !one.closest('button, [aria-hidden=true]') && one.children.length === 0 && inSight(one) && getComputedStyle(one).visibility === 'visible').map((one) => one.textContent).join(' ')) : '';
  const enter = [...document.querySelectorAll('kbd')].find((one) => clean(one.textContent) === 'Enter' && one.closest('button') && inSight(one.closest('button')));
  const buttons = [...document.querySelectorAll('button, a[href], [role=button]')]
    .filter((one) => !one.disabled && !one.closest('[role=grid], [role=tablist], [inert], [role=menu]'))
    .flatMap((one) => {
      const at = inSight(one);
      if (!at) return [];
      const lines = one.innerText.split('\n').map(clean).filter(Boolean);
      return [{ ...at, label: lines[0] ?? clean(one.getAttribute('aria-label')), whole: clean(lines.join('. ')), named: clean(one.getAttribute('aria-label')), pressed: one.getAttribute('aria-checked') ?? one.getAttribute('aria-pressed') }];
    });
  const main = enter ? enter.closest('button') : null;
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
    main: main ? { ...inSight(main), label: clean(main.innerText).replace(/ ?Enter$/, '') } : null,
    buttons,
    lines: [...new Set(lines)],
  };
}
