import { Notice, type NoticeProps } from './Notice';

/** T3's ErrorBanner: the danger-toned Notice. */
export function ErrorBanner(props: Omit<NoticeProps, 'tone'>) {
  return <Notice icon="exclamationCircle" {...props} tone="danger" />;
}
