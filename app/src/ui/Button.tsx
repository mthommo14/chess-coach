import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';

import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icons';

export interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: 'primary' | 'secondary' | 'danger' | 'text' | 'contrast';
  readonly icon?: IconName;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly fullWidth?: boolean;
  /** In the middle of its row, where it stands alone under centred text. */
  readonly centered?: boolean;
  readonly size?: 'default' | 'compact';
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

/** T3's Button: fully rounded, 44px tall (35px compact), medium label. */
// A compact button is drawn 35px tall; its touch area still reaches 44 points.
const COMPACT_SLOP = { top: 5, bottom: 5, left: 0, right: 0 };

export function Button(props: ButtonProps) {
  const { colors } = useTheme();
  const tone = props.tone ?? 'secondary';
  const disabled = Boolean(props.disabled || props.loading);
  const palette = {
    primary: [colors.primary, colors.primaryForeground],
    secondary: [colors.secondary, colors.secondaryForeground],
    danger: [colors.danger, colors.dangerForeground],
    text: ['transparent', colors.primaryText],
    contrast: [colors.foreground, colors.screen],
  } as const;
  const [background, foreground] = palette[tone];
  const labelColor = disabled ? colors.foregroundMuted : foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled, busy: Boolean(props.loading) }}
      disabled={disabled}
      onPress={props.onPress}
      hitSlop={props.size === 'compact' ? COMPACT_SLOP : undefined}
      testID={props.testID}
      style={({ pressed }) => [
        styles.base,
        props.size === 'compact' ? styles.compact : styles.regular,
        props.fullWidth ? styles.full : props.centered ? styles.centered : styles.self,
        {
          backgroundColor: disabled && tone !== 'text' ? colors.subtleStrong : background,
          borderColor: tone === 'secondary' ? colors.border : 'transparent',
        },
        props.disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {props.loading ? (
        <ActivityIndicator size="small" color={colors.foregroundMuted} />
      ) : props.icon ? (
        <View>
          <Icon name={props.icon} size={17} color={labelColor} weight="semibold" />
        </View>
      ) : null}
      <AppText textRole="body" weight="medium" color={labelColor} numberOfLines={1} style={styles.label}>
        {props.label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space(2),
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  regular: { minHeight: 44, paddingHorizontal: space(6) },
  compact: { minHeight: 35, paddingHorizontal: space(5) },
  full: { alignSelf: 'stretch' },
  self: { alignSelf: 'flex-start' },
  centered: { alignSelf: 'center' },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
  label: { flexShrink: 1, textAlign: 'center' },
});
