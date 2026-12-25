// The app is quick to begin, and what it does then takes longer than a picture may. So it lets the first screen be painted
// before it draws itself, or on a fast computer nobody would ever see that.

/** No picture is painted in a window that nobody looks at. */
const LONGEST_MS = 100;

/** Runs it as soon as the first screen has been painted, and at once where there is none. */
export function whenPainted(run: () => void) {
  if (document.visibilityState !== 'visible' || !document.querySelector('#first-screen > *')) return run();
  let waits = true;
  const once = () => {
    if (waits) run();
    waits = false;
  };
  // The picture is painted between the frame and what comes after it.
  requestAnimationFrame(() => setTimeout(once));
  setTimeout(once, LONGEST_MS);
}
