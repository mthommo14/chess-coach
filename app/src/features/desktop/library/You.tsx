// The page about the player, in four parts: who they are and how well they play, what the coach keeps in mind about them,
// how the app looks and behaves, and who else plays here. The board beside it shows every choice at once.
import { useRef, useState, type ReactNode } from 'react';

import { NEWCOMER_URL } from '@/api/player';
import { useSite } from '@/api/site';
import { calledOf, usePlayers } from '@/features/players/usePlayers';

import { visit } from '../drive/actions';
import { useKept, usePlayer } from '../drive/data';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';
import { useArrival } from './arrive';
import { Page, Rows, Section, UnderBoard, WithContents } from './Page';
import { useExampleBoard } from './you/board';
import { InMind, keptCount } from './you/InMind';
import { Known } from './you/Known';
import { Looks } from './you/Looks';
import { Remove } from './you/Remove';
import { Removed } from './you/Removed';
import { detailOf, gamesWords, levelWords, removing } from './you/words';

/** Where the licences of everything in the app are, and what the app is. */
const ABOUT = '/about.html';

const PARTS = { you: null, mind: 'mind', looks: 'looks', players: 'players' } as const;
type Part = keyof typeof PARTS;

/** "change" is where other pages send somebody to put right what is known about them, which is the first part. */
const partOf = (at: string | null): Part => (at === 'mind' || at === 'looks' || at === 'players' ? at : 'you');

export function You() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const part = partOf(at);
  const arrival = useArrival(PARTS[part], place);
  const { players, loaded } = usePlayers();
  const { hosted } = useSite();
  const kept = keptCount(useKept().data);
  const chapters: readonly { readonly id: Part; readonly title: string; readonly brief: string; readonly count?: number }[] = [
    { id: 'you', title: loaded ? calledOf(loaded) : 'You', brief: 'You' },
    { id: 'mind', title: 'What I keep in mind', brief: 'In mind', count: kept || undefined },
    { id: 'looks', title: 'Looks and settings', brief: 'Looks' },
    // Nobody can be added on the hosted copy, so there it is the way from one player to another.
    ...(hosted && players.length < 2 ? [] : [{ id: 'players', title: 'Who plays here', brief: 'Players', count: players.length > 1 ? players.length : undefined } as const]),
  ];
  return (
    <div ref={place} className="you" {...arrival}>
      <WithContents label="About you" chapters={chapters.map((chapter) => ({ ...chapter, current: chapter.id === part, onClick: () => visit('you', PARTS[chapter.id]) }))}>
        <OnBoard key={part} changes={part === 'looks'}>
          {part === 'mind' ? <InMind /> : part === 'looks' ? <Settings /> : part === 'players' ? <Players /> : <Mine called={chapters[0]!.title} />}
        </OnBoard>
      </WithContents>
    </div>
  );
}

/** Each part puts the board there anew, which goes when the place does. It says where its looks are changed, or that they are changed here. */
function OnBoard({ changes, children }: { readonly changes: boolean; readonly children: ReactNode }) {
  useExampleBoard(changes);
  return (
    <>
      <UnderBoard title="Your board" acts={changes ? null : <Btn look="quiet" onClick={() => visit('you', PARTS.looks)}>Change how it looks</Btn>}>
        {changes ? 'Every change shows here at once.' : null}
      </UnderBoard>
      {children}
    </>
  );
}

function Mine({ called }: { readonly called: string }) {
  const { data: player, error } = usePlayer();
  return (
    <Page name={called} lead={player ? levelWords(player) : undefined} about={player ? gamesWords(player) : undefined}>
      {player ? <Known player={player} /> : error ? <Failed onRetry={() => reload('player')}>{error}</Failed> : <Skeleton label="Loading what I know about you" rows={6} />}
      {/* It stands at the end, and what comes over it would push it away. */}
      {player || error ? <p className="licences"><a href={ABOUT} target="_blank" rel="noopener">About ChessBrain and its licences</a></p> : null}
    </Page>
  );
}

const Settings = () => (
  <Page lead="Looks and settings">
    <Looks />
  </Page>
);

function Players() {
  const { players, loaded, choose } = usePlayers();
  const { hosted } = useSite();
  const { data: player } = usePlayer();
  const [asking, setAsking] = useState(false);
  const others = players.filter(({ id }) => id !== loaded?.id);
  return (
    <>
      <Page
        lead="Who plays here"
        about="Everybody has their own games, puzzles, lessons and talks with me."
        acts={hosted ? null : <Btn look="ink" icon="plus" onClick={() => window.location.assign(NEWCOMER_URL)}>Add a player</Btn>}
      >
        <div className="who">
          <Rows
            label="Who plays here"
            rows={players.map((one) => ({
              id: one.id,
              title: one.name || one.username || (one.id === loaded?.id ? 'You' : 'Somebody without a name'),
              detail: detailOf(one),
              end: one.id === loaded?.id ? 'Here now' : undefined,
              current: one.id === loaded?.id,
              onClick: () => choose(one.id),
            }))}
          />
        </div>
        {hosted ? null : <Removed />}
        {/* Who was set up by hand is taken away by hand. */}
        {player?.added_here ? (
          <div className="apart">
            <Section title={removing(player).asks.replace('?', '')}>
              <p>{removing(player).says}</p>
              <Btn look="quiet" onClick={() => setAsking(true)}>Remove</Btn>
            </Section>
          </div>
        ) : null}
      </Page>
      {asking && player ? <Remove player={player} others={others} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
