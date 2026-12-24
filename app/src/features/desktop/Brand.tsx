// The name and its sign. dev/build-icons.mjs draws the favicon and the app's icons from the same path.

/** A speech bubble with two squares of a chessboard cut out of it, in a box of 24. */
const SIGN =
  'M7 2h10a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5h-6.2L6.4 22.3A.85.85 0 0 1 5 21.6V18.6A5 5 0 0 1 2 14V7a5 5 0 0 1 5-5zM12 5.5h3.6a2 2 0 0 1 2 2v3H12zM6.4 10.5H12v5H8.4a2 2 0 0 1-2-2z';

/** The coach's picture, in the colour of the thread around it. */
export const Sign = ({ size = 24 }: { readonly size?: number }) => (
  <svg className="sign" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    <path fillRule="evenodd" d={SIGN} />
  </svg>
);

/** The sign with the name beside it. */
export const Name = () => (
  <span className="name">
    <Sign size={22} />
    ChessBrain
  </span>
);
