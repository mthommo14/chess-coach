// The first visit: a board that is alive from the first second, one question at a time beside it, and no dead end. It
// ends in the same page: the board stays and the app comes up around it.
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { api, ApiError } from '@/api/client';
import { choosePlayer } from '@/api/player';
import { setLinkAsked, siteNow, useSite } from '@/api/site';
import type { Player } from '@/api/types';
import { calledOf, choiceOf } from '@/features/players/usePlayers';

import { useAppearance, wornColor } from '../appearance';
import { DeskBoard } from '../board/DeskBoard';
import { aheadOf } from '../board/onShow';
import { useNumberKeys } from '../coach/numberKeys';
import { TextBox } from '../coach/TextBox';
import { playTyped } from '../coach/typed';
import { pasteBoard, playOnBoard } from '../drive/actions';
import { holdOf } from '../geometry';
import { SmallBoard } from '../Mini';
import { useOver } from '../over';
import { usePage } from '../page';
import { shownFen, shownMove } from '../store/line';
import type { Board } from '../store/model';
import { canMove } from '../store/moves';
import { hasBegun } from '../store/play';
import { tintOf } from '../store/threads';
import { useBoard, useWorkspace, workspace } from '../store/workspace';
import { Btn, Dots, Field, Figurine } from '../ui';
import { Alone } from './first/Alone';
import { arrive, type Arrival } from './first/arrive';
import { hasKeys, useFocusBack } from './first/focusBack';
import { failureOf, plainTrouble } from './first/link';
import { LinkUp, sayLater } from './first/LinkUp';
import { tries } from './first/tries';
import { useAnswer } from './first/useAnswer';
import { useWhileAway } from './first/useLink';
import { LEVEL_NAME } from './first/levels';
import { back, named, newVisit, noteOf, PLAYED, questionOf, startsFor, stepsBack, typedAnswer, wayOf, without, type Visit, type Way } from './first/visit';
import { beginHere } from './history';
import { Paste } from './Paste';
import { useViewport } from './viewport';

/** The pawn that is in the hand already, with its two dots, to show what the board does. */
const OFFERED = 'e2';

/** `others` are the players who are here already, for one more on the same computer. */
export function First({ others }: { readonly others: readonly Player[] }) {
  const space = useWorkspace();
  const board = useBoard();
  usePage(wornColor(useAppearance(), tintOf(space)));
  useAnswer(board);
  useEffect(() => {
    document.title = 'ChessBrain';
    beginHere();
    // Whoever plays before answering plays somebody gentle.
    workspace.change((now) => (now.subject.kind === 'play' && !hasBegun(now) ? { ...now, opponent: 1 } : now));
  }, []);

  return <Asking board={board} others={others} />;
}

const Position = ({ board, size }: { readonly board: Board; readonly size: number }) => {
  const ahead = aheadOf(board, null);
  return (
    <DeskBoard
      key={board.id}
      fen={shownFen(board)}
      orientation={board.orientation}
      size={size}
      lastMove={shownMove(board)}
      interactive={ahead === null && canMove(board)}
      onMove={playOnBoard}
      ahead={ahead}
      start={hasBegun(board) ? undefined : OFFERED}
    />
  );
};

/** Somebody comes in. Whoever has done so already, in another tab, finds their player there when the page is loaded again. */
async function comeIn(arrival: Arrival): Promise<void> {
  try {
    await arrive(arrival);
  } catch (error) {
    if (!siteNow().hosted || !(error instanceof ApiError) || error.code !== 'conflict') throw error;
    window.location.reload();
    await new Promise(() => undefined);
  }
}

/** The question about an account was answered or closed. It is not asked again by itself, in any browser. */
function noteAsked() {
  setLinkAsked();
  // It would only be asked once more.
  api.changeAccount({ link_asked: true }).catch(() => undefined);
}

/** The question, the ways to answer it, and what stands in the way. */
function Asking({ board, others }: { readonly board: Board; readonly others: readonly Player[] }) {
  const { hosted, account } = useSite();
  const [visit, setVisit] = useState<Visit>(() => newVisit(!hosted));
  /** The question about an account. The hosted copy begins with it, once. */
  const [linking, setLinking] = useState(hosted && account !== null && !account.link_asked);
  /** What was pressed and is being done. */
  const [busy, setBusy] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [pasting, setPasting] = useState(false);
  const { step, trouble } = visit;

  const top = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const last = useRef(step);
  useEffect(() => {
    if (last.current === step) return;
    last.current = step;
    // On a phone the keyboard would come up over the question before it was read.
    const next = field.current && hasKeys() ? field.current : top.current;
    next?.focus();
  }, [step]);

  // On a phone the ways on would be below the edge of the sheet.
  const ways = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (trouble) ways.current?.scrollIntoView({ block: 'nearest' });
  }, [trouble]);

  const press = useFocusBack(trouble, field);
  const [tried] = useState(() =>
    tries<Visit | void>({
      busy: setBusy,
      done: (next) => {
        if (next) setVisit(next);
      },
      failed: (error) => setVisit((now) => ({ ...now, trouble: plainTrouble(failureOf(error)) })),
    }),
  );
  const go = (what: string, work: () => Promise<Visit | void>, waited = false) => {
    if (!tried.go(what, work, { waited })) return;
    press();
    setVisit((now) => ({ ...now, trouble: null }));
  };
  const enter = (what: string, arrival: Arrival) => go(what, () => comeIn(arrival), true);
  const turn = (next: Visit) => {
    if (tried.drop()) setVisit(next);
  };

  useWhileAway(trouble?.waits ?? false, tried.again);

  // ---------- answers ----------

  const starts = step === 'start' ? startsFor(board) : [];
  const table = holdOf(useViewport()) === 'table';
  const begin = (way: Way) => {
    if (way === 'play') return enter('play', { kind: 'play' });
    if (way === 'account') return tried.drop() ? setLinking(true) : undefined;
    const next = wayOf(visit, way);
    return next ? turn(next) : enter(way, { kind: 'learn', name: visit.name });
  };
  const answers: readonly { readonly id: string; readonly piece?: 'P' | 'N' | 'Q' | 'K'; readonly fen?: string; readonly label: string; readonly detail: string; readonly run: () => void }[] =
    step === 'level'
      ? PLAYED.map(({ level, says }) => ({ id: level, label: LEVEL_NAME[level], detail: says, run: () => enter(level, { kind: 'rules', name: visit.name, level, sought: visit.sought }) }))
      : starts.map(({ way, ...start }) => ({ ...start, id: way, run: () => begin(way) }));
  const aimed = useNumberKeys(answers.map(({ label }) => label), (index, typed) => {
    if (typed) setWords('');
    answers[index]!.run();
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step !== 'name') return;
    const next = named(visit);
    if (next) turn(next);
    else enter('name', { kind: 'learn', name: visit.name });
  };

  const again = () => {
    if (tried.again()) press();
  };
  const closeLinking = (taking: boolean) => {
    setLinking(false);
    if (taking || !hosted || account?.link_asked) return;
    noteAsked();
    sayLater();
  };

  const send = () => {
    const at = typedAnswer(answers.map(({ label }) => label), words);
    const move = playTyped(board, words);
    if (at === null && move === null) return enter('ask', { kind: 'ask', words });
    setWords('');
    if (at !== null) answers[at]!.run();
    else playOnBoard(move!);
  };
  /** Something from somewhere else is a way to begin as well. */
  const paste = (text: string) => {
    if (busy || !pasteBoard(text)) return false;
    enter('board', { kind: 'board' });
    return true;
  };

  // ---------- on the page ----------

  const { lead, about } = questionOf(visit, board, others.length > 0);
  const before = back(visit);
  useOver(stepsBack(visit), () => before && turn(before));
  return (
    <Alone
      board={(size) => <Position board={board} size={size} />}
      under={noteOf(board)}
      foot={
        <TextBox
          value={words}
          placeholder="Or just tell me"
          state={busy === 'ask' ? 'stopping' : 'ready'}
          menu={[{ id: 'paste', label: 'Paste a game or a position', icon: 'clipboard-paste', run: () => setPasting(true) }]}
          onWrite={setWords}
          onSend={send}
          onLater={() => undefined}
          onStop={() => undefined}
          onPaste={paste}
        />
      }
    >
      <form key={step} className="page hello" onSubmit={submit}>
        <h1 ref={top} className="lead" tabIndex={-1}>{lead}</h1>
        {about ? <p className="about">{about}</p> : null}
        {answers.length > 0 ? (
          <div className="starts" role="group" aria-label={lead}>
            {answers.map((answer, index) => (
              <button key={answer.id} type="button" className={`opt${busy === answer.id || aimed === index ? ' pressed' : ''}`} aria-busy={busy === answer.id || undefined} onClick={answer.run}>
                {table && answer.fen ? <SmallBoard fen={answer.fen} size={72} /> : answer.piece ? <Figurine piece={answer.piece} /> : null}
                <span>
                  {answer.label}
                  <small>{answer.detail}</small>
                </span>
                {busy === answer.id ? <Dots /> : <kbd aria-hidden>{index + 1}</kbd>}
              </button>
            ))}
          </div>
        ) : null}
        {step === 'name' ? (
          <Field
            ref={field}
            bare
            label={lead}
            name="name"
            value={visit.name}
            placeholder="Your first name"
            maxLength={40}
            autoComplete="given-name"
            autoCapitalize="words"
            autoCorrect="off"
            enterKeyHint="next"
            problem={trouble?.says}
            onChange={({ target: { value } }) => turn({ ...visit, trouble: null, name: value })}
            action={<Btn look="ink" type="submit" busy={busy === 'name'}>{visit.way === 'learn' ? 'Start' : 'Go on'}</Btn>}
          />
        ) : null}
        {trouble && step !== 'name' ? <p className="problem" role="alert">{trouble.says}</p> : null}
        {trouble?.remedies.includes('again') ? <div ref={ways} className="acts"><Btn look="quiet" busy={busy !== null} onClick={again}>Try again</Btn></div> : null}
        {before ? <Btn className="back" icon="chevron-left" onClick={() => turn(before)}>Back</Btn> : null}
        {step === 'start' && others.length > 0 ? (
          <Btn className="back" icon="chevron-left" onClick={() => choosePlayer(choiceOf(others[0]!.id))}>{others[0]!.name || others[0]!.username ? `Back to ${calledOf(others[0]!)}` : 'Back'}</Btn>
        ) : null}
      </form>
      {linking ? (
        <LinkUp
          onTake={(found, since) => comeIn({ kind: 'account', account: found, since })}
          onWithout={(sought) => {
            setLinking(false);
            if (hosted && !account?.link_asked) noteAsked();
            turn(without(visit, sought));
          }}
          onClose={closeLinking}
        />
      ) : null}
      {pasting ? <Paste onPaste={paste} onClose={() => setPasting(false)} /> : null}
    </Alone>
  );
}
