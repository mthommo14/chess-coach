import * as Clipboard from 'expo-clipboard';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { BoardEvent, LessonSummary, PuzzleSetSummary } from '@/api/types';
import { BoardSnapshot } from '@/features/practice/BoardSnapshot';
import { haptics } from '@/lib/haptics';
import { useTimes } from '@/lib/useTimes';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';

import type { AssistantItem } from './chatReducer';
import { Markdown } from './Markdown';
import { LessonCard, PuzzleSetCard } from './PuzzleSetCard';
import { ThinkingRow } from './ThinkingRow';
import { groupReplyParts } from './toolGroups';
import { ToolGroup } from './ToolRow';

/** What a reply's cards and snapshots open: they show in the Practice pane. */
export interface ReplyActions {
  readonly openBoardEvent: (event: BoardEvent) => void;
  readonly openSet: (set: PuzzleSetSummary, restart: boolean) => void;
  readonly openSetById: (setId: string) => void;
  /** Draws what was put on the board in its own way; a small picture when left out. */
  readonly renderBoard?: (event: BoardEvent) => ReactNode;
  /** Left out where there is no lesson screen. */
  readonly openLesson?: (lesson: LessonSummary) => void;
}

export function AssistantMessage(props: { readonly item: AssistantItem; readonly fresh: boolean; readonly actions: ReplyActions }) {
  const { colors } = useTheme();
  const times = useTimes();
  const { item } = props;
  const streaming = item.status === 'streaming';
  const last = item.parts[item.parts.length - 1];
  // Like T3, show "Thinking" until content arrives and again between finished tool calls.
  const thinking = streaming && (last === undefined || (last.kind === 'tool' && last.status !== 'running'));
  const text = item.parts.map((part) => (part.kind === 'text' ? part.text : '')).join('\n\n').trim();
  const finished = !streaming;

  return (
    <Animated.View
      entering={props.fresh ? FadeIn.duration(220) : undefined}
      style={[styles.root, finished ? styles.finished : styles.streaming]}
      testID={`assistant-message-${item.status}`}
    >
      <View style={styles.parts}>
        {groupReplyParts(item.parts).map((block, index) => (
          <View key={block.id} testID={`reply-${block.kind}`} style={{ marginTop: index === 0 ? 0 : space(2) }}>
            {block.kind === 'text' ? (
              <Markdown text={block.text} />
            ) : block.kind === 'tools' ? (
              <ToolGroup parts={block.parts} fresh={streaming} />
            ) : block.kind === 'board' ? (
              (props.actions.renderBoard?.(block.event) ?? <BoardSnapshot event={block.event} fresh={streaming} onOpen={props.actions.openBoardEvent} />)
            ) : block.kind === 'lesson' ? (
              <LessonCard lesson={block.lesson} fresh={streaming} onOpen={props.actions.openLesson} onPuzzles={props.actions.openSetById} />
            ) : (
              <PuzzleSetCard set={block.set} fresh={streaming} onOpen={props.actions.openSet} />
            )}
          </View>
        ))}
        {thinking ? (
          <View style={{ marginTop: item.parts.length > 0 ? 1 : 0 }}>
            <ThinkingRow />
          </View>
        ) : null}
      </View>
      {finished ? (
        <View style={styles.meta}>
          {text.length > 0 ? <CopyButton text={text} /> : null}
          {item.status === 'stopped' ? (
            <AppText textRole="label" weight="medium" color={colors.foregroundSecondary}>
              Stopped ·
            </AppText>
          ) : null}
          {item.status === 'failed' ? (
            <AppText textRole="label" weight="medium" color={colors.dangerForeground}>
              Not finished ·
            </AppText>
          ) : null}
          <AppText textRole="label" weight="medium" color={colors.foregroundSecondary} tabular>
            {times.formatTime(item.createdAt)}
          </AppText>
        </View>
      ) : null}
    </Animated.View>
  );
}

function CopyButton({ text }: { readonly text: string }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? 'Copied' : 'Copy message'}
      hitSlop={8}
      onPress={() => {
        void Clipboard.setStringAsync(text).then(() => {
          haptics.success();
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      style={({ pressed }) => [styles.copy, pressed && styles.pressed]}
    >
      {copied ? (
        <Icon name="checkmark" size={13} color={colors.successForeground} weight="semibold" />
      ) : (
        <Icon name="copy" size={13} color={colors.iconSubtle} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 3.5 },
  streaming: { marginBottom: space(1) },
  finished: { marginBottom: space(5) },
  parts: { minWidth: 0 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space(1), marginTop: space(1) },
  copy: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', marginLeft: -7 },
  pressed: { opacity: 0.6 },
});
