import { useLayoutEffect, useRef } from 'react';

import { useChat } from '@/features/chat/ChatProvider';
import type { ComposerProps } from '@/features/chat/Composer';
import { resolveComposerSendPresentation } from '@/features/chat/composerSendPresentation';
import { shownFen, START_FEN, type PracticeState } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';

import { focusComposer } from './focus';
import { useGames } from './games';
import { Icon } from './Icon';
import { MenuBtn } from './ui';

/** What goes with a message, in two or three words. */
function goesAlong(state: PracticeState): string | null {
  const { kind } = state.activity;
  if (kind === 'puzzle') return 'Puzzle on the board';
  if (kind === 'line') return 'Line on the board';
  return shownFen(state) === START_FEN ? null : 'Current position';
}

/** The desktop's text box: what to ask over it, what goes with the message under it. */
export function DeskComposer(props: ComposerProps) {
  const { state } = usePractice();
  const { setDraft } = useChat();
  const analysed = useGames('all', 0).data?.games.find((game) => game.analysed);
  const send = resolveComposerSendPresentation({ running: props.running, stopping: props.stopping, hasContent: props.value.trim() !== '' });
  const submit = () => {
    if (send.action === 'send' && !send.disabled) props.onSend();
  };
  const slot = useRef<HTMLDivElement>(null);
  const { onHeightChange } = props;
  useLayoutEffect(() => {
    const box = slot.current!;
    const tell = () => onHeightChange?.(box.offsetHeight);
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(box);
    return () => watch.disconnect();
  }, [onHeightChange]);

  const write = (question: string) => {
    setDraft(question);
    focusComposer();
  };
  const along = goesAlong(state);
  const topics = [
    ...(along ? [{ id: 'board', label: along, icon: 'grid-2x2' as const, run: () => write('What should I look for in this position?') }] : []),
    ...(analysed ? [{ id: 'game', label: 'Last game', icon: 'library' as const, run: () => write(`What should I learn from my last game, against ${analysed.opponent}?`) }] : []),
    { id: 'week', label: 'What to practise', icon: 'puzzle' as const, run: () => write('What should I practise this week, and why?') },
  ];
  return (
    <div ref={slot} className="composer-slot" data-testid="composer">
      {props.accessory}
      <form
        className="desk-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onPointerDown={(event) => {
          // A press on the card's own ground goes to the text.
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          event.currentTarget.querySelector('textarea')!.focus();
        }}
      >
        <textarea
          data-testid="composer-input"
          aria-label="Message the coach"
          rows={2}
          value={props.value}
          placeholder={props.placeholder ?? 'Ask the coach'}
          onChange={(event) => props.onChangeText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
        />
        <div className="row">
          <MenuBtn title="Ask about" icon="plus" label="Pick something to ask about" items={topics} />
          <small className="about row">
            {along ? (
              <>
                <Icon name="grid-2x2" />
                {along}
              </>
            ) : null}
          </small>
          {send.action === 'stop' ? (
            <button type="button" className="btn square primary send" data-testid="composer-stop" aria-label={send.label} data-tip={send.label} disabled={send.disabled} onClick={props.onStop}>
              <Icon name="square" />
            </button>
          ) : (
            <button type="submit" className="btn square primary send" data-testid="composer-send" aria-label="Send" data-tip="Send" data-key="Enter" disabled={send.disabled}>
              <Icon name="arrow-up" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
