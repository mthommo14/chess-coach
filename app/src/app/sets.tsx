import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '@/api/client';
import { useSite } from '@/api/site';
import type { PuzzleSetSummary } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { setProgressText, setStatus, useSetProgress } from '@/features/puzzle/setProgress';
import { rememberSetSummaries } from '@/features/puzzle/setSummaries';
import { signOut } from '@/features/signin/SignInGate';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { haptics } from '@/lib/haptics';
import { formatPerthDateTime } from '@/lib/time';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorBanner } from '@/ui/ErrorBanner';
import { Icon } from '@/ui/Icon';

export default function SetsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [sets, setSets] = useState<PuzzleSetSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);
  const { hosted } = useSite();
  const leave = () => {
    signOut().catch(() => setError('You are still signed in. Try again.'));
  };

  const load = useCallback((manual: boolean) => {
    if (manual) setRefreshing(true);
    api
      .puzzleSets()
      .then((next) => {
        loaded.current = true;
        setSets(next);
        rememberSetSummaries(next);
        setError(null);
      })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'The puzzle sets could not be loaded.'))
      .finally(() => setRefreshing(false));
  }, []);

  // Reload whenever the list comes into view, so progress is current after playing a set.
  useFocusEffect(
    useCallback(() => {
      load(false);
    }, [load]),
  );

  if (!sets && error) {
    return (
      <View style={[styles.center, { backgroundColor: colors.screen }]}>
        <EmptyState
          title="Couldn't load your sets"
          detail={error}
          action={<Button centered label="Try again" icon="retry" tone="primary" onPress={() => load(true)} />}
        />
      </View>
    );
  }

  if (!sets) {
    return (
      <View style={[styles.center, { backgroundColor: colors.screen }]}>
        <ActivityIndicator color={colors.iconMuted} />
      </View>
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.screen }}
      data={sets}
      keyExtractor={(set) => set.id}
      contentContainerStyle={[styles.list, { paddingBottom: space(4) + insets.bottom }, sets.length === 0 && styles.grow]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.iconMuted} />}
      ListHeaderComponent={
        error ? (
          <View style={styles.inlineError}>
            <ErrorBanner message={error} />
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <View style={styles.center}>
          <EmptyState
            title="No puzzle sets yet"
            detail="Ask the coach for some puzzles and they will show up here."
            action={<Button centered label="Back to the chat" icon="bubble" tone="primary" onPress={() => router.back()} />}
          />
        </View>
      }
      ListFooterComponent={
        hosted ? (
          <View style={styles.signOut}>
            <Button centered label="Sign out" tone="text" size="compact" onPress={leave} testID="sign-out" />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => <SetRow set={item} />}
      testID="sets-list"
    />
  );
}

function SetRow({ set }: { readonly set: PuzzleSetSummary }) {
  const { colors } = useTheme();
  const practice = usePractice();
  const workspace = useWorkspace();
  const status = setStatus(set, useSetProgress(set.id));
  const progress = setProgressText(status);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${set.title}, ${progress}`}
      onPress={() => {
        haptics.selection();
        // The set plays on the board in the Practice pane, where it resumes at the next puzzle.
        practice.openSet(set.id);
        workspace.select('practice');
        router.back();
      }}
      style={({ pressed }) => [styles.row, { borderBottomColor: colors.border }, pressed && { backgroundColor: colors.groupedCard }]}
      testID={`set-row-${set.id}`}
    >
      <View style={styles.rowBody}>
        <AppText textRole="body" weight="semibold" numberOfLines={2}>
          {set.title}
        </AppText>
        <AppText
          textRole="footnote"
          weight="medium"
          color={status.kind === 'done' ? colors.successForeground : colors.foregroundSecondary}
          tabular
          testID={`set-progress-${set.id}`}
        >
          {progress}
        </AppText>
        <AppText textRole="label" color={colors.foregroundMuted} numberOfLines={1}>
          {set.count} {set.count === 1 ? 'puzzle' : 'puzzles'} · {formatPerthDateTime(set.created_at)}
        </AppText>
      </View>
      <Icon name="chevronRight" size={15} color={colors.iconSubtle} weight="semibold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  grow: { flexGrow: 1 },
  list: { paddingHorizontal: space(4) },
  signOut: { paddingTop: space(6) },
  inlineError: { marginVertical: space(2) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    minHeight: 64,
    paddingVertical: space(3.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
});
