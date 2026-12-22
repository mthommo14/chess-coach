import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';
import { Icon } from './Icon';
import type { IconName } from './icons';

export interface NoticeProps {
  readonly message: string;
  readonly tone?: 'default' | 'danger';
  readonly icon?: IconName;
  readonly iconTone?: 'default' | 'danger';
  /** Floating notices sit over content (above the composer) on a glass surface. */
  readonly floating?: boolean;
  readonly onDismiss?: () => void;
  readonly dismissLabel?: string;
  /** Extra controls under the message, such as a Retry button. */
  readonly actions?: ReactNode;
  readonly testID?: string;
}

/** T3's Notice: a 14px-radius box with an icon, a 14px message and a dismiss cross. */
export function Notice(props: NoticeProps) {
  const { colors } = useTheme();
  const danger = props.tone === 'danger';
  useEffect(() => {
    // Live regions reach TalkBack; VoiceOver needs an explicit announcement.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(props.message);
  }, [props.message]);

  const content = (
    <View style={styles.column}>
      <View style={styles.row}>
        {props.icon ? (
          <View style={styles.icon}>
            <Icon
              name={props.icon}
              size={16}
              color={danger || props.iconTone === 'danger' ? colors.dangerForeground : colors.iconMuted}
            />
          </View>
        ) : null}
        <AppText
          textRole="footnote"
          weight={props.floating ? 'regular' : 'medium'}
          color={danger ? colors.dangerForeground : colors.foreground}
          accessibilityLiveRegion="polite"
          selectable
          style={styles.message}
        >
          {props.message}
        </AppText>
        {props.onDismiss ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={props.dismissLabel ?? 'Dismiss message'}
            onPress={props.onDismiss}
            hitSlop={10}
            style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]}
          >
            <Icon name="xmark" size={14} color={danger ? colors.dangerForeground : colors.iconMuted} />
          </Pressable>
        ) : null}
      </View>
      {props.actions ? <View style={styles.actions}>{props.actions}</View> : null}
    </View>
  );

  if (props.floating && Platform.OS === 'ios') {
    return (
      <GlassSurface style={[styles.floating, { borderRadius: 20 }]}>
        <View testID={props.testID}>{content}</View>
      </GlassSurface>
    );
  }
  return (
    <View
      testID={props.testID}
      style={[
        styles.box,
        danger
          ? { borderColor: colors.dangerBorder, backgroundColor: colors.danger }
          : { borderColor: colors.border, backgroundColor: colors.card },
      ]}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: space(3) },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space(3) },
  icon: { paddingTop: 1.5 },
  message: { flex: 1, minWidth: 0 },
  dismiss: { minHeight: 21, minWidth: 21, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  actions: { flexDirection: 'row', gap: space(2), paddingLeft: 16 + space(3) },
  box: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: space(3.5),
    paddingVertical: space(3),
  },
  floating: { padding: space(4) },
});
