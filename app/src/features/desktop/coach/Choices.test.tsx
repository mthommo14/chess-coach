import { renderToStaticMarkup } from 'react-dom/server';

import { draw } from '../../../../dev/fake-page';

import { Choices, halfOf } from './Choices';

test('the question names the answers, and each says its number', () => {
  const option = (label: string, detail: string | null = null) => ({ label, message: label, detail, start: null });
  const html = renderToStaticMarkup(<Choices choices={{ prompt: 'What next?', options: [option('Next part'), option('Let me play', 'I help when you are stuck')] }} onChoose={() => undefined} />);
  expect(html).toContain('role="group" aria-label="What next?"');
  expect(html).toContain('<kbd aria-hidden="true">2</kbd><span>Let me play<small>I help when you are stuck</small></span>');
  expect(renderToStaticMarkup(<Choices choices={null} onChoose={() => undefined} />)).toBe('');
});

test.each([
  ['Next moment', 6],
  ['Why is it bad?', 7],
  ['What was better?', 8],
  ['Show me the first moment', 12],
  ['Skip', 4],
])('%s has %i letters in its longer line when it stands in two', (words, letters) => {
  expect(halfOf(words)).toBe(letters);
});

test('what the app offers by itself is a row without numbers, and says its key when one points at it', () => {
  const option = { label: 'Why is it bad?', message: 'Why is it bad?', detail: null, start: null };
  const html = renderToStaticMarkup(<Choices own choices={{ prompt: null, options: [option] }} onChoose={() => undefined} />);
  expect(html).not.toContain('<kbd');
  expect(html).toContain('data-key="1"');
});

test('a question that stands in the words names the answers too, and is repeated for a low phone', () => {
  const choices = { prompt: null, options: [{ label: 'Play it for me', message: 'Play it for me.', detail: null, start: null }] };
  const html = renderToStaticMarkup(<Choices choices={choices} question="How would you like it?" waits onChoose={() => undefined} />);
  expect(html).toContain('data-waits="true"');
  expect(html).toContain('aria-label="How would you like it?"><h3 class="again" aria-hidden="true">How would you like it?</h3>');
});

test('the end of the row fades while there is more behind it, also when that comes only after the row', () => {
  const before = globalThis.ResizeObserver;
  let found = () => {};
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      found = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const choices = { prompt: null, options: ['Why is it bad?', 'Next moment'].map((label) => ({ label, message: label, detail: null, start: null })) };
  const page = draw(<Choices own choices={choices} onChoose={() => undefined} />);
  try {
    const row = page.box.querySelector<HTMLElement>('.opts')!;
    const more = () => row.style.getPropertyValue('--more');
    expect(more()).toBe('0px');
    Object.defineProperties(row, { clientWidth: { value: 380 }, scrollWidth: { value: 440 } });
    found();
    expect(more()).toBe('48px');
    row.scrollLeft = 50;
    row.dispatchEvent(new Event('scroll'));
    expect(more()).toBe('10px');
    row.scrollLeft = 60;
    row.dispatchEvent(new Event('scroll'));
    expect(more()).toBe('0px');
  } finally {
    page.end();
    globalThis.ResizeObserver = before;
  }
});
