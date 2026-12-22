import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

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
  const { connection, profile, refreshConnection } = useChat();
  const { sendMessage } = usePractice();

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
          detail="Check that your PC is on, Chess Coach is running on it, and the phone is on the same Wi-Fi."
          action={<Button label="Try again" icon="retry" tone="primary" onPress={refreshConnection} />}
        />
      </Animated.View>
    );
  }

  const suggestions = profile?.suggestions ?? [];
  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.center} testID="chat-empty">
      <EmptyState
        title="What should we work on?"
        detail={
          profile
            ? `I’ve been through ${profile.player.analysed_games} of your games with Stockfish. Ask about your play, or for puzzles.`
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
