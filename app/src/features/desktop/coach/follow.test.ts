import { afterScroll, AT_END, goesTo, turnsBack, wentTo, type Follow } from './follow';

describe('the talk follows what is new, or it is released', () => {
  /** A window 400 high on a talk 1000 long: its end is at 600. */
  const scrolls = (follow: Follow, top: number) => afterScroll(follow, top, 600 - top);

  test('any scroll up releases it, however small and however near the end', () => {
    expect(scrolls(wentTo(600), 200).on).toBe(false);
    expect(scrolls(wentTo(600), 590).on).toBe(false);
  });

  test('it follows again only when the reader has come down to the end', () => {
    const up = scrolls(wentTo(600), 200);
    expect(scrolls(up, 100).on).toBe(false);
    expect(scrolls(up, 599 - AT_END).on).toBe(false);
    expect(scrolls(up, 600 - AT_END).on).toBe(true);
  });

  test('who reads on in a long answer is not taken to its end', () => {
    // It stopped where the answer begins, at 200, and the reader goes down line by line.
    expect(scrolls(wentTo(200), 260).on).toBe(false);
  });

  test("a scroll of the page's own changes nothing", () => {
    const own = wentTo(200);
    expect(scrolls(own, 200)).toBe(own);
    expect(scrolls(own, 200.5)).toBe(own);
  });
});

describe('where it goes by itself', () => {
  test('to the end, but not past the place where the newest part begins', () => {
    expect(goesTo({ top: 100, start: 500, end: 300 })).toBe(300);
    expect(goesTo({ top: 100, start: 500, end: 900 })).toBe(500);
    expect(goesTo({ top: 500, start: 500, end: 900 })).toBe(500);
  });

  test('who has read on from there stays at the end', () => {
    expect(goesTo({ top: 700, start: 500, end: 900 })).toBe(900);
  });

  test('never back up: under a short answer there is room', () => {
    expect(goesTo({ top: 500, start: 500, end: 300 })).toBe(500);
  });
});

test('the keys that go back up', () => {
  expect(['PageUp', 'ArrowUp'].every((key) => turnsBack({ key, shiftKey: false }))).toBe(true);
  expect(turnsBack({ key: ' ', shiftKey: true })).toBe(true);
  expect(turnsBack({ key: ' ', shiftKey: false })).toBe(false);
  expect(['ArrowDown', 'Home'].some((key) => turnsBack({ key, shiftKey: false }))).toBe(false);
});
