// Joins the one text box to the thread on show, or to the page of the library over it.
import { useState } from 'react';

import { drawnNow } from '../board/hand';
import { lossOffers } from '../board/play/loss';
import { newGame, setUp } from '../board/play/open';
import { problemIn } from '../board/play/setup';
import { warningOffers } from '../board/play/warning';
import { setPen } from '../board/pen';
import { ask, askNext, flip, pasteBoard, playOnBoard, stop, write } from '../drive/actions';
import { useDraft } from '../drive/data';
import { useIsDown } from '../engine/engine';
import { HOW_MENU } from '../library/teach';
import { AskName } from '../shell/first/AskName';
import { Paste } from '../shell/Paste';
import { useNarrower } from '../shell/viewport';
import { shownFen } from '../store/line';
import { START_FEN } from '../store/model';
import { besideStanding, standing } from '../store/standing';
import { activeThread, boardOf } from '../store/threads';
import { choicesHere, choicesNow } from '../store/walk';
import { useWorkspace } from '../store/workspace';
import { showToast } from '../toast';
import type { MenuItem } from '../ui';
import { pressFor, withDrawing } from './aboutDrawing';
import { Choices } from './Choices';
import { press } from './doing';
import { useKnown } from './known';
import { offersOf, startOffers, withWhy, type Offer, type Offers } from './offers';
import { withLesson } from './pieces';
import { placeholderOf } from './placeholder';
import { ServerLine } from './ServerLine';
import { questionIn } from './spoken';
import { backToText, TextBox } from './TextBox';
import { offerTyped, playTyped, typedMove, whyNotTyped } from './typed';

/** On a phone narrower than this the pill has no room for the two beside everything else. `pill.css` has the same, less its margins. */
const PILL_WIDTH = 460;

const STATES = { idle: 'ready', running: 'answering', stopping: 'stopping' } as const;

/** `talk` is whether the talk is over it. What the coach asks belongs to that, and leaves the moves their room. */
export function Composer({ talk, phone }: { readonly talk: boolean; readonly phone: boolean }) {
  const space = useWorkspace();
  const draft = useDraft();
  const [pasting, setPasting] = useState(false);
  const { library } = space;
  const thread = activeThread(space);
  const board = boardOf(thread);
  const known = useKnown(board);
  const { status } = thread.chat.turn;
  const narrow = useNarrower(PILL_WIDTH);
  const byItself = lossOffers(known.lost, thread.chat.items, phone) ?? offersOf(board, known, thread);
  // What was offered last comes first, and what the app offers by itself waits until everything is said.
  const choices = library === null && talk ? choicesNow(thread) : null;
  const said = choices && withWhy(withLesson(choices, thread.chat.items)!, board, known.miss);
  // What is offered about somebody's games leaves room for what there is to say of the board.
  const asked: Offers | null = said && status === 'idle' && standing(said) === said ? besideStanding(said, byItself) : said;
  // The game stands still until it runs, so this waits for nothing.
  const starts = startOffers(board, useIsDown() && phone && talk);
  const offered: Offers | null = library !== null ? null : (warningOffers(board) ?? starts ?? asked ?? (talk && status === 'idle' && choicesHere(thread) === null ? byItself : null));
  const own = offered === null || offered === byItself || offered === starts;
  const drawn = library === null ? drawnNow(board) : null;
  const about = drawn && !drawn.asked && status === 'idle' && draft === '' ? pressFor(board, drawn) : null;
  const offers = about ? withDrawing(offered, own, about) : offered;
  const choose = (offer: Offer, at: Element, typed: boolean) => {
    if (typed) write('');
    press(offer, at);
    backToText();
  };
  /** A move for the game on the board is played there, and the coach is not asked. Neither is it about a position that cannot be: what was typed can be put right. */
  const isForBoard = (): boolean => {
    const uci = library === null ? playTyped(board, draft) : null;
    const refused = uci === null ? ((library === null ? whyNotTyped(board, draft) : null) ?? problemIn(draft)) : null;
    if (refused) showToast(refused);
    if (uci === null) return refused !== null;
    write('');
    playOnBoard(uci);
    backToText();
    return true;
  };
  const send = () => {
    const offer = offerTyped(offers?.options ?? [], draft);
    if (offer) {
      write('');
      // Its own button is pressed for it, because one can open a small menu there.
      return document.querySelectorAll<HTMLElement>('.answers .opt')[offers!.options.indexOf(offer)]?.click();
    }
    if (isForBoard()) return;
    if (ask(draft)) return backToText();
    // Another question is on its way in the thread this one is about, so it waits in the box there.
    write(draft);
    wait();
  };
  const wait = () => {
    // On a page of the library a question begins a talk of its own, which cannot wait for this one.
    if (library !== null) return showToast('The coach is still answering. What you wrote stays here.');
    askNext();
    backToText();
  };
  const later = () => {
    if (!isForBoard()) wait();
  };
  const menu: MenuItem[] = [
    { id: 'game', label: 'A new game', icon: 'swords', run: () => newGame() },
    { id: 'setup', label: 'Set up a position', icon: 'board', run: setUp },
    { id: 'paste', label: 'Paste a game or a position', icon: 'clipboard-paste', run: () => setPasting(true) },
    ...(narrow
      ? [
          { id: 'draw', label: 'Draw on the board', icon: 'pencil', run: () => setPen(true) } as const,
          { id: 'turn', label: 'Turn the board', icon: 'arrow-down-up', run: flip } as const,
        ]
      : []),
  ];
  const typed = library === null && !offerTyped(offers?.options ?? [], draft) ? typedMove(board, draft) : null;
  const fen = typed?.fen ?? shownFen(board);
  return (
    <>
      <TextBox
        value={draft}
        placeholder={placeholderOf(library, board, offered)}
        // Every question goes with the position on the board. The one that all games begin with says nothing.
        position={library === null && (fen !== START_FEN || drawn) ? { fen, flip: board.orientation === 'black', strokes: (typed ? null : drawn)?.strokes ?? [] } : null}
        move={typed?.san}
        state={STATES[status]}
        menu={menu}
        onWrite={write}
        onSend={send}
        onLater={later}
        onStop={stop}
        onPaste={pasteBoard}
      >
        <ServerLine said={library === null ? (thread.chat.error?.kind ?? null) : null} />
        {library === null ? <AskName board={board} /> : null}
        <div role="status">{library === null && thread.later ? <div className="heed"><span>This goes to the coach after the answer.</span></div> : null}</div>
        <Choices
          key={library ?? thread.id}
          choices={offers}
          own={own}
          question={asked && offered === asked ? questionIn(thread.chat.items) : null}
          waits={asked !== null && offered === asked && (board.subject.kind === 'walk' || board.line.moves.length === 0)}
          opens={({ act }) => (act?.kind === 'opening' || act?.kind === 'teach' ? HOW_MENU : undefined)}
          onChoose={choose}
        />
      </TextBox>
      {pasting ? <Paste onPaste={pasteBoard} onClose={() => setPasting(false)} /> : null}
    </>
  );
}
