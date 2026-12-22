import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';

import { AppText } from './AppText';

export interface EmptyStateProps {
  readonly title: string;
  readonly detail: string;
  readonly action?: ReactNode;
}

/** T3's plain EmptyState: a bold 21px title, a muted detail and an action below. */
export function EmptyState(props: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <AppText textRole="title" weight="bold" style={styles.center}>
        {props.title}
      </AppText>
      <AppText textRole="body" color={colors.foregroundMuted} style={[styles.center, styles.detail]}>
        {props.detail}
      </AppText>
      {props.action ? (
        <View style={styles.action}>
          <View style={styles.actionInner}>{props.action}</View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', paddingHorizontal: space(8), paddingVertical: space(8) },
  center: { textAlign: 'center' },
  detail: { marginTop: space(2) },
  action: { marginTop: space(5), alignSelf: 'stretch', alignItems: 'center' },
  actionInner: { alignSelf: 'stretch', alignItems: 'center' },
});
