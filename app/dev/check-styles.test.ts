import { faultsOfNames, faultsOfOrder, faultsOfPage, sheetsInOrder } from './check-styles';

const sheet = (name: string, css: string) => ({ name, css });
const TOKENS = sheet('tokens.css', ":root{--ink:#111;--cast:1 2 3}[data-theme='dark']{--ink:#eee}");
const names = (...css: string[]) => faultsOfNames([TOKENS, ...css.map((text) => sheet('rail.css', text))]);

test('a name that a rule asks for is one that some sheet gives, wherever the two are', () => {
  expect(names('.a{color:var(--ink);--high:2px}', '@media print{.b{box-shadow:0 0 var(--high) rgb(var(--cast)/28%)}}')).toEqual([]);
  expect(names('.a{--high:2px}@media print{.b>.c{top:calc(1px + var(--hihg))}}')).toEqual([expect.stringContaining('rail.css asks for --hihg in ".b>.c", and nothing gives it a value.')]);
  // Where there is something to take in its place it may be missing, but that has to be there itself.
  expect(names('.a{top:var(--now-and-then,0px)}')).toEqual([]);
  expect(names('.a{top:var(--now-and-then,var(--hihg))}')).toHaveLength(1);
  // It is only a name where a value is taken from it: not in a comment, and not in what is written on the page.
  expect(names('/* var(--gone) */.a:after{content:"var(--gone)"}')).toEqual([]);
});

test('only tokens.css gives its names a value', () => {
  expect(names('.a{--high:2px}', '.b{--high:3px}')).toEqual([]);
  expect(names('.a{color:red}.a:hover{--ink:red}')).toEqual(['rail.css gives --ink a value in ".a:hover", and only tokens.css may.']);
});

test('what only a script gives a value is there by the list, or by the script that was built', () => {
  const board = '.board{width:var(--cell)}';
  expect(names(board)).toEqual([]);
  const beside = (gives: string[], asks: string[]) => faultsOfNames([TOKENS, sheet('stage.css', board)], { gives, asks });
  expect(beside(['--cell'], ['--ink', '--cell'])).toEqual([]);
  expect(beside([], [])).toEqual(['stage.css asks for --cell in ".board", and nothing gives it a value.']);
  expect(beside(['--cell'], ['--ikn'])).toEqual(['The script asks for --ikn, and nothing gives it a value.']);
});

test('the order of the sheets is the one in which they are loaded, and has each of them once', () => {
  const order = sheetsInOrder();
  expect([order[0], order.length > 20, new Set(order).size]).toEqual(['tokens.css', true, order.length]);
  expect(faultsOfOrder(['a.css', 'b.css'], ['b.css', 'a.css'])).toEqual([]);
  expect(faultsOfOrder(['a.css', 'b.css', 'a.css'], ['a.css', 'b.css'])).toEqual(['styles/index.ts loads a.css twice.']);
  expect(faultsOfOrder(['a.css'], ['a.css', 'b.css'])).toEqual(['styles/index.ts does not load b.css, which lies beside it.']);
});

test('every sheet is in the page once, in their order', () => {
  const [a, b, c] = [sheet('a.css', '.a{top:0}'), sheet('b.css', '.b{top:0}'), sheet('c.css', '.c{top:0}')];
  const order = ['a.css', 'b.css', 'c.css'];
  const page = (...sheets: { css: string }[]) => `<head><style>${sheets.map(({ css }) => css).join('\n')}</style></head>`;
  expect(faultsOfPage(page(a, b, c), [c, a, b], order)).toEqual([]);
  expect(faultsOfPage(page(a, c), [a, b, c], order)).toEqual(['b.css is not in the page.']);
  expect(faultsOfPage(page(a, b, c, a), [a, b, c], order)).toEqual(['a.css is in the page more than once.']);
  expect(faultsOfPage(page(a, b, c), [a, b, c], ['a.css', 'b.css'])).toEqual(['c.css is in the page, and styles/index.ts does not load it.']);
  expect(faultsOfPage(page(a, c, b), [a, b, c], order)).toEqual(['c.css comes before b.css in the page, and after it in styles/index.ts.']);
});
