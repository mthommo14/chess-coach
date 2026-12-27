/** What a page shows is read again when it is out of date, also when the page is drawn anew at that very moment. */
import { draw } from '../../../dev/fake-page';

import { act, useEffect } from 'react';

import { invalidate, useResource } from './resource';

const answered = () => new Promise<void>((done) => setTimeout(done, 0));

/** Says that the games are out of date, as the reading of a new player's games does with each part that is ready. */
function Reading({ ready }: { readonly ready: number }) {
  useEffect(() => {
    if (ready > 0) invalidate('games');
  }, [ready]);
  return null;
}
function Games({ ready, load }: { readonly ready: number; readonly load: () => Promise<string> }) {
  return <p>{`${useResource('games:first', load).data} ${ready}`}</p>;
}

test('news that draws the page anew and makes it out of date has it read again', async () => {
  const load = jest.fn<Promise<string>, []>().mockResolvedValueOnce('none').mockResolvedValue('seven');
  const App = ({ ready }: { readonly ready: number }) => (
    <>
      <Reading ready={ready} />
      <Games ready={ready} load={load} />
    </>
  );
  const drawn = draw(<App ready={0} />);
  await act(answered);
  expect(drawn.box.textContent).toBe('none 0');
  drawn.again(<App ready={1} />);
  await act(answered);
  expect(drawn.box.textContent).toBe('seven 1');
  drawn.end();
});
