// The question before something goes that somebody would miss.
import { useEffect, useRef, useState } from 'react';

import { messageOf } from '../../drive/walks';
import { closeOver, Over } from '../../shell/Over';
import { Btn } from '../../ui';

/** Mounted while it is open. It stays until `onYes` has ended, and says what went wrong. */
export function Question({ asks, says, yes, no, onYes, onClose }: {
  readonly asks: string;
  readonly says: string;
  readonly yes: string;
  readonly no: string;
  readonly onYes: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Enter pressed by mistake takes nothing away.
    place.current?.querySelector<HTMLElement>('button:last-child')?.focus();
  }, []);
  const go = () => {
    setBusy(true);
    setProblem(null);
    onYes().then(
      () => place.current?.closest('dialog')?.close(),
      (error: unknown) => {
        setBusy(false);
        setProblem(messageOf(error));
      },
    );
  };
  return (
    <Over label={asks} className="remove" onClose={onClose}>
      <h2>{asks}</h2>
      <p>{says}</p>
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div ref={place} className="acts">
        <Btn look="ink" busy={busy} onClick={go}>{yes}</Btn>
        <Btn onClick={closeOver}>{no}</Btn>
      </div>
    </Over>
  );
}
