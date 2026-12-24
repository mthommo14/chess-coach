import type { ChatAction } from '@/features/chat/chatReducer';

import { perFrame } from './perFrame';

const words = (text: string): ChatAction => ({ type: 'event', event: { event: 'text_delta', data: { text } }, partId: `p:${text}` });
const done: ChatAction = { type: 'event', event: { event: 'done', data: {} }, partId: 'd' };

test('the words that come within a frame are drawn together, and nothing overtakes them', () => {
  const seen: ChatAction[] = [];
  const frames: (() => void)[] = [];
  const say = perFrame((action) => seen.push(action), (run) => {
    frames.push(run);
    return () => void frames.splice(frames.indexOf(run), 1);
  });
  ['The ', 'king ', 'is '].forEach((text) => say(words(text)));
  expect(seen).toEqual([]);
  expect(frames).toHaveLength(1);
  frames.shift()!();
  expect(seen).toEqual([{ ...words('The '), event: { event: 'text_delta', data: { text: 'The king is ' } } }]);
  say(words('safe.'));
  say(done);
  expect(seen.slice(1)).toEqual([words('safe.'), done]);
  // Its frame is not waited for any more.
  expect(frames).toHaveLength(0);
});

test('where there is no frame to wait for they are passed on as they come', () => {
  const seen: ChatAction[] = [];
  const say = perFrame((action) => seen.push(action), (run) => {
    run();
    return () => undefined;
  });
  say(words('One '));
  say(words('two.'));
  expect(seen).toEqual([words('One '), words('two.')]);
});
