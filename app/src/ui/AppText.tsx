import { forwardRef } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, TYPE, WEIGHT, type TextRole } from '@/theme/typography';

export interface AppTextProps extends TextProps {
  readonly textRole?: TextRole;
  readonly weight?: keyof typeof WEIGHT;
  readonly color?: string;
  readonly tabular?: boolean;
}

/** T3's AppText: a `textRole` from the type scale, in the foreground colour by default. */
export function AppText({ textRole = 'body', weight = 'regular', color, tabular, style, ...props }: AppTextProps) {
  const { colors } = useTheme();
  return (
    <Text
      {...props}
      style={[
        TYPE[textRole],
        {
          color: color ?? colors.foreground,
          fontFamily: FONT_FAMILY,
          fontWeight: WEIGHT[weight],
        },
        tabular && styles.tabular,
        style,
      ]}
    />
  );
}

/** T3's AppTextInput look: 14px radius, input border, focus-coloured caret. */
export const AppTextInput = forwardRef<TextInputInstance, TextInputProps>(function AppTextInput(
  { style, ...props },
  ref,
) {
  const { colors } = useTheme();
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={colors.placeholder}
      selectionColor={colors.focus}
      cursorColor={colors.focus}
      {...props}
      style={[TYPE.body, { color: colors.foreground, fontFamily: FONT_FAMILY }, style]}
    />
  );
});

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
});
