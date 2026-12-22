import { GlassView, isGlassEffectAPIAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

const SUPPORTS_GLASS = Platform.OS === 'ios' && isGlassEffectAPIAvailable();

export interface GlassSurfaceProps {
  readonly children?: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  /** Background when liquid glass is not available. */
  readonly fallbackColor?: string;
  readonly borderColor?: string;
  readonly shadow?: boolean;
  readonly pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
}

/**
 * T3's GlassSurface: liquid glass on iOS 26+, otherwise a bordered surface in the glass
 * fallback colour, with T3's soft shadow (8% light, 22% dark, 28px blur, 14px down).
 */
export function GlassSurface(props: GlassSurfaceProps) {
  const { colors, scheme } = useTheme();
  const shadow: ViewStyle =
    props.shadow === false
      ? {}
      : {
          shadowColor: colors.shadow,
          shadowOpacity: scheme === 'dark' ? 0.22 : 0.08,
          shadowRadius: 28,
          shadowOffset: { width: 0, height: 14 },
          elevation: 12,
        };
  if (SUPPORTS_GLASS) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={scheme}
        pointerEvents={props.pointerEvents}
        style={[styles.base, shadow, props.style]}
      >
        {props.children}
      </GlassView>
    );
  }
  return (
    <View
      pointerEvents={props.pointerEvents}
      style={[
        styles.base,
        shadow,
        {
          backgroundColor: props.fallbackColor ?? colors.glassFallback,
          borderColor: props.borderColor ?? colors.border,
          borderWidth: StyleSheet.hairlineWidth,
        },
        props.style,
      ]}
    >
      {props.children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: 32 },
});
