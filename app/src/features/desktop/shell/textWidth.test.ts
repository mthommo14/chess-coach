import '../../../../dev/fake-page';
import { textWidth } from './textWidth';

test('where nothing can be drawn, that is found out once and not again for every new text', () => {
  const ask = jest.fn(() => null);
  HTMLCanvasElement.prototype.getContext = ask;
  expect(textWidth('Take back')).toBeGreaterThan(textWidth('Resign'));
  expect(ask).toHaveBeenCalledTimes(1);
});
