import type { Encyclopedia } from '@/api/types';

import { visit } from '../../drive/actions';
import { Rows, Section } from '../Page';

/** The way to everything there is, at the start and under each note. */
export const Topics = ({ topics }: Pick<Encyclopedia, 'topics'>) => (
  <Section title="Everything">
    <Rows label="Everything" rows={topics.map(({ id, title, about, notes }) => ({ id, title, detail: about, end: notes.length, onClick: () => visit('encyclopedia', id) }))} />
  </Section>
);
