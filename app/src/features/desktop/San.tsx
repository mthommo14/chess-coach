// A move as a chess book prints it: a little piece in place of its letter. The letter is still in the page, unseen, so
// what is copied is "Nf3", and a screen reader gets "knight f3".
import type { FocusEvent, PointerEvent, ReactNode } from 'react';

import { useAppearance } from './appearance';
import { FIGURINE_BOX, FIGURINES } from './board/pieceArt';
import { sayMove } from './format';

type Piece = keyof typeof FIGURINES;

const MASKS = Object.fromEntries(
  Object.entries(FIGURINES).map(([piece, inside]) => [piece, { maskImage: `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FIGURINE_BOX}">${inside}</svg>`)}")` }]),
) as Record<Piece, { maskImage: string }>;

/** The narrow ones stand as close to the letters beside them as the wide ones do. */
const CLOSER: { readonly [piece in Piece]?: { readonly marginInline: string } } = {
  B: { marginInline: '-0.06em -0.08em' },
  R: { marginInline: '-0.03em -0.05em' },
};

/** A piece in the colour and at the size of the text around it. */
export const Figurine = ({ piece }: { readonly piece: Piece }) => <span className="fig" style={MASKS[piece]} aria-hidden />;

/** Only the signs of a move, for something that has a name of its own. */
export function Notation({ san }: { readonly san: string }) {
  const { notation } = useAppearance();
  if (notation === 'letters') return san;
  // The piece that moves, with or without a number before it, and the one a pawn becomes.
  return san.split(/((?<=^(?:\d+\.+)?)[KQRBN]|(?<==)[QRBN])/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="fig" style={{ ...MASKS[part as Piece], ...CLOSER[part as Piece] }}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** A move. With `onPress` it is a button that shows the position after it. */
export function San({ san, number = '', className = 'move', current = false, onPress, onPoint, stop, children }: {
  readonly san: string;
  /** "5." or "5..." before it. */
  readonly number?: string;
  /** `move` in a sentence, or the class of a list of moves. */
  readonly className?: string;
  /** The move on the board. */
  readonly current?: boolean;
  readonly onPress?: () => void;
  /** Somebody has come to it, with the pointer or with a key, and null when they have left it. A finger only presses. */
  readonly onPoint?: (how: 'pointer' | 'key' | null) => void;
  /** Its place in a list that is one stop of the Tab key, from `useStops`. */
  readonly stop?: { readonly 'data-stop': number; readonly tabIndex: number };
  /** After the move: a grade. */
  readonly children?: ReactNode;
}) {
  const signs = (
    <>
      {number}
      <Notation san={san} />
      {children}
    </>
  );
  const said = `${number ? `${number} ` : ''}${sayMove(san)}`;
  if (onPress) {
    const point = onPoint && {
      onPointerEnter: ({ pointerType }: PointerEvent) => {
        if (pointerType !== 'touch') onPoint('pointer');
      },
      onPointerLeave: () => onPoint(null),
      onFocus: ({ currentTarget }: FocusEvent) => {
        if (currentTarget.matches(':focus-visible')) onPoint('key');
      },
      onBlur: () => onPoint(null),
    };
    return (
      <button type="button" className={className} aria-label={said} aria-current={current || undefined} onClick={onPress} {...point} {...stop}>
        {signs}
      </button>
    );
  }
  return (
    <span className={className}>
      <span aria-hidden>{signs}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}
