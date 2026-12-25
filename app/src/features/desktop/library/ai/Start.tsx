// Who plays whom: a side each for White and Black, how long they think, and what the game will take, before it begins.
import { useEffect, useRef, useState } from 'react';

import type { AiGameRow, AiPlayers } from '@/api/types';

import { playStockfish, startAiGame } from '../../drive/actions';
import { Icon } from '../../Icon';
import { colorName } from '../../store/model';
import { Btn, MenuBtn, Segment, SideSquare, type MenuItem } from '../../ui';
import { choose, planOf, type Player, type Sides } from './words';

/** "You" stands first and needs no head. */
const HEADS = { claude: 'Claude', stockfish: 'Stockfish', you: undefined } as const;
/** The ten steps of Stockfish come last, so that everybody else is in sight. */
const GROUPS = ['you', 'claude', 'stockfish'] as const;
const EFFORTS: Readonly<Record<string, string>> = { low: 'Not long', medium: 'As usual', high: 'Longer' };
/** Which way the steps go. */
const ENDS: Readonly<Record<string, string>> = { 'stockfish-1': 'the easiest', 'stockfish-10': 'the strongest' };

/** `asked` is the pair that was typed, with a space between: White, then Black. `games` are those that were played. */
export function Start({ players: { can_start: can, why_not: why, players, efforts, defaults }, games, asked, running, main }: {
  readonly players: AiPlayers;
  readonly games: readonly AiGameRow[];
  readonly asked: string | null;
  /** Another game is being played. */
  readonly running: boolean;
  /** It is the one thing to do on this page. */
  readonly main: boolean;
}) {
  const [white, black] = asked?.split(' ') ?? [];
  const [sides, setSides] = useState<Sides>({ white: white ?? defaults.white, black: black ?? defaults.black });
  const [effort, setEffort] = useState(defaults.effort);
  const [starting, setStarting] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Whoever typed the two names has only to press Enter once more.
  useEffect(() => {
    if (asked && document.activeElement?.matches('textarea')) button.current?.focus();
  }, [asked]);
  if (!can) return <p className="about">{why}</p>;

  const plan = planOf(sides, effort, games, defaults.max_minutes);
  const waits = running && plan.on === 'server';
  const playerOf = (color: keyof Sides) => players.find(({ id }) => id === sides[color]) ?? players[0]!;
  // Only a model takes its time. Stockfish has its step.
  const thinks = (['white', 'black'] as const).some((color) => playerOf(color).kind === 'claude');
  const start = async () => {
    if (plan.on === 'board') {
      const [color, them] = sides.white === 'you' ? (['white', sides.black] as const) : (['black', sides.white] as const);
      playStockfish({ color, opponent: Number(them.replace('stockfish-', '')) });
      return;
    }
    setStarting(true);
    await startAiGame({ ...sides, effort });
    setStarting(false);
  };
  const side = (color: keyof Sides) => {
    const chosen = playerOf(color);
    const group = (which: Player['kind']) =>
      players
        .filter(({ kind }) => kind === which)
        .map(({ id, name }, index): MenuItem => ({ id, label: name, more: ENDS[id], head: index === 0 ? HEADS[which] : undefined, on: id === chosen.id, run: () => setSides(choose(sides, color, id)) }));
    return (
      <MenuBtn title={`Who has ${colorName(color)}`} bare start className="pick" items={GROUPS.flatMap(group)}>
        <small>
          <SideSquare color={color} />
          {colorName(color)}
        </small>
        <span>
          <b className="clip">{chosen.name}</b>
          <Icon name="chevron-down" size={14} />
        </span>
      </MenuBtn>
    );
  };
  return (
    <>
      <div className="versus">
        {side('white')}
        {side('black')}
      </div>
      {thinks ? (
        <div className="how-long">
          <span>How long a model thinks</span>
          <Segment label="How long a model thinks" value={effort} options={efforts.map((value) => ({ value, label: EFFORTS[value] ?? value }))} onChange={setEffort} />
        </div>
      ) : null}
      <div className="takes">
        <p>{waits ? 'One game at a time. Pause the one that is going on, and this one can begin.' : plan.note}</p>
        <Btn ref={button} look={main ? 'ink' : 'quiet'} busy={starting} disabled={waits} onClick={() => void start()}>
          Start
        </Btn>
      </div>
    </>
  );
}
