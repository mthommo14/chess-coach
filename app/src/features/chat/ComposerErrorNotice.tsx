import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/typography';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';

import type { TurnError } from './chatReducer';
import { errorText } from './turnError';

/** T3's ComposerErrorNotice, floating above the composer, with Retry for a failed turn. */
export function ComposerErrorNotice(props: {
  readonly error: TurnError;
  readonly onRetry: (() => void) | null;
  readonly onDismiss: () => void;
}) {
  return (
    <View style={styles.root}>
      <Notice
        message={errorText(props.error)}
        icon="exclamationCircle"
        iconTone="danger"
        floating
        onDismiss={props.onDismiss}
        dismissLabel="Dismiss error"
        testID={`composer-error-${props.error.kind}`}
        actions={
          props.onRetry ? (
            <Button label="Retry" icon="retry" tone="secondary" size="compact" onPress={props.onRetry} testID="retry-turn" />
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: space(1), paddingBottom: space(3) },
});
