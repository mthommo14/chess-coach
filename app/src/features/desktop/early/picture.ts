// The page as it was seen when it went, written down element by element, and drawn again from that. The first screen begins
// with it where the app would begin just so. What is read is text that anybody may have written, so only elements and
// attributes that can do nothing but be seen are made of it, one by one: one thing else in it, and there is no picture.
import { list } from '@/lib/check';

/** A name, what the element says of itself, and what is in it. Long words that come more than once stand in a list beside. */
type Drawn = readonly unknown[];

const SVG = 'http://www.w3.org/2000/svg';
const TAGS = /^(a|article|aside|b|blockquote|br|button|canvas|circle|code|dd|div|dl|dt|ellipse|em|footer|form|g|h[1-6]|header|hr|i|image|img|input|kbd|label|li|line|main|nav|ol|option|p|path|polygon|polyline|pre|rect|s|section|select|small|span|strong|svg|table|tbody|td|text|textarea|th|thead|tr|u|ul)$/;
/** What the styles ask an element for, and what a drawing is made of. `data-top` is how far something was scrolled. */
const SAYS = /^(class|style|type|role|rows|placeholder|value|alt|src|href|inert|disabled|selected|width|height|viewBox|d|x|y|[xyr][12]|c[xy]|r[xy]?|points|transform|fill(-rule)?|text-anchor|vector-effect|preserveAspectRatio|opacity|stroke(-[a-z]+)*|aria-(busy|checked|current|disabled|expanded|invalid|pressed)|data-[a-z-]+)$/;
/** For a hand, a screen reader or the tests. */
const UNREAD = /^data-(tip|key|testid|square|fen|board|ahead|on)$/;
/** A picture is one of ours, or drawn in the text itself. Nothing is ever fetched from somewhere else. */
const OURS = /^(\/pieces\/[a-z]+\/[wb][PNBRQK]\.svg$|data:image\/svg\+xml,)/;
/** A drawing within a style, such as the piece in front of a move, as every browser writes it down. It can have a `url()` of its own. */
const DRAWING = /url\("data:image\/svg\+xml,[^"\\]*"\)/g;
const fetches = (style: string) => /url\(|image-set|\\/i.test(style.replace(DRAWING, ''));

/** What only a hand, a screen reader or a program has a use for, and what is there for a moment only. */
export const UNSEEN = '.sr-only, .skips, .grid, .grip, .tip, .toaster, [popover], link, script, style, template';

// ---------- writing ----------

/** More than this is no light thing to keep. */
const MOST = 250_000;
/** What is this far out of sight is not looked into. */
const NEAR = 60;
/** From here on a word that comes again stands in the list. */
const LONG = 24;

interface Sight {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

const isOut = ({ top, right, bottom, left, width, height }: DOMRect, sight: Sight) =>
  (width > 0 || height > 0) && (bottom < sight.top - NEAR || top > sight.bottom + NEAR || right < sight.left - NEAR || left > sight.right + NEAR);

/** Whether it has a place among what is around it, so that something can stand under it. */
const isLaid = (node: Element) => {
  const { display, position } = getComputedStyle(node);
  return display !== 'none' && position !== 'absolute' && position !== 'fixed';
};

/** The page as it is seen now, as text. Null when something on it cannot be kept. */
export function writePicture(app: Element): string | null {
  const words = new Map<string, number>();
  const short = (what: string) => {
    if (what.length < LONG) return what;
    if (!words.has(what)) words.set(what, words.size);
    return words.get(what)!;
  };

  const saysOf = (node: Element) => {
    const says: Record<string, string | number> = {};
    // They stand on an element in the order in which it was given them, which is another one on a page that has been used.
    for (const { name, value } of [...node.attributes].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (SAYS.test(name) && !UNREAD.test(name)) says[name] = name === 'href' && node.localName === 'a' ? '' : short(value);
    }
    if (node instanceof HTMLInputElement) says.value = node.value;
    if (node.scrollTop > 0) says['data-top'] = String(Math.round(node.scrollTop));
    return says;
  };

  const write = (node: Element, sight: Sight): Drawn | null => {
    if (node.matches(UNSEEN)) return [];
    const { localName: name } = node;
    if (!TAGS.test(name)) return null;
    const says = saysOf(node);
    if (name === 'textarea') return [name, says, (node as HTMLTextAreaElement).value];
    let within = sight;
    if (node instanceof HTMLElement && node.childElementCount > 0) {
      const { display, overflowY, overflowX } = getComputedStyle(node);
      if (display === 'none') return [];
      const box = node.getBoundingClientRect();
      if (display !== 'contents' && !display.startsWith('inline') && isOut(box, sight)) {
        // It is as large as it is and as far from what is before it, so that what is in sight is where it is: the space over
        // a part of a page can be that of its title, which is left out. What sticks to the edge is not where its place is.
        let before = node.previousElementSibling;
        while (before && !isLaid(before)) before = before.previousElementSibling;
        const stacked = before && getComputedStyle(before).position !== 'sticky' && getComputedStyle(node.parentElement!).display === 'block';
        const under = stacked ? `;margin-top:${Math.round(box.top - before!.getBoundingClientRect().bottom)}px` : '';
        return [name, { ...says, style: `${node.getAttribute('style') ?? ''};box-sizing:border-box;height:${node.offsetHeight}px;min-height:0${under}` }];
      }
      if (overflowX !== 'visible' || overflowY !== 'visible') {
        within = { top: Math.max(box.top, sight.top), right: Math.min(box.right, sight.right), bottom: Math.min(box.bottom, sight.bottom), left: Math.max(box.left, sight.left) };
      }
    }
    const inside: unknown[] = [];
    for (const one of node.childNodes) {
      if (one.nodeType === 3) inside.push(short(one.nodeValue ?? ''));
      if (one.nodeType !== 1) continue;
      const drawn = write(one as Element, within);
      if (drawn === null) return null;
      if (drawn.length > 0) inside.push(drawn);
    }
    return [name, says, ...inside];
  };

  const drawn = write(app, { top: 0, right: window.innerWidth, bottom: window.innerHeight, left: 0 });
  const written = drawn && JSON.stringify([[...words.keys()], drawn]);
  return written !== null && written.length <= MOST ? written : null;
}

// ---------- drawing ----------

/** The elements that were written down. It throws where there is anything else in it. */
export function drawPicture(written: string): HTMLElement {
  const [kept, all] = list(JSON.parse(written));
  const words = list(kept);
  const word = (what: unknown): string => {
    const said = typeof what === 'number' ? words[what] : what;
    if (typeof said !== 'string') throw new Error('No word');
    return said;
  };
  const make = (what: unknown, svg: boolean): Element => {
    const [name, says, ...inside] = list(what);
    if (typeof name !== 'string' || !TAGS.test(name)) throw new Error('No element');
    const drawn = svg || name === 'svg';
    const node = drawn ? document.createElementNS(SVG, name) : document.createElement(name);
    for (const [key, value] of Object.entries(says as object)) {
      const said = word(value);
      const bad = !SAYS.test(key) || (key === 'style' && fetches(said)) || (key === 'src' && !OURS.test(said)) || (key === 'href' && said !== '' && !(name === 'image' && OURS.test(said)));
      if (bad) throw new Error('No attribute');
      node.setAttribute(key, said);
    }
    for (const one of inside) node.append(Array.isArray(one) ? make(one, drawn) : word(one));
    return node;
  };
  return make(all, false) as HTMLElement;
}

/** Takes what was scrolled to where it was. For when it is in the page. */
export function scrollBack(app: Element) {
  for (const node of app.querySelectorAll<HTMLElement>('[data-top]')) node.scrollTop = Number(node.dataset.top);
}
