/** What to do about a coach that is not there takes lines that a low window has not got, so they can be folded away. */
import { doing, draw } from '../../../../dev/fake-page';

import * as server from '@/api/server';
import * as site from '@/api/site';

import { ServerLine } from './ServerLine';

const draws = (hosted: boolean) => {
  jest.spyOn(server, 'useServer').mockReturnValue({ away: false, newer: false, coach: 'unavailable' });
  jest.spyOn(site, 'isHosted').mockReturnValue(hosted);
  return draw(<ServerLine said={null} />);
};
afterEach(() => jest.restoreAllMocks());

test('on the player\'s own computer a button opens what to do', () => {
  const page = draws(false);
  const line = page.box.querySelector('.heed')!;
  expect(line.className).toContain('folds');
  expect(line.querySelector('.more')!.textContent).toContain('open a terminal');
  doing(() => line.querySelector<HTMLElement>('.how')!.click());
  expect(line.className).not.toContain('folds');
  expect(line.querySelector('.how')).toBeNull();
  page.end();
});

test('on the hosted copy there is nothing to do and nothing to open', () => {
  const page = draws(true);
  expect(page.box.querySelector('.heed')!.className).not.toContain('folds');
  expect(page.box.querySelector('button')).toBeNull();
  page.end();
});
