// What the app knows about the player, to put right in the same place: the account their games come from, how well they
// play, which games count and what they are called.
import { startTransition, useOptimistic, useState, type FormEvent } from 'react';

import { canFetch, useSite } from '@/api/site';
import type { PlayerDetails } from '@/api/types';
import { changePlayer } from '@/features/players/change';

import { messageOf } from '../../drive/walks';
import { refreshGames } from '../../games';
import { Icon } from '../../Icon';
import { isGoing, useJobs } from '../../jobs';
import { showToast } from '../../toast';
import { Btn, Field, pickByKey, Segment } from '../../ui';
import { Section, Setting } from '../Page';
import { AskAccount } from './Account';
import { accountWords, fetchingWords, levelChoices, pickedLevel, speedChoices } from './words';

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

export function Known({ player }: { readonly player: PlayerDetails }) {
  const { hosted } = useSite();
  // Of a player from its settings the hosted copy keeps a level, and everything else is where their games are.
  if (!canFetch(hosted, player)) return <Level player={player} />;
  return (
    <>
      {/* On the hosted copy the account has a part of the page to itself. */}
      {player.site ? <Games player={player} hosted={hosted} /> : hosted ? null : <AskAccount player={player} />}
      <Level player={player} />
      <Name key={player.name} player={player} />
    </>
  );
}

function Games({ player, hosted }: { readonly player: PlayerDetails; readonly hosted: boolean }) {
  const { busy, change } = useChange();
  const job = useJobs().find(({ kind }) => kind !== 'game') ?? null;
  const going = job !== null && isGoing(job);
  return (
    <Section title="Your games" about="Your rating, your progress and what to work on come from the games that count. The others are here all the same.">
      {hosted ? null : (
        <Setting title={accountWords(player)} about={fetchingWords(job, player.fetched_at)}>
          <Btn look="quiet" icon="refresh-cw" busy={going} onClick={() => void refreshGames()}>Look for new games</Btn>
        </Setting>
      )}
      <Setting title="The games that count">
        <Segment label="The games that count" value={player.time_class} options={speedChoices(player.site)} disabled={busy} onChange={(kind) => void change({ time_class: kind })} />
      </Setting>
    </Section>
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
    <Section title="What I call you">
      <form onSubmit={save}>
        <Field
          bare
          label="What I call you"
          placeholder="Your first name"
          hint="You can leave it empty."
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
    <Section title="How well you play" about="It decides which puzzles and lessons you get, and how I explain things.">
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
