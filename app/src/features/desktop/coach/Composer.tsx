// Joins the one text box to the thread on show, or to the page of the library over it.
import { useState } from 'react';

import { newGame, setUp } from '../board/play/open';
import { warningOffers } from '../board/play/warning';
import { ask, pasteBoard, playOnBoard, stop, write } from '../drive/actions';
import { useDraft } from '../drive/data';
import { Paste } from '../shell/Paste';
import { activeThread, boardOf } from '../store/threads';
import { choicesNow } from '../store/walk';
import { useWorkspace } from '../store/workspace';
import type { MenuItem } from '../ui';
import { Choices } from './Choices';
import { press } from './doing';
import { useKnown } from './known';
import { offersOf, type Offer, type Offers } from './offers';
import { placeholderOf } from './placeholder';
import { ServerLine } from './ServerLine';
import { focusComposer, TextBox } from './TextBox';
import { offerTyped, playTyped } from './typed';

const STATES = { idle: 'ready', running: 'answering', stopping: 'stopping' } as const;

/** A finger that pressed an answer wants to see what comes of it, and not the keyboard over it. */
const hasKeys = () => window.matchMedia('(hover: hover)').matches;

export function Composer() {
  const space = useWorkspace();
  const draft = useDraft();
  const [pasting, setPasting] = useState(false);
  const { library } = space;
  const thread = activeThread(space);
  const board = boardOf(thread);
  const known = useKnown(board);
  const { status } = thread.chat.turn;
  // What was offered last comes first, and what the app offers by itself waits until everything is said.
  const offers: Offers | null = library !== null ? null : (warningOffers(board) ?? choicesNow(thread) ?? (status === 'idle' && thread.choices === null ? offersOf(board, known, thread) : null));
  const choose = (offer: Offer) => {
    press(offer);
    // The answers go away, and the keyboard stays where the talk goes on.
    if (hasKeys()) focusComposer();
  };
  const send = () => {
    const uci = library === null ? playTyped(board, draft) : null;
    const offer = offerTyped(offers?.options ?? [], draft);
    if (uci === null && !offer) return void ask(draft);
    write('');
    if (offer) press(offer);
    else playOnBoard(uci!);
  };
  const menu: MenuItem[] = [
    { id: 'game', label: 'A new game', icon: 'swords', run: () => newGame() },
    { id: 'setup', label: 'Set up a position', icon: 'board', run: setUp },
    { id: 'paste', label: 'Paste a game or a position', icon: 'clipboard-paste', run: () => setPasting(true) },
  ];
  return (
    <>
      <TextBox value={draft} placeholder={placeholderOf(library, board, offers)} state={STATES[status]} menu={menu} onWrite={write} onSend={send} onStop={stop} onPaste={pasteBoard}>
        <ServerLine said={library === null ? (thread.chat.error?.kind ?? null) : null} />
        <Choices key={library ?? thread.id} choices={offers} onChoose={choose} />
      </TextBox>
      {pasting ? <Paste onPaste={pasteBoard} onClose={() => setPasting(false)} /> : null}
    </>
  );
}
