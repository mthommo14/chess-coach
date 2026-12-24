// A part of the page for the tests, drawn into a real document, so that a key or a press reaches it as it does in a
// browser. The document is jsdom's, which Jest brings with it. Import this before the part that is drawn: React looks for
// a document once, when it is loaded.
import { JSDOM } from 'jsdom';
import { act, type ReactNode } from 'react';

const { window: page } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });

// What jsdom leaves out. Nothing moves here, as for somebody who asked for less motion.
page.Element.prototype.scrollIntoView ??= () => undefined;
page.matchMedia ??= ((query: string) => ({ matches: query.includes('reduce'), media: query })) as typeof page.matchMedia;
page.CSS ??= { escape: (text: string) => text.replace(/["\\]/g, '\\$&') };
page.HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  this.open = true;
};
page.HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new page.Event('close'));
};

// Everything a browser has and the tests' own world has not, and the few things that have to be the document's own.
const names = Object.getOwnPropertyNames(page).filter((name) => !(name in globalThis));
for (const name of [...names, 'window', 'document', 'navigator', 'Event', 'EventTarget']) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: page[name] });
}

interface Root {
  readonly render: (node: ReactNode) => void;
  readonly unmount: () => void;
}
// The app has no types for it: nothing but a test draws a part of the page by itself.
const { createRoot } = jest.requireActual<{ readonly createRoot: (box: Element) => Root }>('react-dom/client');

export interface Drawn {
  readonly box: HTMLElement;
  /** Draws it again, with what it is given now. */
  readonly again: (node: ReactNode) => void;
  readonly end: () => void;
}

export function draw(node: ReactNode): Drawn {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  act(() => root.render(node));
  return {
    box,
    again: (next) => act(() => root.render(next)),
    end: () => {
      act(() => root.unmount());
      box.remove();
    },
  };
}

/** Does something on the page, and lets the page finish what follows from it. */
export function doing<T>(what: () => T): T {
  let result!: T;
  act(() => {
    result = what();
  });
  return result;
}

/** A key goes down on what has the focus, or on what is named. False when the page kept the key for itself. */
export function press(key: string, set: KeyboardEventInit = {}, on: Element = document.activeElement ?? document.body): boolean {
  return doing(() => on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...set })));
}

/** Somebody types into a field: what stands in it is this now. */
export function write(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  doing(() => {
    // React keeps its own account of a field, and only the field's first setter goes past it.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The same key again and again, as when it is held down. */
export function hold(key: string, times: number, set: KeyboardEventInit = {}) {
  press(key, set);
  for (let at = 0; at < times; at += 1) press(key, { ...set, repeat: true });
}
