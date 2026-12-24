import { afterScroll, NEAR_END, wentTo } from './follow';

describe('the talk goes along with what is new', () => {
  /** A window 400 high on a talk 1000 long: its end is at 600. */
  const scrolls = (follow: Parameters<typeof afterScroll>[0], top: number) => afterScroll(follow, top, 600 - top);

  test('until the reader scrolls up, and again once they are back at its end', () => {
    const up = scrolls(wentTo(600), 200);
    expect(up.along).toBe(false);
    expect(scrolls(up, 100).along).toBe(false);
    expect(scrolls(scrolls(up, 300), 600).along).toBe(true);
  });

  test('again for a reader who comes near its end, and not before', () => {
    const up = scrolls(scrolls(wentTo(600), 200), 100);
    expect(scrolls(up, 600 - NEAR_END).along).toBe(false);
    expect(scrolls(up, 601 - NEAR_END).along).toBe(true);
  });

  test("and a scroll of the page's own is not taken for the reader's", () => {
    // A long answer is read from its beginning, so the page stops far from the end.
    const own = wentTo(200);
    expect(scrolls(own, 200)).toBe(own);
    expect(scrolls(own, 200.5).along).toBe(true);
  });
});
