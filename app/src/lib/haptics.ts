// Haptics the way T3 Code uses them: a selection tick for taps that open or toggle
// something, a success notification when something completes, and an error notification
// when a move is wrong. Haptics do nothing on the web.
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

export const haptics = {
  selection() {
    if (enabled) void Haptics.selectionAsync().catch(() => undefined);
  },
  light() {
    if (enabled) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  },
  success() {
    if (enabled)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  },
  error() {
    if (enabled)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  },
};
