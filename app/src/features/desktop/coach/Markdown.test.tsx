import { renderToStaticMarkup } from 'react-dom/server';

import { Markdown } from './Markdown';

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

test('a move is a button that says itself, also where the words are bold', () => {
  const drawn = renderToStaticMarkup(<Markdown text="First 1.e4 e5, then **2.Nf3**. The square f7 is weak." moves={{ lines: [], at: null, onMove: () => undefined }} />);
  expect([...drawn.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1])).toEqual(['1. pawn e4', 'pawn e5', '2. knight f3']);
  expect(drawn.replace(/<[^>]+>/g, '')).toBe('First 1.e4 e5, then 2.Nf3. The square f7 is weak.');
});
