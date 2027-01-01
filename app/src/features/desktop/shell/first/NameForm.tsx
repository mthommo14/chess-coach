// Where somebody plays and what they are called there, for their account to be found.
import type { FormEvent, ReactNode } from 'react';

import type { Account } from '@/api/types';

import { Btn, Field, Segment } from '../../ui';
import { factsOf, remedyLabel, SITE_NAME, SITES, type Remedy } from './link';
import type { Linking } from './useLink';

/** `after` stands with the ways on, such as the way out. */
export function NameForm({ linking, look, bare = false, onWithout, after }: {
  readonly linking: Linking;
  readonly look: 'ink' | 'quiet';
  readonly bare?: boolean;
  readonly onWithout?: () => void;
  readonly after?: ReactNode;
}) {
  const { link, busy, field, turn, lookUp } = linking;
  const { site, username, trouble } = link;
  const label = `Your username on ${SITE_NAME[site]}`;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    lookUp(link);
  };
  const ways = trouble?.remedies.length ? <Ways linking={linking} onWithout={onWithout} /> : null;
  return (
    <form onSubmit={submit}>
      <Segment label="Where you play" value={site} options={SITES} onChange={(next) => turn({ ...link, site: next, trouble: null })} />
      <Field
        ref={field}
        bare
        label={label}
        name="username"
        value={username}
        placeholder={bare ? label : 'Your username'}
        maxLength={80}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="search"
        problem={trouble?.says}
        hint={bare ? undefined : `The name others see on ${SITE_NAME[site]}, not your email.`}
        onChange={({ target }) => turn({ ...link, username: target.value, trouble: null })}
        action={<Btn look={look} type="submit" busy={busy === 'look'}>Find my games</Btn>}
      />
      {ways || after ? <div className="acts">{ways}{after}</div> : null}
    </form>
  );
}

/** What can be done about what stands in the way. */
export function Ways({ linking: { link, busy, remedy }, onWithout }: { readonly linking: Linking; readonly onWithout?: () => void }) {
  const press = (what: Remedy) => (what === 'without' ? onWithout?.() : remedy(what));
  return link.trouble?.remedies.map((what) => (
    <Btn key={what} look="quiet" disabled={busy !== null && what !== 'again'} busy={what === 'again' && busy !== null} onClick={() => press(what)}>{remedyLabel(what, link.site)}</Btn>
  ));
}

/** Whom we have found. */
export const FoundCard = ({ account }: { readonly account: Account }) => (
  <div className="found">
    <b>{account.name || account.username}</b>
    {account.name ? <span>{account.username}</span> : null}
    {factsOf(account).map((fact) => <span key={fact}>{fact}</span>)}
  </div>
);
