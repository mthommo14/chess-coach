/** What a button does to the keyboard: while something goes on, and when it goes with its own press. */
import { useState } from 'react';

import { doing, draw, type Drawn } from '../../../dev/fake-page';

import { Btn, Notice, showing } from './ui';

let page: Drawn;
afterEach(() => page.end());

test('a button that is busy keeps the focus and takes no second press', () => {
  const sent = jest.fn((event: React.FormEvent) => event.preventDefault());
  const form = (busy: boolean) => <form onSubmit={sent}><Btn type="submit" busy={busy}>Save</Btn></form>;
  page = draw(form(false));
  const button = page.box.querySelector('button')!;
  doing(() => button.focus());
  doing(() => button.click());
  page.again(form(true));
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  doing(() => button.click());
  expect(sent).toHaveBeenCalledTimes(1);
});

function Few() {
  const [all, setAll] = useState(false);
  return (
    <section className="section">
      {['one', 'two', 'three', 'four'].slice(0, all ? 4 : 2).map((name, index) => <button key={name} type="button" data-stop={index}>{name}</button>)}
      {all ? null : <Btn className="all" onClick={showing(() => setAll(true))}>Show all</Btn>}
    </section>
  );
}

test('"Show all" goes with its press, and a key goes on at the first row that is new', () => {
  page = draw(<Few />);
  const button = page.box.querySelector<HTMLElement>('.all')!;
  doing(() => button.focus());
  doing(() => button.click());
  expect(page.box.querySelector('.all')).toBeNull();
  expect(document.activeElement?.textContent).toBe('three');
});

test('of a line that counts only what goes on is read out', () => {
  page = draw(<Notice aloud="Looking at games">Looking at games, 3 of 200</Notice>);
  expect([...page.box.querySelectorAll('[role=status]')].map((one) => one.textContent)).toEqual(['Looking at games']);
});
