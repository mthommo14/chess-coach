import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useSite } from '@/api/site';
import { START_FEN } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';

import { useChat } from './ChatProvider';

/** The empty chat: the profile's suggestions as chips, or a clear unreachable state. */
export function ChatEmptyState() {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const { hosted } = useSite();
  const { connection, profile, refreshConnection, draft } = useChat();
  const { sendMessage, state: board } = usePractice();

  if (connection === 'checking' && !profile) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.iconMuted} />
      </View>
    );
  }

  if (connection === 'unreachable') {
    return (
      <Animated.View entering={FadeIn.duration(200)} style={styles.center} testID="chat-unreachable">
        <EmptyState
          title="Can't reach the coach"
          detail={
            hosted
              ? 'Check your internet connection, then try again.'
              : 'Check that your PC is on, ChessBrain is running on it, and the phone is on the same Wi-Fi.'
          }
          action={<Button centered label="Try again" icon="retry" tone="primary" onPress={refreshConnection} />}
        />
      </Animated.View>
    );
  }

  // Sent here from another screen with a position and a question about it: that is what to talk about.
  if (draft.trim() && board.activity.kind === 'free' && board.start !== START_FEN) {
    const side = board.start.split(' ')[1] === 'b' ? 'Black' : 'White';
    return (
      <View style={styles.center} testID="chat-asking">
        <EmptyState title="Ask about this position" detail={`${side} to move. Your question is ready below.`} />
      </View>
    );
  }

  // The smallest phones have room for three without pushing the title under the header.
  const suggestions = (profile?.suggestions ?? []).slice(0, height < 640 ? 3 : undefined);
  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.center} testID="chat-empty">
      <EmptyState
        title="What should we work on?"
        detail={
          profile
            ? `I’ve been through ${profile.player.analysed_games} of your games. Ask about your play, or for puzzles.`
            : 'Ask for puzzles or about your play.'
        }
        action={
          suggestions.length > 0 ? (
            <View style={styles.chips}>
              {suggestions.map((suggestion, index) => (
                <Chip
                  key={suggestion}
                  label={suggestion}
                  testID={`suggestion-${index}`}
                  onPress={() => {
                    haptics.selection();
                    sendMessage(suggestion);
                  }}
                />
              ))}
            </View>
          ) : null
        }
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, justifyContent: 'center', paddingBottom: space(8) },
  chips: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space(2) },
});
