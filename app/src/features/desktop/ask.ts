// Taking a question to the coach from any screen.
import type { BoardGame, Color } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';
import { usePractice } from '@/features/practice/PracticeProvider';

import { isIdea } from './idea';
import { focusComposer } from './focus';
import { navigate } from './route';
import { showToast } from './toast';

/** The last question a button wrote. */
let written = '';

export function useAsk() {
  const { draft, setDraft } = useChat();
  const practice = usePractice();
  /** Leaves the question in the text box, to be sent or changed. */
  const ask = (question: string, position?: { readonly fen: string; readonly orientation: Color; readonly label?: string; readonly game?: BoardGame }) => {
    // A question a button wrote is replaced; one the player has typed or changed is not.
    if (draft.trim() && draft !== written) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    // The board goes with the message, so it must show what the question is about.
    if (position) practice.openPosition(position.fen, position.orientation, { label: position.label, game: position.game });
    else if (isIdea(practice.state.activity.id)) practice.clear();
    written = question;
    setDraft(question);
    navigate({ view: 'coach' });
    focusComposer();
  };
  /** Sends a question the player has already read on the button, about what is on the board. It waits like any other while the coach is busy or the player has words of their own in the box. */
  const send = (question: string) => {
    if ((draft.trim() && draft !== written) || !practice.sendMessage(question)) return ask(question);
    setDraft('');
    navigate({ view: 'coach' });
    focusComposer();
  };
  return { ask, send };
}
