// The window in which a player says what is wrong with a puzzle, a label or a pattern, in one line (wrong.ts).
import { useState, type FormEvent } from 'react';

import { api } from '@/api/client';

import { messageOf } from '../drive/walks';
import { showToast } from '../toast';
import { Btn, Field, Notation } from '../ui';
import { sayWrong, useWrong, type Wrong } from '../wrong';
import { closeOver, Over } from './Over';

/** The server keeps no more of a line. */
const MOST_LETTERS = 300;

export function SayWrong() {
  const wrong = useWrong();
  return wrong ? <Ask wrong={wrong} /> : null;
}

function Ask({ wrong: { about, move, name } }: { readonly wrong: Wrong }) {
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const line = words.trim();
  const send = async (event: FormEvent) => {
    event.preventDefault();
    // Enter comes here too while it is on its way, or with nothing written.
    if (busy || !line) return;
    const { currentTarget } = event;
    setBusy(true);
    setProblem(null);
    try {
      await api.sayWrong(about, line);
      closeOver({ currentTarget });
      showToast('Thank you. I have kept that.');
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <Over label="What is wrong?" className="say-wrong" onClose={() => sayWrong(null)}>
      <form onSubmit={(event) => void send(event)}>
        <h2>What is wrong?</h2>
        <p>{move ? <><Notation san={move} />: </> : null}{name}</p>
        <Field
          bare
          label="What is wrong, in one line"
          placeholder="Say it in one line"
          hint="I keep it with the position and the game it came from."
          problem={problem}
          value={words}
          maxLength={MOST_LETTERS}
          autoFocus
          spellCheck
          enterKeyHint="send"
          onChange={(event) => setWords(event.target.value)}
        />
        <div className="acts">
          <Btn type="submit" look="ink" busy={busy} disabled={!line}>Send</Btn>
          <Btn onClick={closeOver}>Cancel</Btn>
        </div>
      </form>
    </Over>
  );
}
