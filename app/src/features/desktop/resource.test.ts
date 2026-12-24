import { ApiError } from '@/api/client';

import { read, reload, stateOf } from './resource';

const REFRESHING = 'The data is being refreshed. Try again in a moment.';
/** Lets what was asked for answer. */
const answered = () => new Promise<void>((done) => setTimeout(done, 0));

test('what could not be read once is asked for again by the next reader, and then it is there', async () => {
  const load = jest.fn<Promise<{ id: string }>, []>().mockRejectedValueOnce(new ApiError('unavailable', REFRESHING, 503)).mockResolvedValue({ id: 'g1' });
  read('game:failed-once', load);
  await answered();
  expect(stateOf('game:failed-once')).toEqual({ data: null, error: REFRESHING, missing: false, loading: false });

  read('game:failed-once', load);
  expect(load).toHaveBeenCalledTimes(2);
  await answered();
  expect(stateOf('game:failed-once')).toEqual({ data: { id: 'g1' }, error: null, missing: false, loading: false });

  read('game:failed-once', load);
  expect(load).toHaveBeenCalledTimes(2);
});

test('what does not exist is not asked for again', async () => {
  const load = jest.fn<Promise<never>, []>().mockRejectedValue(new ApiError('not_found', 'There is no such game.', 404));
  read('game:nowhere', load);
  await answered();
  read('game:nowhere', load);
  expect(load).toHaveBeenCalledTimes(1);
  expect(stateOf('game:nowhere')).toMatchObject({ data: null, missing: true, loading: false });
});

test('a reader who arrives while it is on its way does not ask a second time', async () => {
  const load = jest.fn<Promise<string>, []>().mockResolvedValue('here');
  read('lesson:once', load);
  read('lesson:once', load);
  await answered();
  expect(load).toHaveBeenCalledTimes(1);
  expect(stateOf<string>('lesson:once').data).toBe('here');
});

test('Try again reads what failed, and keeps the words of the failure on show until the answer', async () => {
  const load = jest.fn<Promise<string>, []>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('here');
  read('walk:again', load);
  await answered();
  expect(stateOf('walk:again')).toMatchObject({ error: 'Something went wrong while loading this.', loading: false });
  reload('walk:again');
  expect(stateOf('walk:again')).toMatchObject({ error: 'Something went wrong while loading this.', loading: true });
  await answered();
  expect(stateOf('walk:again')).toEqual({ data: 'here', error: null, missing: false, loading: false });
});
