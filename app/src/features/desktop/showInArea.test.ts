import { showInArea } from './showInArea';

const page = { scrollTop: 40 };
const area = { scrollTop: 0 };
/** A browser takes the page along with the area, because the row is out of sight in both. */
const row = {
  scrollIntoView: jest.fn(() => {
    area.scrollTop = 200;
    page.scrollTop = 343;
  }),
} as unknown as Element;
const before = globalThis.document;

beforeAll(() => void Object.assign(globalThis, { document: { scrollingElement: page } }));
afterAll(() => void Object.assign(globalThis, { document: before }));

test('a row comes into sight in its area, and the page stays where somebody has it', () => {
  showInArea(row, 'nearest');
  expect([area.scrollTop, page.scrollTop]).toEqual([200, 40]);
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(() => showInArea(null, 'center')).not.toThrow();
});
