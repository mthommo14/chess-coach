import { fit, FIT, wordsOf } from './match';

test('words are cut without capitals, accents, apostrophes and the small words between them', () => {
  expect(wordsOf("The King's Indian Défense")).toEqual(['kings', 'indian', 'defence']);
  // Where there is nothing else, a small word is one too.
  expect(wordsOf('Me')).toEqual(['me']);
  expect(wordsOf('?!')).toEqual([]);
});

test('its own name comes before a name that begins so, and that before a word in the middle and the start of a word', () => {
  expect(fit('pin', ['Pin'])).toBe(FIT.name);
  expect(fit('pin', ['Pins and skewers'])).toBe(FIT.begins);
  expect(fit('pin', ['The absolute pin'])).toBe(FIT.whole);
  expect(fit('pin', ['Pinned pieces'])).toBe(FIT.startBegins);
  expect(fit('pin', ['A knight pinned'])).toBe(FIT.start);
  expect(fit('pin', ['Knights'], 'About a pin')).toBe(FIT.about);
  expect(fit('pin', ['Opinions'])).toBe(FIT.none);
});

test('one and many are the same word, and so are the two ways to spell a defence', () => {
  expect(fit('fork', ['Forks'])).toBe(FIT.name);
  expect(fit('sicilian defense', ['The Sicilian Defence'])).toBe(FIT.name);
  expect(fit('defens', ['Defence'])).toBeGreaterThan(FIT.none);
});

test('each word that is typed has to be there, by its beginning at least', () => {
  expect(fit('vie gam', ['Vienna Gambit'])).toBe(FIT.startBegins);
  expect(fit('kings', ["King's Indian"])).toBe(FIT.begins);
  expect(fit('reti', ['Réti Opening'])).toBe(FIT.begins);
  expect(fit('ambit', ['Vienna Gambit'])).toBe(FIT.none);
  expect(fit('vienna rook', ['Vienna Gambit'])).toBe(FIT.none);
  expect(fit('', ['Vienna Gambit'])).toBe(FIT.none);
});

test('the best of several names counts', () => {
  expect(fit('flip', ['Turn the board', 'flip'])).toBe(FIT.name);
});

test('a slip or two are forgiven in a long word, and come after everything that is written as it was typed', () => {
  expect(fit('sicillian', ['Sicilian Defence'])).toBe(FIT.about);
  expect(fit('viena', ['Vienna Gambit'])).toBe(FIT.about);
  expect(fit('pim', ['Pin'])).toBe(FIT.none);
});
