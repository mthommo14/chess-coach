import { renderToStaticMarkup } from 'react-dom/server';

import { doing, draw } from '../../../../dev/fake-page';

import { START_FEN } from '../store/model';
import { Markdown } from './Markdown';
import type { KnownLine } from './moves';
import { SaidMove } from './SaidMove';

jest.mock('./SaidMove', () => ({ SaidMove: jest.fn(jest.requireActual('./SaidMove').SaidMove) }));

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test('words, lists and links become plain elements', () => {
  expect(html('Try **4.d4** & win.')).toBe('<div class="words"><p>Try <strong>4.d4</strong> &amp; win.</p></div>');
  expect(html('3. one\n4. *two*')).toBe('<div class="words"><ol start="3"><li><span>one</span></li><li><span><em>two</em></span></li></ol></div>');
  expect(html('[read](https://example.org)')).toContain('<a href="https://example.org" target="_blank" rel="noreferrer">read</a>');
});

test('HTML in an answer stays text, and only web addresses are links', () => {
  expect(html('<img src=x onerror=alert(1)>')).not.toContain('<img');
  expect(html('[press](javascript:alert(1))')).toBe('<div class="words"><p>press</p></div>');
});

test('while they arrive each word can fade in by itself, and a move comes whole', () => {
  const drawn = renderToStaticMarkup(<Markdown arriving text="Then **1.e4** is good." moves={{ lines: [], at: null, onMove: () => undefined }} />);
  expect(drawn.match(/<span class="fresh">[^<]*<\/span>/g)).toEqual(['<span class="fresh">Then</span>', '<span class="fresh"> </span>', '<span class="fresh"> is</span>', '<span class="fresh"> good.</span>']);
  expect(drawn.replace(/<[^>]+>/g, '')).toBe('Then 1.e4 is good.');
  expect(html('Then it is good.')).not.toContain('fresh');
});

test('a move is a button that says itself, also where the words are bold', () => {
  const drawn = renderToStaticMarkup(<Markdown text="First 1.e4 e5, then **2.Nf3**. The square f7 is weak." moves={{ lines: [], at: null, onMove: () => undefined }} />);
  expect([...drawn.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1])).toEqual(['1. pawn e4', 'pawn e5', '2. knight f3']);
  expect(drawn.replace(/<[^>]+>/g, '')).toBe('First 1.e4 e5, then 2.Nf3. The square f7 is weak.');
});

test('a chance has its colour and tells a finger what it means, also in bold, after a move, word by word and in a table', () => {
  const chances = (text: string, arriving = false) => {
    const drawn = renderToStaticMarkup(<Markdown arriving={arriving} text={text} moves={{ lines: [], at: null, onMove: () => undefined, side: 'black' }} />);
    return [...drawn.matchAll(/<span class="(score-of[^"]*)" data-tip="([^"]+)" data-explains="">([^<]+)<\/span>/g)].map(([, news, says, printed]) => [printed, news, says]);
  };
  const said = 'After **1.e4** e5 you have **48%**. Later 2.Nf3 was -1.3, and you had\n**82%**, or 18% for White.';
  const told = [['48%', 'score-of', 'Level'], ['\u22121.3', 'score-of good', 'Black is a little better: 62% for Black'], ['82%', 'score-of good', 'Black is better'], ['18%', 'score-of good', 'Black is better']];
  expect(chances(said)).toEqual(told);
  expect(chances(said, true)).toEqual(told);
  expect(chances('| Move | Your chance |\n| --- | --- |\n| Qh4 | **24%** |\n\n30% is a number of its own.')).toEqual([['24%', 'score-of bad', 'White is better']]);
});

test.each([
  ['moves, a list, a table and a link', 'First **1.e4** e5, and\nyou have 62%.\n\n- Then *2.Nf3*,\n- or 2.f4\n\n| Move | Your chance |\n| --- | --- |\n| 2.Nc3 | 40% |\n\n> Read [this](https://example.org).'],
  ['links whose addresses come last', 'Read [the rules][1] first.\n\n- Or **[the short ones][2]**\n\n| Where |\n| --- |\n| [here][2] |\n\n> And [this][1].\n\n[1]: https://www.fide.com/laws\n[2]: https://example.org/short'],
])('an answer that comes letter by letter looks at each of them as if it had come at once: %s', (_, text) => {
  const moves = { lines: [], at: null, onMove: () => undefined };
  const upTo = (end: number) => <Markdown arriving text={text.slice(0, end)} moves={moves} />;
  const page = draw(upTo(0));
  for (let end = 1; end <= text.length; end += 1) {
    page.again(upTo(end));
    const atOnce = draw(upTo(end));
    expect(page.box.innerHTML).toBe(atOnce.box.innerHTML);
    atOnce.end();
  }
  page.end();
});

test('a paragraph that is whole is not drawn again, but what comes after it can still say which line its move is in', () => {
  const line = (...moves: string[]): KnownLine => ({ start: START_FEN, moves: moves.map((move) => ({ uci: move.slice(0, 4), san: move.slice(4) })) });
  const begins = ['e2e4e4', 'c7c6c6', 'd2d4d4', 'd7d5d5', 'b1c3Nc3', 'd5e4dxe4', 'c3e4Nxe4', 'g8f6Nf6'];
  const lines = [line(...begins, 'g1f3Nf3'), line(...begins, 'e4g5Ng5')];
  const onMove = jest.fn();
  const said = (text: string) => <Markdown arriving text={text} moves={{ lines, at: null, onMove }} />;
  const page = draw(said('Black goes 5...h6\n\n'));
  const before = () => {
    doing(() => page.box.querySelector('button')!.click());
    return onMove.mock.lastCall[0].moves[8].san;
  };
  expect(before()).toBe('Nf3');
  jest.mocked(SaidMove).mockClear();
  page.again(said('Black goes 5...h6\n\nIt is slow.'));
  expect(SaidMove).not.toHaveBeenCalled();
  // There is no knight to take on f7 in the first line.
  page.again(said('Black goes 5...h6\n\n6.Nxf7 is the answer.'));
  expect(before()).toBe('Ng5');
  page.end();
});

test('a paragraph with a link is drawn again while the address is written, and not after that', () => {
  const moves = { lines: [], at: null, onMove: () => undefined };
  const said = (address: string) => <Markdown arriving text={`Play 1.e4 and read [the rules][1].\n\n[1]: ${address}`} moves={moves} />;
  const page = draw(said('https:'));
  const address = () => page.box.querySelector('a')!.getAttribute('href');
  page.again(said('https://www.fide.com/laws'));
  expect(address()).toBe('https://www.fide.com/laws');
  jest.mocked(SaidMove).mockClear();
  page.again(said('https://www.fide.com/laws\n\nIt is short.'));
  expect(SaidMove).not.toHaveBeenCalled();
  expect(address()).toBe('https://www.fide.com/laws');
  page.end();
});
