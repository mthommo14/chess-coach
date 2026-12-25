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
