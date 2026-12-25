import { renderToStaticMarkup } from 'react-dom/server';

import { Notation } from './San';

const pieces = (san: string) => [...renderToStaticMarkup(<Notation san={san} />).matchAll(/class="fig"[^>]*>(\w)</g)].map((match) => match[1]);

test('a little piece stands for its letter, also after the number of the move', () => {
  expect(pieces('Nf3')).toEqual(['N']);
  expect(pieces('7.Bxe4')).toEqual(['B']);
  expect(pieces('4...Qe7')).toEqual(['Q']);
  expect(pieces('12.exd8=Q+')).toEqual(['Q']);
  expect(pieces('5.O-O')).toEqual([]);
  expect(pieces('5.bxc3')).toEqual([]);
});

test('what is copied is the move as it is written', () => {
  expect(renderToStaticMarkup(<Notation san="7.Bxe4" />).replace(/<[^>]+>/g, '')).toBe('7.Bxe4');
});
