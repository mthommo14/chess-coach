import { newTab, newWorkspace, type Workspace } from './model';
import { makeShow, startShow } from './layers';
import { activeTab, choosePane, closeLibrary, closeTab, findTab, focusTab, openLibrary, openSubject, openTab, renameTab, reopenTab, shortOpening, tabNames } from './tabs';

const play = (id: string, label: string | null = null) => newTab(id, { kind: 'play', label });
const lesson = (id: string, name = 'Ponziani Opening') => newTab(id, { kind: 'lesson', id: `l-${id}`, name, branch: null, drill: null });
const three = (): Workspace => openTab(openTab(newWorkspace('a'), play('b')), lesson('c'));

test('a new visit is one board with every piece at home', () => {
  const space = newWorkspace('a');
  expect(tabNames(space.tabs)).toEqual(['Free play']);
  expect(activeTab(space).line).toEqual({ start: expect.stringContaining('RNBQKBNR w KQkq'), moves: [], cursor: 0 });
  expect(activeTab(space).shared).toBe(false);
});

test('names say what is on the board, and the second of a name is numbered', () => {
  const game = newTab('g', { kind: 'game', id: '1', speed: 'rapid', outcome: 'lost', ready: false });
  expect(tabNames([play('a'), play('b'), game, { ...game, id: 'h' }, lesson('c')])).toEqual(['Free play', 'Free play 2', 'Rapid loss', 'Rapid loss 2', 'Ponziani']);
  expect(shortOpening('Caro-Kann Defense: Advance Variation')).toBe('Caro-Kann');
});

test('a name the player gives stays, and an empty one goes back to its own', () => {
  const named = renameTab(newWorkspace('a'), 'a', '  Sunday  ');
  expect(tabNames(named.tabs)).toEqual(['Sunday']);
  expect(tabNames(renameTab(named, 'a', ' ').tabs)).toEqual(['Free play']);
});

test('something already open is gone to, not opened twice', () => {
  const again = openSubject(three(), { ...lesson('x'), subject: { kind: 'lesson', id: 'l-c', name: null, branch: null, drill: null } });
  expect(again.tabs).toHaveLength(3);
  expect(again.active).toBe('c');
  expect(findTab(again, { kind: 'play', label: null })).toBeNull();
});

test('closing goes to the board used last', () => {
  const space = focusTab(focusTab(three(), 'a'), 'c');
  expect(closeTab(space, 'c', 'z').active).toBe('a');
  expect(closeTab(space, 'b', 'z').active).toBe('c');
});

test('closing the last board leaves a fresh one', () => {
  const space = closeTab(newWorkspace('a'), 'a', 'z');
  expect(space.tabs.map((tab) => tab.id)).toEqual(['z']);
  expect(space.active).toBe('z');
});

test('undo puts a closed board back in its place', () => {
  const space = reopenTab(closeTab(three(), 'b', 'z'));
  expect(space.tabs.map((tab) => tab.id)).toEqual(['a', 'b', 'c']);
  expect(space.active).toBe('b');
  expect(reopenTab(space)).toBe(space);
});

test('a board that is left stops playing by itself', () => {
  const show = makeShow({ kind: 'line', title: 'x', start: play('a').line.start, steps: [{ uci: 'e2e4', san: 'e4', says: null, attacks: [], cp: null }] }, true);
  const space = three();
  const showing = { ...space, tabs: space.tabs.map((tab) => (tab.id === 'c' ? startShow(tab, show) : tab)) };
  expect(focusTab(showing, 'a').tabs[2]!.show!.playing).toBe(false);
  expect(openLibrary(showing, 'games').tabs[2]!.show!.playing).toBe(false);
});

test('a library opens over the left pane and leaves the board alone', () => {
  const space = choosePane(three(), 'moves');
  const browsing = openLibrary(space, 'openings');
  expect(activeTab(browsing)).toMatchObject({ pane: 'tool', line: activeTab(space).line });
  expect(browsing.library).toBe('openings');
  expect(closeLibrary(browsing).library).toBeNull();
  expect(focusTab(browsing, 'a').library).toBeNull();
});
