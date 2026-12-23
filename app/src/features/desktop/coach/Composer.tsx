// Joins the one text box to the thread on show, or to the page of the library over it.
import { useState } from 'react';

import { ask, choose, pasteBoard, stop, write } from '../drive/actions';
import { useDraft } from '../drive/data';
import { Paste } from '../shell/Paste';
import type { LibraryView } from '../store/model';
import { activeThread } from '../store/threads';
import { choicesNow } from '../store/walk';
import { useWorkspace } from '../store/workspace';
import type { MenuItem } from '../ui';
import { Choices } from './Choices';
import { focusComposer, TextBox } from './TextBox';

const PAGE_ASKS: Readonly<Record<LibraryView, string>> = {
  games: 'Which game, or what about them?',
  puzzles: 'What do you want to practise?',
  lessons: 'What do you want to learn?',
  ai: 'Who should play whom?',
  encyclopedia: 'Look something up, or ask',
  progress: 'Ask how you are doing',
  you: 'Or tell me what to change',
};

export function Composer() {
  const space = useWorkspace();
  const draft = useDraft();
  const [pasting, setPasting] = useState(false);
  const { library } = space;
  const thread = activeThread(space);
  const { status } = thread.chat.turn;
  const start = (words: string) => () => {
    write(words);
    // The menu gives the focus back to its button first.
    requestAnimationFrame(focusComposer);
  };
  const menu: MenuItem[] = [
    { id: 'paste', label: 'Paste a game or a position', icon: 'clipboard-paste', run: () => setPasting(true) },
    { id: 'position', label: 'Ask about this position', icon: 'board', run: start('What should I look at here?') },
  ];
  return (
    <>
      <TextBox
        value={draft}
        placeholder={library ? PAGE_ASKS[library] : 'Ask anything'}
        state={status === 'idle' ? 'ready' : status === 'stopping' ? 'stopping' : 'answering'}
        menu={menu}
        onWrite={write}
        onSend={() => ask(draft)}
        onStop={stop}
        onPaste={pasteBoard}
      >
        <Choices key={library ?? thread.id} choices={library ? null : choicesNow(thread)} onChoose={choose} />
      </TextBox>
      {pasting ? <Paste onPaste={pasteBoard} onClose={() => setPasting(false)} /> : null}
    </>
  );
}
