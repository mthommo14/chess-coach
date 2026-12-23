import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ReplyActions } from '@/features/chat/AssistantMessage';
import { ChatPane } from '@/features/chat/ChatPane';
import { useChat } from '@/features/chat/ChatProvider';
import { PlayerSwitch } from '@/features/players/PlayerSwitch';
import { PracticePane } from '@/features/practice/PracticePane';
import { usePractice } from '@/features/practice/PracticeProvider';
import { refreshSetSummaries } from '@/features/puzzle/setSummaries';
import { clampPracticeWidth, defaultPracticeWidth } from '@/features/workspace/paneRules';
import { PaneDivider } from '@/features/workspace/PaneDivider';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { AppText } from '@/ui/AppText';
import { IconButton } from '@/ui/IconButton';
import { SegmentedControl } from '@/ui/SegmentedControl';

/**
 * Chat and Practice. On a wide screen they sit side by side with a divider between them; on a
 * phone one shows at a time, switched by the control in the header (see docs/t3-port-notes.md).
 */
export default function WorkspaceScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const chat = useChat();
  const practice = usePractice();
  const workspace = useWorkspace();
  const { layout, panes, select } = workspace;
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const dragStart = useRef(0);
  const [dragWidth, setDragWidth] = useState<number | null>(null);

  // The puzzle set cards show how far each set has got, so fetch it whenever the screen is shown.
  useFocusEffect(
    useCallback(() => {
      void refreshSetSummaries();
    }, []),
  );

  const { openEvent, openSet } = practice;
  const actions = useMemo<ReplyActions>(
    () => ({
      openBoardEvent: (event) => {
        openEvent(event);
        select('practice');
      },
      openSet: (set, restart) => {
        openSet(set.id, { restart });
        select('practice');
      },
      openSetById: (setId) => {
        openSet(setId);
        select('practice');
      },
    }),
    [openEvent, openSet, select],
  );

  const running = chat.state.turn.status !== 'idle';
  const subtitle =
    chat.connection === 'unreachable'
      ? "Can't reach the coach"
      : chat.profile
        ? [chat.profile.player.username, chat.profile.player.rapid_rating && `${chat.profile.player.rapid_rating} rapid`].filter(Boolean).join(' · ')
        : null;

  const setsButton = (
    <IconButton
      icon="list"
      accessibilityLabel="Puzzle sets"
      size={38}
      iconSize={21}
      testID="open-sets"
      onPress={() => {
        haptics.selection();
        router.push('/sets');
      }}
    />
  );
  const newChatButton = (
    <IconButton
      icon="compose"
      accessibilityLabel="New chat"
      size={38}
      iconSize={21}
      disabled={running || chat.state.items.length === 0}
      testID="new-chat"
      onPress={() => {
        haptics.selection();
        chat.newChat();
      }}
    />
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setArea((current) => (current && current.width === width && current.height === height ? current : { width, height }));
  };

  const split = layout === 'split';
  const total = area?.width ?? 0;
  const practiceWidth = split && area
    ? clampPracticeWidth(dragWidth ?? workspace.practiceWidth ?? defaultPracticeWidth(total), total)
    : total;
  const chatWidth = split ? Math.max(0, total - practiceWidth) : total;
  const chatVisible = split || panes.active === 'chat';
  const practiceVisible = split || panes.active === 'practice';

  return (
    <View style={[styles.root, { backgroundColor: colors.screen }]}>
      <Stack.Screen
        options={
          split
            ? {
                headerTitle: () => <HeaderTitle subtitle={subtitle} alert={chat.connection === 'unreachable'} />,
                headerLeft: () => null,
                headerRight: () => (
                  <View style={styles.headerActions}>
                    {setsButton}
                    {newChatButton}
                  </View>
                ),
              }
            : {
                headerTitle: () => (
                  <SegmentedControl
                    width={total > 0 && total < 360 ? 196 : 220}
                    selected={panes.active}
                    onSelect={(pane) => {
                      if (pane !== panes.active) haptics.selection();
                      select(pane);
                    }}
                    options={[
                      { value: 'chat', label: 'Chat', badge: panes.unseen.chat, testID: 'pane-chat' },
                      { value: 'practice', label: 'Practice', badge: panes.unseen.practice, testID: 'pane-practice' },
                    ]}
                    testID="pane-switch"
                  />
                ),
                headerLeft: () => setsButton,
                headerRight: () => newChatButton,
              }
        }
      />
      <PlayerSwitch look="phone" />
      {Platform.OS === 'web' ? (
        <AppText textRole="caption" color={colors.foregroundSecondary} style={styles.hint}>
          To see your game reviews, widen the window or zoom out.
        </AppText>
      ) : null}
      <View style={styles.row} onLayout={onLayout}>
        {area ? (
          <>
            <View style={[split ? { width: chatWidth } : styles.fill, !chatVisible && styles.hidden]}>
              <ChatPane width={chatWidth} actions={actions} visible={chatVisible} />
            </View>
            {split ? (
              <PaneDivider
                practiceWidth={practiceWidth}
                onResizeStart={() => {
                  dragStart.current = practiceWidth;
                }}
                onResizeBy={(delta) => setDragWidth(clampPracticeWidth(dragStart.current + delta, total))}
                onResizeEnd={() => {
                  setDragWidth((current) => {
                    if (current !== null) workspace.setPracticeWidth(current);
                    return null;
                  });
                }}
              />
            ) : null}
            <View style={[split ? { width: practiceWidth } : styles.fill, !practiceVisible && styles.hidden]}>
              <PracticePane
                width={practiceWidth}
                height={area.height}
                visible={practiceVisible}
                bottomInset={insets.bottom}
                onAskCoach={split ? null : () => select('chat')}
              />
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

function HeaderTitle(props: { readonly subtitle: string | null; readonly alert: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.title} accessible accessibilityRole="header">
      <AppText textRole="body" weight="semibold" numberOfLines={1}>
        ChessBrain
      </AppText>
      {props.subtitle ? (
        <AppText
          textRole="caption"
          weight="medium"
          color={props.alert ? colors.dangerForeground : colors.foregroundSecondary}
          numberOfLines={1}
          testID="header-subtitle"
        >
          {props.subtitle}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hint: { textAlign: 'center', paddingHorizontal: 12, paddingBottom: 4 },
  row: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  title: { alignItems: 'center' },
});
