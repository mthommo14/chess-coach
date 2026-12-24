import { useState } from 'react';

import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import { Paste } from './Paste';

function Page({ reads }: { readonly reads: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Something new</button>
      <main id="board"><div data-square="e1" tabIndex={0} /></main>
      {open ? <Paste onPaste={() => reads} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

let page: Drawn;
afterEach(() => page.end());

function pastes(reads: boolean): HTMLElement {
  page = draw(<Page reads={reads} />);
  doing(() => page.box.querySelector('button')!.click());
  const field = page.box.querySelector('textarea')!;
  doing(() => field.focus());
  press('Enter');
  write(field, '4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  doing(() => page.box.querySelector('form')!.requestSubmit());
  return document.activeElement as HTMLElement;
}

test('after a position is pasted the focus is on the board that has it', () => expect(pastes(true).dataset['square']).toBe('e1'));

test('what cannot be read stays to be put right', () => expect(pastes(false).id).toBe('pasted'));
