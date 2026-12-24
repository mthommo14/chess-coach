import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePractice } from '@/features/practice/PracticeProvider';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';

import type { ReplyActions } from './AssistantMessage';
import { ChatFeed, type ChatFeedHandle } from './ChatFeed';
import { useChat } from './ChatProvider';
import type { UserItem } from './chatReducer';
import { Composer, type ComposerProps } from './Composer';
import { ComposerErrorNotice } from './ComposerErrorNotice';
import { CONTROL_OVERLAY_OFFSET, WorkingControl } from './WorkingControl';
import type { WorkingStatus } from './workingStatus';

/** The conversation with the coach and the composer under it. */
export function ChatPane(props: {
  readonly width: number;
  readonly actions: ReplyActions;
  readonly visible: boolean;
  /** Shown before the first message instead of the phone's own welcome. */
  readonly empty?: ReactNode;
  /** What the text box says while it is empty. */
  readonly placeholder?: string;
  /** Shown over one of the player's messages. */
  readonly above?: (item: UserItem) => ReactNode;
  /** Stands in for the phone's text box. */
  readonly composer?: (props: ComposerProps) => ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const chat = useChat();
  const practice = usePractice();
  const { state } = chat;
  const feedRef = useRef<ChatFeedHandle>(null);
  const [composerHeight, setComposerHeight] = useState(0);
  const [showJump, setShowJump] = useState(false);
  const onShowJumpChange = useCallback((show: boolean) => setShowJump(show), []);

  // A failed turn's notice sits above the composer: bring the message it is about into view.
  useEffect(() => {
    if (!state.error) return;
    const frame = requestAnimationFrame(() => feedRef.current?.scrollToEnd(true));
    return () => cancelAnimationFrame(frame);
  }, [state.error]);

  // T3 keeps at least 12px under the composer on phones without a home indicator.
  const bottomInset = Math.max(insets.bottom, 12);
  const running = state.turn.status === 'running';
  const stopping = state.turn.status === 'stopping';

  const status: WorkingStatus | null = stopping
    ? { kind: 'stopping' }
    : running && state.turn.startedAt
      ? { kind: 'working', startedAt: state.turn.startedAt }
      : chat.connection === 'unreachable' && state.items.length > 0 && !state.error
        ? { kind: 'connection', label: "Can't reach the coach", onPress: chat.refreshConnection }
        : null;

  const send = () => {
    if (practice.sendMessage(chat.draft)) chat.setDraft('');
  };

  const composer: ComposerProps = {
    value: chat.draft,
    onChangeText: chat.setDraft,
    onSend: send,
    onStop: () => {
      haptics.light();
      chat.stop();
    },
    running,
    stopping,
    bottomInset,
    placeholder: props.placeholder,
    onHeightChange: setComposerHeight,
    accessory: (
      <>
        <WorkingControl
          status={status}
          showScrollToEnd={showJump && state.items.length > 0}
          onScrollToEnd={() => feedRef.current?.scrollToEnd(true)}
        />
        {state.error ? (
          <ComposerErrorNotice error={state.error} onRetry={state.error.retryOf ? chat.retry : null} onDismiss={chat.dismissError} />
        ) : null}
      </>
    ),
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.screen }]} testID="chat-pane">
      {chat.hydrated ? (
        <ChatFeed
          ref={feedRef}
          items={state.items}
          initialIds={chat.initialIds}
          bottomPadding={composerHeight + (status ? CONTROL_OVERLAY_OFFSET + 10 : 0)}
          keyboardOffset={insets.bottom}
          onShowJumpChange={onShowJumpChange}
          actions={props.actions}
          width={props.width}
          empty={props.empty}
          above={props.above}
        />
      ) : (
        <View style={styles.root} />
      )}
      <KeyboardStickyView offset={{ closed: 0, opened: bottomInset }} enabled={props.visible} style={styles.sticky}>
        {(props.composer ?? renderComposer)(composer)}
      </KeyboardStickyView>
    </View>
  );
}

const renderComposer = (props: ComposerProps) => <Composer {...props} />;

const styles = StyleSheet.create({
  root: { flex: 1 },
  sticky: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
