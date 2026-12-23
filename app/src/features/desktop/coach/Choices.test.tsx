import { renderToStaticMarkup } from 'react-dom/server';

import { Choices } from './Choices';

test('the question names the answers, and each says its number', () => {
  const option = (label: string, detail: string | null = null) => ({ label, message: label, detail, start: null });
  const html = renderToStaticMarkup(<Choices choices={{ prompt: 'What next?', options: [option('Next part'), option('Let me play', 'I help when you are stuck')] }} onChoose={() => undefined} />);
  expect(html).toContain('role="group" aria-label="What next?"');
  expect(html).toContain('<kbd aria-hidden="true">2</kbd><span>Let me play<small>I help when you are stuck</small></span>');
  expect(renderToStaticMarkup(<Choices choices={null} onChoose={() => undefined} />)).toBe('');
});

test('a question that stands in the words names the answers too, and is repeated for a low phone', () => {
  const choices = { prompt: null, options: [{ label: 'Play it for me', message: 'Play it for me.', detail: null, start: null }] };
  const html = renderToStaticMarkup(<Choices choices={choices} question="How would you like it?" waits onChoose={() => undefined} />);
  expect(html).toContain('data-waits="true"');
  expect(html).toContain('aria-label="How would you like it?"><h3 class="again" aria-hidden="true">How would you like it?</h3>');
});
