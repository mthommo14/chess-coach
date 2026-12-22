import type { Job } from '@/api/types';

import { refreshAgain } from './games';
import { Btn, Busy, Meter, Notice } from './ui';

/** How far the check for games has got, or why it stopped. */
export function RefreshNote({ job }: { readonly job: Job }) {
  if (job.status === 'failed') {
    return (
      <Notice tone="error" action={<Btn look="outline" icon="rotate-ccw" onClick={refreshAgain}>Try again</Btn>}>
        {job.error ?? 'Checking for new games did not finish.'}
      </Notice>
    );
  }
  return (
    <Notice>
      {job.step ?? 'Waiting to start'}
      {job.total > 0 ? `, ${job.done} of ${job.total}` : ''}
      {job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} games`} /> : <Busy />}
    </Notice>
  );
}
