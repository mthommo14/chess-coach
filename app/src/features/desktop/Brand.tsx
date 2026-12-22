// The C2-D2 pair and lettering. Both take the colour of the text around them; desktop.css gives them theirs.
const PAIR =
  'M5 32V26.3923H10A12 12 0 1 1 22 26.3923H27V32H22C22 46 28 46 28 54V58H32V32H37V26.3923H42A12 12 0 1 1 54 26.3923H59V32H64V64H0V58H4V54C4 46 10 46 10 32ZM42 32C42 46 36 46 36 54V58H60V54C60 46 54 46 54 32Z';
const C = 'M88 6V35H77C72 17 66 11 53 11C36 11 29 25 29 50S37 89 54 89C68 89 76 79 80 64H91L88 92C79 98 64 102 50 102C21 102 1 83 1 51C1 19 21 -2 53 -2C68 -2 78 2 88 6Z';
const D = 'M0 0H45C79 0 97 16 97 49C97 82 77 100 45 100H0V90L12 88V12L0 10ZM38 12V88H45C60 88 69 78 69 50S60 12 45 12Z';
const TWO = 'M3 100V88L36 56C48 44 53 36 53 25C53 15 48 10 38 10C30 10 24 13 22 17C29 18 33 24 33 31C33 39 27 44 19 44C10 44 4 37 4 28C4 11 20 -2 42 -2C64 -2 79 7 79 25C79 43 68 51 46 65L24 80H65L72 64H82L80 100Z';

/** The two pawns on c2 and d2: the coach. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 64 64" fill="currentColor" fillRule="evenodd" aria-hidden>
      <path d={PAIR} />
    </svg>
  );
}

/** The pair as a mask, for the chat's messages, which are not drawn here. */
export const MARK_MASK = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><path fill-rule='evenodd' d='${PAIR}'/></svg>`)}")`;

/** The pair with the name beside it. */
export function Signature() {
  return (
    <svg className="signature-art" viewBox="0 0 154 40" fill="currentColor" fillRule="evenodd" aria-hidden>
      <path className="signature-pair" transform="scale(0.625)" d={PAIR} />
      <g transform="translate(52 9) scale(0.24)">
        <path d={C} />
        <path transform="translate(96 0)" d={TWO} />
        <path d="M191 44H229V60H191Z" />
        <path transform="translate(242 0)" d={D} />
        <path transform="translate(342 0)" d={TWO} />
      </g>
    </svg>
  );
}
