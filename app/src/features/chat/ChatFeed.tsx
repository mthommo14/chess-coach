import { forwardRef, Fragment, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { KeyboardChatScrollView } from 'react-native-keyboard-controller';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';

import { AssistantMessage, type ReplyActions } from './AssistantMessage';
import type { TranscriptItem, UserItem } from './chatReducer';
import { ChatEmptyState } from './ChatEmptyState';
import { isAtEnd, JUMP_BUTTON_DISTANCE } from './endFollow';
import { UserMessage } from './UserMessage';

const FEED_PADDING_TOP = 12;
const FEED_HORIZONTAL_PADDING = 16;
// Keep reading width comfortable on wide screens and the web (T3: 960, minus padding).
const CONTENT_MAX_WIDTH = 720;

export interface ChatFeedHandle {
  scrollToEnd: (animated: boolean) => void;
}

export interface ChatFeedProps {
  readonly items: readonly TranscriptItem[];
  /** Items that existed when the app opened; only newer ones play an entrance. */
  readonly initialIds: ReadonlySet<string>;
  readonly bottomPadding: number;
  /** The safe-area bottom inset, which the keyboard covers when it opens. */
  readonly keyboardOffset: number;
  readonly onShowJumpChange: (show: boolean) => void;
  readonly actions: ReplyActions;
  /** The width the feed has: the window on a phone, the chat column beside the board. */
  readonly width: number;
  /** Shown before the first message; the welcome when left out. */
  readonly empty?: ReactNode;
  /** Shown over one of the player's messages. */
  readonly above?: (item: UserItem) => ReactNode;
}

/**
 * The conversation. It follows new content only while the reader is at the end, and
 * re-arms only when they return to the end itself (T3's threadFeedEndFollow).
 */
export const ChatFeed = forwardRef<ChatFeedHandle, ChatFeedProps>(function ChatFeed(props, ref) {
  const { width } = props;
  const empty = props.items.length === 0;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const following = useRef(true);
  const metrics = useRef({ content: 0, viewport: 0, offset: 0, inset: 0 });
  const [showJump, setShowJump] = useState(false);
  const { onShowJumpChange } = props;

  const contentWidth = Math.min(width, CONTENT_MAX_WIDTH) - FEED_HORIZONTAL_PADDING * 2;

  const scrollToEnd = (animated: boolean) => {
    following.current = true;
    scrollRef.current?.scrollToEnd({ animated });
  };

  useImperativeHandle(ref, () => ({ scrollToEnd }));

  useEffect(() => {
    onShowJumpChange(showJump);
  }, [showJump, onShowJumpChange]);

  // The space under the feed grows when the working capsule or an error notice appears above the
  // composer. That does not always report a content size change, so follow the end here as well.
  const { bottomPadding } = props;
  useEffect(() => {
    if (!following.current || empty) return;
    const frame = requestAnimationFrame(() => {
      if (following.current) scrollRef.current?.scrollToEnd({ animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [bottomPadding, empty]);

  // Sending a message always brings the end into view.
  const lastItem = props.items[props.items.length - 1];
  const lastUserId = [...props.items].reverse().find((item) => item.kind === 'user')?.id;
  useEffect(() => {
    if (lastUserId && !props.initialIds.has(lastUserId)) {
      following.current = true;
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [lastUserId, props.initialIds]);

  const measure = () => {
    const { content, viewport, offset, inset } = metrics.current;
    const distance = content + inset - viewport - offset;
    const shouldShow = distance > JUMP_BUTTON_DISTANCE;
    setShowJump((current) => (current === shouldShow ? current : shouldShow));
    return distance;
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    metrics.current = {
      ...metrics.current,
      content: contentSize.height,
      viewport: layoutMeasurement.height,
    };
    const previousOffset = metrics.current.offset;
    metrics.current = { ...metrics.current, offset: contentOffset.y };
    const distance = measure();
    // Reaching the end re-arms following; scrolling up away from it stops following.
    if (isAtEnd(distance)) following.current = true;
    else if (contentOffset.y < previousOffset - 1) following.current = false;
  };

  const followEnd = () => {
    scrollRef.current?.scrollToEnd({ animated: false });
    // The web reports size changes before the new layout is scrollable; settle a frame later.
    requestAnimationFrame(() => {
      if (following.current) scrollRef.current?.scrollToEnd({ animated: false });
    });
  };

  const onContentSizeChange = (_: number, height: number) => {
    metrics.current = { ...metrics.current, content: height };
    // Content that shrinks to fit sends no scroll event, so a jump button left over from before goes here.
    if (empty || following.current) setShowJump(false);
    // What stands in for a conversation is read from its top.
    if (empty) return;
    if (following.current) followEnd();
    else measure();
  };

  const onLayout = (event: LayoutChangeEvent) => {
    metrics.current = { ...metrics.current, viewport: event.nativeEvent.layout.height };
    if (following.current && !empty) followEnd();
  };

  return (
    <KeyboardChatScrollView
      ref={scrollRef}
      style={styles.scroll}
      offset={props.keyboardOffset}
      keyboardLiftBehavior="whenAtEnd"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustsScrollIndicatorInsets={false}
      scrollIndicatorInsets={{ bottom: props.bottomPadding }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: props.bottomPadding + space(3) },
        empty && styles.emptyContent,
      ]}
      onScroll={onScroll}
      scrollEventThrottle={16}
      onContentInsetChange={(insets) => {
        metrics.current = { ...metrics.current, inset: insets.bottom ?? 0 };
      }}
      onContentSizeChange={onContentSizeChange}
      onLayout={onLayout}
      testID="chat-feed"
    >
      {empty ? (
        (props.empty ?? <ChatEmptyState />)
      ) : (
        <View style={[styles.column, { width: contentWidth }]}>
          {props.items.map((item) =>
            item.kind === 'user' ? (
              <Fragment key={item.id}>
                {props.above?.(item)}
                <UserMessage item={item} maxWidth={contentWidth * 0.85} fresh={!props.initialIds.has(item.id)} />
              </Fragment>
            ) : item.kind === 'assistant' ? (
              <AssistantMessage key={item.id} item={item} fresh={!props.initialIds.has(item.id)} actions={props.actions} />
            ) : (
              <NoticeRow key={item.id} text={item.text} />
            ),
          )}
          {lastItem?.kind === 'user' ? <View style={styles.pendingSpace} /> : null}
        </View>
      )}
    </KeyboardChatScrollView>
  );
});

/** A line from the app between messages, with a hairline either side. */
function NoticeRow({ text }: { readonly text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.notice} accessible accessibilityRole="text" testID="chat-notice">
      <View style={[styles.noticeRule, { backgroundColor: colors.border }]} />
      <AppText textRole="caption" weight="medium" color={colors.foregroundMuted} style={styles.noticeText}>
        {text}
      </AppText>
      <View style={[styles.noticeRule, { backgroundColor: colors.border }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginVertical: space(4) },
  noticeRule: { flex: 1, height: StyleSheet.hairlineWidth },
  noticeText: { flexShrink: 1, maxWidth: '75%', textAlign: 'center' },
  content: { paddingTop: FEED_PADDING_TOP, alignItems: 'center' },
  emptyContent: { flexGrow: 1, alignItems: 'stretch', paddingHorizontal: FEED_HORIZONTAL_PADDING },
  column: { maxWidth: CONTENT_MAX_WIDTH },
  pendingSpace: { height: space(2) },
});
