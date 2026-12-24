// Something to take along: a PGN or a FEN in the coach's words, whole and with a button that copies it.
import { useEffect, useState } from 'react';

import { toClipboard } from '../take/clipboard';
import { showToast } from '../toast';
import { Btn } from '../ui';

const SAID_MS = 2000;

export function Code({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), SAID_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    if (await toClipboard(text)) setCopied(true);
    else showToast('The browser did not let me copy it. Select it and copy it yourself.', { tone: 'error' });
  };
  return (
    <div className="code">
      <pre tabIndex={0}>{text}</pre>
      <Btn onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</Btn>
    </div>
  );
}
