import { act } from 'react';

import { api } from '@/api/client';

import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import { sayWrong } from '../wrong';
import { SayWrong } from './SayWrong';

const ABOUT = { kind: 'pattern', pattern: 'missed_free_material' } as const;

let page: Drawn;
const sent = jest.spyOn(api, 'sayWrong');
beforeEach(() => {
  sent.mockReset();
  page = draw(<SayWrong />);
  doing(() => sayWrong({ about: ABOUT, name: 'Missed free material' }));
});
afterEach(() => {
  doing(() => sayWrong(null));
  page.end();
});

const field = () => page.box.querySelector('input')!;
const button = () => page.box.querySelector<HTMLButtonElement>('button[type=submit]')!;
const submit = () => act(async () => page.box.querySelector('form')!.requestSubmit());

test('a line goes out without the space around it, and the window closes', async () => {
  sent.mockResolvedValue({ ok: true });
  write(field(), '  I saw it  ');
  await submit();
  expect(sent.mock.calls).toEqual([[ABOUT, 'I saw it']]);
  expect(page.box.querySelector('form')).toBeNull();
});

test('a line that could not be sent stays, with what went wrong', async () => {
  sent.mockRejectedValue(new Error('No connection'));
  write(field(), 'I saw it');
  await submit();
  expect(field().value).toBe('I saw it');
  expect(page.box.querySelector('.problem')?.textContent).toBeTruthy();
  expect(button().disabled).toBe(false);
});

test('nothing goes out without words', async () => {
  expect(button().disabled).toBe(true);
  write(field(), '   ');
  press('Enter', {}, field());
  await submit();
  expect(sent).not.toHaveBeenCalled();
});
