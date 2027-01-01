// "What shall I call you?" for somebody who played before saying anything. It is asked once, over the text box, when a
// first game is over.
import { useState } from 'react';

import { keyFor } from '@/api/player';
import { changePlayer } from '@/features/players/change';
import { usePlayers } from '@/features/players/usePlayers';

import { backToText } from '../../coach/TextBox';
import { messageOf } from '../../drive/walks';
import type { Board } from '../../store/model';
import { resultOf } from '../../store/play';
import { showToast } from '../../toast';
import { Btn, IconBtn } from '../../ui';
import { isComposing } from '../keymap';

const KEY = 'chess-coach.no-name.v1';

function saidNo(): boolean {
  try {
    return window.localStorage.getItem(keyFor(KEY)) !== null;
  } catch {
    return false;
  }
}

export function AskName({ board }: { readonly board: Board }) {
  const { loaded } = usePlayers();
  const [closed, setClosed] = useState(saidNo);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (closed || !loaded || loaded.name || loaded.username || resultOf(board) === null) return null;

  const close = () => {
    setClosed(true);
    backToText();
    try {
      window.localStorage.setItem(keyFor(KEY), 'no');
    } catch {
      // No storage: it is asked again after the next visit.
    }
  };
  const save = () => {
    const given = name.trim();
    if (given === '' || busy) return;
    setBusy(true);
    changePlayer({ name: given }).then(
      () => {
        // The question goes, and with it what had the focus.
        backToText();
        showToast(`Hello, ${given}`);
      },
      (error: unknown) => {
        setBusy(false);
        showToast(messageOf(error), { tone: 'error' });
      },
    );
  };
  return (
    <div className="ask-name">
      <input
        type="text"
        aria-label="What shall I call you?"
        placeholder="What shall I call you?"
        value={name}
        maxLength={40}
        autoComplete="given-name"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          // It stands in the form of the text box, which has an Enter of its own.
          if (event.key !== 'Enter' || isComposing(event.nativeEvent)) return;
          event.preventDefault();
          save();
        }}
      />
      {name.trim() ? <Btn look="quiet" busy={busy} onClick={save}>Save</Btn> : null}
      <IconBtn icon="x" label="Do not ask for my name" onClick={close} />
    </div>
  );
}
