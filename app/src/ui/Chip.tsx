import { Pressable, StyleSheet } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';

import { AppText } from './AppText';

/** A tappable suggestion: fully rounded, bordered, on the card colour. */
export function Chip(props: { readonly label: string; readonly onPress: () => void; readonly testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      testID={props.testID}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: colors.card, borderColor: colors.border },
        pressed && { backgroundColor: colors.groupedCard },
      ]}
    >
      <AppText textRole="footnote" weight="medium" style={styles.label}>
        {props.label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Long suggestions wrap inside the chip instead of running off the screen.
  chip: {
    maxWidth: '100%',
    flexShrink: 1,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: space(4),
    paddingVertical: space(2.5),
  },
  label: { textAlign: 'center' },
});
