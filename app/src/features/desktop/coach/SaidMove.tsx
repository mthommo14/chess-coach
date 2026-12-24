// A move in the coach's words. The board shows it for as long as one points at it, and keeps it when it is pressed. The one
// that is on the board is filled, as on the scoresheet.
import { useEffect, useRef } from 'react';

import { glimpse } from '../board/glimpse';
import { shownFen, type LastMove } from '../store/line';
import { usePick } from '../store/pick';
import { boardOnShow } from '../store/threads';
import { San } from '../ui';

export function SaidMove({ number, san, fen, last, onPress }: {
  readonly number: string;
  readonly san: string;
  /** The position after it. */
  readonly fen: string;
  readonly last: LastMove | null;
  readonly onPress: () => void;
}) {
  const current = usePick((space) => shownFen(boardOnShow(space)) === fen);
  const pointed = useRef(false);
  // Words can go from under the pointer, and nobody has left them then.
  useEffect(
    () => () => {
      if (pointed.current) glimpse.off();
    },
    [],
  );
  return (
    <San
      number={number}
      san={san}
      current={current}
      onPress={() => {
        glimpse.end();
        onPress();
      }}
      onPoint={(how) => {
        pointed.current = how !== null;
        if (how === null) glimpse.off();
        else glimpse.at({ fen, last }, how === 'key');
      }}
    />
  );
}
