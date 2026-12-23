import { renderToStaticMarkup } from 'react-dom/server';

import { answerOfKey, Choices } from './Choices';

const key = (code: string, set: object = {}) => ({ code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: null, ...set });
const field = (value: string) => ({ target: { value } as unknown as EventTarget });

test('a number is an answer while nothing is being typed, and with Alt always', () => {
  expect(answerOfKey(key('Digit2'), 3)).toBe(1);
  expect(answerOfKey(key('Numpad3'), 3)).toBe(2);
  expect(answerOfKey(key('Digit4'), 3)).toBeNull();
  expect(answerOfKey(key('Digit0'), 3)).toBeNull();
  expect(answerOfKey(key('KeyA'), 3)).toBeNull();
  expect(answerOfKey(key('Digit1', field('')), 3)).toBe(0);
  expect(answerOfKey(key('Digit1', field('after move 1')), 3)).toBeNull();
  expect(answerOfKey(key('Digit1', { ...field('after move 1'), altKey: true }), 3)).toBe(0);
  expect(answerOfKey(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
});

test('the question names the answers, and each says its number', () => {
  const option = (label: string, detail: string | null = null) => ({ label, message: label, detail, start: null });
  const html = renderToStaticMarkup(<Choices choices={{ prompt: 'What next?', options: [option('Next part'), option('Let me play', 'I help when you are stuck')] }} onChoose={() => undefined} />);
  expect(html).toContain('role="group" aria-label="What next?"');
  expect(html).toContain('<kbd aria-hidden="true">2</kbd><span>Let me play<small>I help when you are stuck</small></span>');
  expect(renderToStaticMarkup(<Choices choices={null} onChoose={() => undefined} />)).toBe('');
});
