// The account of somebody who has none here yet, asked for as on the first visit: the name, "is this you?", their games.
import { useRef, useState, type FormEvent } from 'react';

import { api, ApiError } from '@/api/client';
import { choosePlayer } from '@/api/player';
import type { Account as Found } from '@/api/types';
import { changePlayer } from '@/features/players/change';
import { choiceOf } from '@/features/players/usePlayers';

import { visit as openPage } from '../../drive/actions';
import { followJob } from '../../jobs';
import { useFocusBack } from '../../shell/first/focusBack';
import { factsOf, found, NEW_VISIT, otherSite, remedyLabel, SITE_NAME, type Failure, type Remedy, type Visit } from '../../shell/first/visit';
import { Btn, Field, Segment } from '../../ui';
import { accountTrouble } from './words';

const EMPTY: Visit = { ...NEW_VISIT, step: 'account' };
const failureOf = (error: unknown): Failure =>
  error instanceof ApiError ? { code: error.code, message: error.message, status: error.status } : { code: 'failed', message: 'That did not work. Try it again.', status: null };

export function Account() {
  const [visit, setVisit] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const again = useRef<() => void>(() => undefined);
  const field = useRef<HTMLInputElement>(null);
  const { account, trouble } = visit;
  const press = useFocusBack(trouble, field);

  const work = (what: () => Promise<Visit | void>) => {
    again.current = () => work(what);
    press();
    setBusy(true);
    setVisit((now) => ({ ...now, trouble: null }));
    what().then(
      (next) => {
        setBusy(false);
        if (next) setVisit(next);
      },
      (error: unknown) => {
        setBusy(false);
        setVisit((now) => ({ ...now, trouble: accountTrouble(now, failureOf(error)) }));
      },
    );
  };
  const lookUp = (from: Visit) => {
    const username = from.username.trim();
    if (username === '') return field.current?.focus();
    const asked = { ...from, username, trouble: null };
    setVisit(asked);
    work(async () => found(asked, await api.lookUp(asked.site, asked.username)));
  };
  const take = ({ site, username }: Found) =>
    work(async () => {
      const { job } = await changePlayer({ site, username });
      if (job) followJob(job);
      // Where they come in, and where it says how far that is.
      openPage('games');
    });
  const remedy = (what: Remedy) => {
    if (what === 'other_site') lookUp({ ...visit, site: otherSite(visit.site) });
    else if (what === 'open') choosePlayer(choiceOf(trouble!.player!));
    else again.current();
  };

  if (visit.step === 'confirm' && account) {
    return (
      <>
        <div className="found">
          <b>{account.name || account.username}</b>
          {account.name ? <span>{account.username}</span> : null}
          {factsOf(account).map((fact) => <span key={fact}>{fact}</span>)}
        </div>
        {trouble ? <p className="problem" role="alert">{trouble.says}</p> : null}
        <div className="acts">
          <Btn look="ink" busy={busy} onClick={() => take(account)}>Yes, that is me</Btn>
          <Btn onClick={() => setVisit({ ...visit, step: 'account', trouble: null })}>No, let me change it</Btn>
        </div>
      </>
    );
  }
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        lookUp(visit);
      }}
    >
      <Segment label="Where you play" value={visit.site} options={(['chess.com', 'lichess'] as const).map((value) => ({ value, label: SITE_NAME[value] }))} onChange={(site) => setVisit({ ...visit, site, trouble: null })} />
      <Field
        ref={field}
        bare
        label={`Your name on ${SITE_NAME[visit.site]}`}
        placeholder={`Your name on ${SITE_NAME[visit.site]}`}
        value={visit.username}
        maxLength={80}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="search"
        problem={trouble?.says}
        onChange={({ target: { value } }) => setVisit({ ...visit, username: value, trouble: null })}
        action={<Btn look="quiet" type="submit" busy={busy}>Find my games</Btn>}
      />
      {trouble?.remedies.length ? (
        <div className="acts">
          {trouble.remedies.map((what) => (
            <Btn key={what} look="quiet" disabled={busy} onClick={() => remedy(what)}>{remedyLabel(what, visit.site)}</Btn>
          ))}
        </div>
      ) : null}
    </form>
  );
}
