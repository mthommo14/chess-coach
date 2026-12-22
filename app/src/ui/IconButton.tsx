import { Pressable, StyleSheet } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { Icon } from './Icon';
import type { IconName } from './icons';

export interface IconButtonProps {
  readonly icon: IconName;
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
  readonly variant?: 'standard' | 'primary' | 'danger' | 'tonal';
  readonly disabled?: boolean;
  /** T3 uses a 48px target and 24px icon; header buttons use 44 and 22. */
  readonly size?: number;
  readonly iconSize?: number;
  readonly color?: string;
  readonly testID?: string;
}

export function IconButton(props: IconButtonProps) {
  const { colors } = useTheme();
  const variant = props.variant ?? 'standard';
  const size = props.size ?? 48;
  const backgrounds = {
    standard: 'transparent',
    primary: colors.primary,
    danger: colors.danger,
    tonal: colors.secondary,
  } as const;
  const tints = {
    standard: props.color ?? colors.icon,
    primary: colors.primaryForeground,
    danger: colors.dangerForeground,
    tonal: colors.secondaryForeground,
  } as const;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: Boolean(props.disabled) }}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      hitSlop={4}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size, backgroundColor: backgrounds[variant] },
        variant !== 'standard' && styles.round,
        pressed && styles.pressed,
      ]}
    >
      <Icon
        name={props.icon}
        size={props.iconSize ?? 24}
        color={props.disabled ? colors.iconSubtle : tints[variant]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  round: { borderRadius: 999 },
  pressed: { opacity: 0.6 },
});
