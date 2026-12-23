// What the app knows about the player, to put right: the name, how well they play, the games that count and the account.
import { startTransition, useOptimistic, useState, type FormEvent } from 'react';

import { useSite } from '@/api/site';
import type { PlayerDetails } from '@/api/types';
import { changePlayer } from '@/features/players/change';

import { usePlayer } from '../../drive/data';
import { messageOf } from '../../drive/walks';
import { Icon } from '../../Icon';
import { reload } from '../../resource';
import { showToast } from '../../toast';
import { Btn, Failed, Field, pickByKey, Segment, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Page, Section } from '../Page';
import { Account } from './Account';
import { useExampleBoard } from './board';
import { accountWords, levelChoices, pickedLevel, speedChoices } from './words';

/** One change at a time. What goes wrong is said, and nothing has changed then. */
function useChange() {
  const [busy, setBusy] = useState(false);
  const change = async (what: Parameters<typeof changePlayer>[0]) => {
    if (busy) return;
    setBusy(true);
    await changePlayer(what).catch((error: unknown) => showToast(messageOf(error), { tone: 'error' }));
    setBusy(false);
  };
  return { busy, change };
}

export function Change() {
  useExampleBoard();
  const { data: player, error } = usePlayer();
  return (
    <>
      <Back view="you">You</Back>
      <Page lead="What I know about you" about="It decides which puzzles and lessons you get, and how I explain things.">
        {player ? <Known player={player} /> : error ? <Failed onRetry={() => reload('player')}>{error}</Failed> : <Skeleton label="Loading what I know about you" rows={6} />}
      </Page>
    </>
  );
}

function Known({ player }: { readonly player: PlayerDetails }) {
  const { hosted } = useSite();
  // The hosted copy keeps a level, and everything else is where the games are.
  if (hosted) return <Level player={player} />;
  return (
    <>
      <Name key={player.name} player={player} />
      <Level player={player} />
      {player.site ? (
        <>
          <Kind player={player} />
          <Section title="Your account" about="To look at somebody else's games, add another player.">
            <p>{accountWords(player)}</p>
          </Section>
        </>
      ) : (
        <Section title="Your account" about="I read your public games, and we go through the moments that decided them. No password needed.">
          <Account />
        </Section>
      )}
    </>
  );
}

function Name({ player }: { readonly player: PlayerDetails }) {
  const [name, setName] = useState(player.name ?? '');
  const { busy, change } = useChange();
  const given = name.trim() || null;
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (given !== player.name) void change({ name: given });
  };
  return (
    <Section title="Your name">
      <form onSubmit={save}>
        <Field
          bare
          label="Your name"
          placeholder="Your first name"
          hint="What I call you. You can leave it empty."
          value={name}
          maxLength={40}
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="done"
          onChange={({ target }) => setName(target.value)}
          action={given === player.name ? null : <Btn look="quiet" type="submit" busy={busy}>Save</Btn>}
        />
      </form>
    </Section>
  );
}

function Level({ player }: { readonly player: PlayerDetails }) {
  const { change } = useChange();
  const choices = levelChoices(player);
  // Marked at once, and taken back when the server does not have it.
  const [picked, mark] = useOptimistic(pickedLevel(player));
  const at = choices.findIndex(({ id }) => id === picked);
  const pick = ({ id, level }: (typeof choices)[number]) =>
    startTransition(async () => {
      mark(id);
      await change({ level });
    });
  return (
    <Section title="How well you play">
      <div className="picks" role="radiogroup" aria-label="How well you play" onKeyDown={(event) => pickByKey(event, at, choices.length, (index) => pick(choices[index]!))}>
        {choices.map((choice, index) => {
          const { id, label, says } = choice;
          return (
          <button key={id} type="button" className="row" role="radio" aria-checked={id === picked} tabIndex={index === Math.max(at, 0) ? 0 : -1} onClick={() => pick(choice)}>
            <span className="grow">
              <b>{label}</b>
              <small>{says}</small>
            </span>
            {id === picked ? <Icon name="check" /> : null}
          </button>
          );
        })}
      </div>
    </Section>
  );
}

function Kind({ player }: { readonly player: PlayerDetails }) {
  const { busy, change } = useChange();
  return (
    <Section title="The games that count" about="Your rating, your progress and what to work on come from these. The others are here all the same.">
      <Segment label="The games that count" value={player.time_class} options={speedChoices(player.site)} disabled={busy} onChange={(kind) => void change({ time_class: kind })} />
    </Section>
  );
}
