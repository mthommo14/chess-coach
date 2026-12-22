import { useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextInputInstance,
  type TextInputKeyPressEvent,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, TYPE, space } from '@/theme/typography';
import { AppTextInput } from '@/ui/AppText';
import { GlassSurface } from '@/ui/GlassSurface';
import { Icon } from '@/ui/Icon';

import { resolveComposerSendPresentation } from './composerSendPresentation';

// T3's composer geometry (ThreadComposer.tsx, ComposerSurface.tsx).
const BOTTOM_GUTTER = 6;
const ROW_HEIGHT = 44;
const LINE_HEIGHT = TYPE.body.lineHeight;
const EDITOR_VERTICAL_PADDING = (ROW_HEIGHT - LINE_HEIGHT) / 2;
const MAX_EDITOR_HEIGHT = LINE_HEIGHT * 4 + EDITOR_VERTICAL_PADDING * 2;
// react-native-web renders a textarea with two rows unless told otherwise; start at one and grow.
const WEB_ONE_ROW = Platform.OS === 'web' ? ({ rows: 1 } as object) : {};

export interface ComposerProps {
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly onSend: () => void;
  readonly onStop: () => void;
  readonly running: boolean;
  readonly stopping: boolean;
  readonly bottomInset: number;
  readonly placeholder?: string;
  /** Rendered above the pill, for the working control and errors. */
  readonly accessory?: ReactNode;
  readonly onHeightChange?: (height: number) => void;
}

export function Composer(props: ComposerProps) {
  const { colors } = useTheme();
  const inputRef = useRef<TextInputInstance>(null);
  const [contentHeight, setContentHeight] = useState<number>(LINE_HEIGHT);
  const hasContent = props.value.trim().length > 0;
  const presentation = resolveComposerSendPresentation({
    running: props.running,
    stopping: props.stopping,
    hasContent,
  });
  const editorHeight = Math.min(
    MAX_EDITOR_HEIGHT,
    Math.max(ROW_HEIGHT, Math.ceil(contentHeight) + EDITOR_VERTICAL_PADDING * 2),
  );

  const submit = () => {
    if (presentation.action === 'send' && !presentation.disabled) props.onSend();
  };

  // On the web, Enter sends and Shift+Enter adds a line, as in most chat apps.
  const onKeyPress = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web') return;
    const native = event.nativeEvent as TextInputKeyPressEvent['nativeEvent'] & { shiftKey?: boolean };
    if (native.key === 'Enter' && !native.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <View
      onLayout={(event) => props.onHeightChange?.(event.nativeEvent.layout.height)}
      testID="composer"
      style={[styles.root, { paddingBottom: props.bottomInset + BOTTOM_GUTTER }]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="composer-fade" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={colors.screen} stopOpacity={0} />
              <Stop offset="0.5" stopColor={colors.screen} stopOpacity={0.6} />
              <Stop offset="1" stopColor={colors.screen} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#composer-fade)" />
        </Svg>
      </View>
      {props.accessory}
      <View
        style={[
          styles.shadow,
          { shadowColor: colors.shadow, shadowOpacity: colors.composerShadowOpacity },
        ]}
      >
        <GlassSurface
          shadow={false}
          fallbackColor={colors.composerSurface}
          borderColor={colors.composerBorder}
          style={styles.pill}
        >
          <View style={styles.row}>
            <View style={styles.editor}>
              {/* The input's height follows this hidden copy of its text, the same way on every platform. */}
              <Text
                aria-hidden
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                pointerEvents="none"
                onLayout={(event) => setContentHeight(event.nativeEvent.layout.height)}
                style={[TYPE.body, styles.mirror, { fontFamily: FONT_FAMILY }]}
              >
                {props.value.endsWith('\n') || props.value.length === 0 ? `${props.value} ` : props.value}
              </Text>
            <AppTextInput
              ref={inputRef}
              testID="composer-input"
              accessibilityLabel="Message the coach"
              multiline
              value={props.value}
              onChangeText={props.onChangeText}
              onKeyPress={onKeyPress}
              placeholder={props.placeholder ?? 'Ask the coach'}
              scrollEnabled={editorHeight >= MAX_EDITOR_HEIGHT}
              style={[styles.input, { height: editorHeight }]}
              submitBehavior="newline"
              {...WEB_ONE_ROW}
            />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={presentation.label}
              accessibilityState={{ disabled: presentation.disabled }}
              disabled={presentation.disabled}
              onPress={presentation.action === 'stop' ? props.onStop : submit}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
              testID={presentation.action === 'stop' ? 'composer-stop' : 'composer-send'}
            >
              <View
                style={[
                  styles.circle,
                  {
                    backgroundColor:
                      presentation.action === 'stop'
                        ? colors.danger
                        : presentation.disabled
                          ? withAlpha(colors.foreground, 0.12)
                          : colors.primary,
                  },
                ]}
              >
                <View style={presentation.disabled && presentation.action === 'send' ? styles.faded : undefined}>
                  <Icon
                    name={presentation.icon}
                    size={presentation.icon === 'stop' ? 13 : 16}
                    weight="semibold"
                    color={
                      presentation.action === 'stop'
                        ? colors.dangerForeground
                        : presentation.disabled
                          ? colors.foreground
                          : colors.primaryForeground
                    }
                  />
                </View>
              </View>
            </Pressable>
          </View>
        </GlassSurface>
      </View>
    </View>
  );
}

/** `#rrggbb` plus alpha as `rgba()`; leaves other colour formats alone. */
function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  const value = parseInt(match[1]!, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 12, paddingTop: 6 },
  shadow: { borderRadius: 27, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  pill: { borderRadius: 27, paddingVertical: 2, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  editor: { flex: 1, minWidth: 0 },
  mirror: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    opacity: 0,
    paddingLeft: space(4.5),
    paddingRight: space(1),
  },
  input: {
    minWidth: 0,
    paddingLeft: space(4.5),
    paddingRight: space(1),
    paddingTop: EDITOR_VERTICAL_PADDING,
    paddingBottom: EDITOR_VERTICAL_PADDING,
    textAlignVertical: 'top',
    ...Platform.select({ web: { outlineStyle: 'none' } as object, default: {} }),
  },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 3 },
  circle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.38 },
  pressed: { opacity: 0.7 },
});
