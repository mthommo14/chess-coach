/** The page as it was seen, written down as it goes and drawn again from that. */
import '../../../../dev/fake-page';

import { drawPicture, scrollBack, writePicture } from './picture';

/** Nothing has a size where nothing is laid out: what says `data-at` is that far down, and as high as `data-high` says. */
beforeEach(() => {
  window.Element.prototype.getBoundingClientRect = function box(this: Element) {
    const [top, height] = [Number(this.getAttribute('data-at') ?? 0), Number(this.getAttribute('data-high') ?? 100)];
    return { left: 0, right: 100, width: 100, top, height, bottom: top + height } as DOMRect;
  };
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.getBoundingClientRect().height; } });
});

function page(inside: string): HTMLElement {
  const app = document.createElement('div');
  app.className = 'app';
  app.innerHTML = inside;
  document.body.replaceChildren(app);
  return app;
}

const again = (inside: string) => drawPicture(writePicture(page(inside))!);

test('what is seen comes back as it was: the words, the drawings, what is typed, and how far a list was scrolled', () => {
  const app = page(
    '<header class="rail"><button class="tab on" aria-current="page" title="Open it" id="x">Caf\u00e9 &amp; &lt;b&gt;</button></header>' +
      '<div class="sheet" style="transform: translate(4px, 8px); width: 320px;"><ul class="list"><li>1. e4 e5</li></ul></div>' +
      '<svg viewBox="0 0 8 8"><path d="M0 0h8" class="line"></path></svg><img src="/pieces/celtic/wK.svg" alt=""><textarea rows="1"></textarea><input>',
  );
  app.querySelector('textarea')!.value = 'a question\nin two lines';
  app.querySelector('input')!.value = 'Sicilian';
  app.querySelector('.list')!.scrollTop = 70;
  const drawn = drawPicture(writePicture(app)!);
  expect(drawn.querySelector('.rail')!.outerHTML).toBe('<header class="rail"><button aria-current="page" class="tab on">Caf\u00e9 &amp; &lt;b&gt;</button></header>');
  expect(drawn.querySelector<HTMLElement>('.sheet')!.style.cssText).toBe('transform: translate(4px, 8px); width: 320px;');
  expect(drawn.querySelector('path')!.namespaceURI).toBe('http://www.w3.org/2000/svg');
  expect(drawn.querySelector('img')!.getAttribute('src')).toBe('/pieces/celtic/wK.svg');
  expect(drawn.querySelector('textarea')!.value).toBe('a question\nin two lines');
  expect(drawn.querySelector('input')!.value).toBe('Sicilian');
  scrollBack(drawn);
  expect(drawn.querySelector('.list')!.scrollTop).toBe(70);
});

test('a drawing has everything that says how it is drawn: the holes in it, where its words stand, and what happens when it is stretched', () => {
  const drawing =
    '<svg preserveAspectRatio="none" viewBox="0 0 24 24"><path d="M0 0h24v24h-24z" fill="currentColor" fill-rule="evenodd"></path>' +
    '<path d="M0 9h9" stroke-width="2" vector-effect="non-scaling-stroke"></path><text text-anchor="middle" x="12" y="12">??</text></svg>';
  expect(again(drawing).innerHTML).toBe(drawing);
});

test('a piece in front of a move is a drawing within the style, with a mask of its own in it', () => {
  const style = `mask-image: url("data:image/svg+xml,${encodeURIComponent('<svg><mask id="cut"/><path mask="url(#cut)"/></svg>').replaceAll('(', '(')}"); width: 1em;`;
  const app = page('<b>12.<span class="fig"></span>e2</b>');
  app.querySelector('.fig')!.setAttribute('style', style);
  expect(style).toContain('url(%23cut)');
  expect(drawPicture(writePicture(app)!).querySelector('.fig')!.getAttribute('style')).toBe(style);
});

test('it is the same text for the same page, which is how the first screen knows that the app has got as far', () => {
  const inside = '<p class="says">White is a little better here.</p><p class="says">White is a little better here.</p>';
  expect(writePicture(page(inside))).toBe(writePicture(page(inside)));
  expect(writePicture(page(inside))).not.toBe(writePicture(page(inside.replace('better', 'worse'))));
  // A place that became the open one while the page was used, and one that has been open from the beginning.
  const [became, began] = ['data-stop="1" aria-current="page"', 'aria-current="page" data-stop="1"'].map((says) => writePicture(page(`<button class="the way to all the games" ${says}>Games</button>`)));
  expect(became).toBe(began);
});

test('what is there for a hand or a reader is left out, and so is where a link goes', () => {
  const drawn = again('<span class="sr-only">Board</span><div class="grid"><i data-square="e4"></i></div><a href="/games/g1" data-testid="game" class="game">A game</a><div class="tip">Alt</div>');
  expect(drawn.innerHTML).toBe('<a class="game" href="">A game</a>');
});

test('what is far out of sight is not looked into, and is as high as it was and as far from what is before it, so that nothing else moves', () => {
  const drawn = again('<ol><li data-at="100">seen</li><li data-at="5000" data-high="48" class="row"><b>not seen</b></li></ol>');
  const [first, far] = drawn.querySelectorAll('li');
  expect(first!.textContent).toBe('seen');
  expect([far!.textContent, far!.className, far!.getAttribute('style')]).toEqual(['', 'row', ';box-sizing:border-box;height:48px;min-height:0;margin-top:4800px']);
  // One that only a phone shows is not what it stands under.
  expect(again('<ol><li data-at="100">seen</li><li data-at="0" data-high="0" style="display:none">On a phone</li><li data-at="5000"><b>not seen</b></li></ol>').querySelectorAll('li')[2]!.style.marginTop).toBe('4800px');
  // The head of a long list goes along with it, and so says nothing about where the rest of the page begins.
  expect(again('<ol><li data-at="100" style="position:sticky">Games</li><li data-at="-5000"><b>not seen</b></li></ol>').querySelectorAll('li')[1]!.style.marginTop).toBe('');
  // In a row or a grid the space between them is no margin.
  expect(again('<ol style="display:grid"><li data-at="100">seen</li><li data-at="5000"><b>not seen</b></li></ol>').querySelectorAll('li')[1]!.style.marginTop).toBe('');
});

test('there is no picture of a page with something on it that cannot be drawn again, or with too much on it', () => {
  expect(writePicture(page('<p>a</p><iframe></iframe>'))).toBeNull();
  expect(writePicture(page('<video></video>'))).toBeNull();
  expect(writePicture(page(Array.from({ length: 9000 }, (_, at) => `<p class="a-${at}-of-many-that-are-long">${at}</p>`).join('')))).toBeNull();
});

test('text that somebody else has written makes nothing that can do anything', () => {
  const bad = [
    '', 'null', '7', '[]', '{}', '[[],7]', '[[],["div"]]', '[[],["div",{},{}]]', '[[],["div",{"class":3}]]', '[[],["div",{"class":null}]]', '[["a"],["div",{},4]]',
    '[[],["script",{},"alert(1)"]]', '[[],["iframe",{}]]', '[[],["style",{},"*{}"]]', '[[],["svg",{},["foreignObject",{}]]]', '[[],["svg",{},["use",{"href":"#a"}]]]',
    '[[],["div",{"onclick":"alert(1)"}]]', '[[],["div",{"id":"root"}]]', '[[],["img",{"srcset":"https://example.com/x.svg"}]]',
    '[[],["a",{"href":"javascript:alert(1)"}]]', '[[],["a",{"href":"https://example.com"}]]', '[[],["img",{"src":"https://example.com/x.svg"}]]',
    '[[],["img",{"src":"/pieces/celtic/wK.svg?x"}]]', '[[],["img",{"src":"/api/players"}]]', '[[],["svg",{},["image",{"href":"//example.com/x.svg"}]]]',
    '[[],["div",{"style":"background:url(https://example.com/x)"}]]', '[[],["div",{"style":"background:url(\\"/api/players\\")"}]]', '[[],["div",{"style":"background:u\\\\72l(x)"}]]',
    '[[],["div",{"style":"background:URL(https://example.com/x)"}]]', '[[],["div",{"style":"background:url(\\"data:image/svg+xml,a\\"),url(https://example.com/x)"}]]',
  ];
  for (const written of bad) expect([written, (() => { try { return drawPicture(written).outerHTML; } catch { return 'nothing'; } })()]).toEqual([written, 'nothing']);
  // Words are words, whatever stands in them.
  expect(drawPicture('[["<img src=x onerror=alert(1)>"],["p",{"title2":"a"}]]'.replace('{"title2":"a"}', '{},0')).innerHTML).toBe('&lt;img src=x onerror=alert(1)&gt;');
});
