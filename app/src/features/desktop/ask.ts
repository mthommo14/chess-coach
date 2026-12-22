// Taking a question to the coach from any screen. It waits in the text box; nothing is sent.
import type { Color } from '@/api/types';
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
  return (question: string, position?: { readonly fen: string; readonly orientation: Color; readonly label?: string }) => {
    // A question a button wrote is replaced; one the player has typed or changed is not.
    if (draft.trim() && draft !== written) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    // The board goes with the message, so it must show what the question is about.
    if (position) practice.openPosition(position.fen, position.orientation, { label: position.label });
    else if (isIdea(practice.state.activity.id)) practice.clear();
    written = question;
    setDraft(question);
    navigate({ view: 'coach' });
    focusComposer();
  };
}
