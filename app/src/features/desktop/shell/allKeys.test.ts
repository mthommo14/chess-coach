import { ALL_KEYS } from './allKeys';
import { actOf, type Key, type KeyAct } from './keymap';

const PLAIN: Key = { key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false };
const ARROWS: Readonly<Record<string, string>> = { '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown', Space: ' ', Esc: 'Escape' };

/** "Alt N" as the page hears it. */
function pressed(words: string): Key {
  const parts = words.split(' ');
  const last = parts.at(-1)!;
  const key = ARROWS[last] ?? (last.length === 1 ? last.toLowerCase() : last);
  return { ...PLAIN, key, code: `Key${last}`, ctrlKey: parts.includes('Ctrl'), altKey: parts.includes('Alt') };
}
/** Nobody types, and something plays that can be paused. */
const HERE = { over: false, typing: false, empty: false, onButton: false, onNothing: true, plays: true };
const rows = ALL_KEYS.flatMap((group) => group.rows);

test.each(rows.filter(({ acts }) => acts.length > 0))('$keys on the sheet: "$does" is what the page does', ({ keys, acts }) => {
  for (const one of keys) expect(acts).toContain(actOf(pressed(one), HERE));
});

test('no key of the page is missing on the sheet, and none is there twice', () => {
  const letters = [...'abcdefghijklmnopqrstuvwxyz/?'].map((key) => ({ ...PLAIN, key }));
  const named = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Enter', 'Escape'].map((key) => ({ ...PLAIN, key }));
  const all = [...letters, ...named].flatMap((key) => [key, { ...key, ctrlKey: true }, { ...key, altKey: true, code: `Key${key.key.toUpperCase()}` }]);
  const heard = new Set(all.map((key) => actOf(key, HERE)).filter((act): act is KeyAct => act !== null));
  const said = rows.flatMap(({ acts }) => acts);
  expect([...heard].filter((act) => !said.includes(act))).toEqual([]);
  expect(new Set(said).size).toBe(said.length);
});
