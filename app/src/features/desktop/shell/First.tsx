// The first visit: a board that is alive from the first second, one question at a time beside it, and no dead end. It
// ends in the same page: the board stays and the app comes up around it.
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { api, ApiError } from '@/api/client';
import { choosePlayer } from '@/api/player';
import type { Player } from '@/api/types';
import { calledOf, choiceOf } from '@/features/players/usePlayers';

import { useAppearance, wornColor } from '../appearance';
import { DeskBoard } from '../board/DeskBoard';
import { aheadOf } from '../board/onShow';
import { useNumberKeys } from '../coach/numberKeys';
import { TextBox } from '../coach/TextBox';
import { playTyped } from '../coach/typed';
import { pasteBoard, playOnBoard } from '../drive/actions';
import { useOver } from '../over';
import { usePage } from '../page';
import { shownFen, shownMove } from '../store/line';
import type { Board } from '../store/model';
import { canMove } from '../store/moves';
import { hasBegun } from '../store/play';
import { tintOf } from '../store/threads';
import { useBoard, useWorkspace, workspace } from '../store/workspace';
import { Btn, Dots, Field, Figurine, Segment } from '../ui';
import { Alone } from './first/Alone';
import { arrive, type Arrival } from './first/arrive';
import { hasKeys, useFocusBack } from './first/focusBack';
import { useAnswer } from './first/useAnswer';
import { back, factsOf, found, LEVELS, named, NEW_VISIT, noteOf, otherSite, questionOf, remedyLabel, SITE_NAME, startsFor, stepsBack, troubleOf, typedAnswer, wayOf, type Remedy, type Visit } from './first/visit';
import { Paste } from './Paste';

/** How often our own server is asked for while it is away. */
const AGAIN_MS = 5000;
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

const failureOf = (error: unknown) =>
  error instanceof ApiError ? { code: error.code, message: error.message, status: error.status } : { code: 'failed', message: 'Something went wrong. Try it again.', status: null };

/** The question, the ways to answer it, and what stands in the way. */
function Asking({ board, others }: { readonly board: Board; readonly others: readonly Player[] }) {
  const [visit, setVisit] = useState<Visit>(NEW_VISIT);
  /** What was pressed and is being done. */
  const [busy, setBusy] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [pasting, setPasting] = useState(false);
  const { step, trouble, account } = visit;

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
  /** Counts what was begun, so that an answer which somebody did not wait for changes nothing. */
  const run = useRef(0);
  const again = useRef<() => void>(() => undefined);
  const go = (what: string, work: () => Promise<Visit | void>, quietly = false) => {
    if (busy && !quietly) return;
    const mine = ++run.current;
    again.current = () => go(what, work, true);
    if (!quietly) {
      press();
      setBusy(what);
      setVisit((now) => ({ ...now, trouble: null }));
    }
    work().then(
      (next) => {
        if (mine !== run.current) return;
        setBusy(null);
        if (next) setVisit(next);
      },
      (error: unknown) => {
        if (mine !== run.current) return;
        setBusy(null);
        setVisit((now) => ({ ...now, trouble: troubleOf(now, failureOf(error)) }));
      },
    );
  };
  const enter = (what: string, arrival: Arrival) => go(what, () => arrive(arrival));
  const turn = (next: Visit) => {
    run.current += 1;
    setBusy(null);
    setVisit(next);
  };

  const waits = trouble?.waits ?? false;
  useEffect(() => {
    if (!waits) return undefined;
    const timer = setInterval(() => void api.health().then(() => again.current(), () => undefined), AGAIN_MS);
    return () => clearInterval(timer);
  }, [waits]);

  // ---------- answers ----------

  const starts = step === 'start' ? startsFor(board) : [];
  const answers: readonly { readonly id: string; readonly piece: 'P' | 'N' | 'R' | 'Q' | 'K'; readonly label: string; readonly detail: string | null; readonly run: () => void }[] =
    step === 'level'
      ? LEVELS.map(({ level, label, piece }) => ({
          id: level,
          piece,
          label,
          detail: null,
          run: () => enter(level, { kind: 'rules', name: visit.name, level, sought: visit.way === 'account' ? { site: visit.site, username: visit.username } : null }),
        }))
      : starts.map(({ way, ...start }) => ({ ...start, id: way, run: () => (way === 'play' ? enter('play', { kind: 'play' }) : turn(wayOf(visit, way))) }));
  const aimed = useNumberKeys(answers.map(({ label }) => label), (index, typed) => {
    if (typed) setWords('');
    answers[index]!.run();
  });

  const lookUp = (from: Visit) => {
    const username = from.username.trim();
    if (username === '') return field.current?.focus();
    const asked = { ...from, username, trouble: null };
    setVisit(asked);
    go('look', async () => found(asked, await api.lookUp(asked.site, asked.username)));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step === 'account') return lookUp(visit);
    if (step !== 'name') return;
    const next = named(visit);
    if (next) turn(next);
    else enter('name', { kind: 'learn', name: visit.name });
  };

  const remedy = (what: Remedy) => {
    switch (what) {
      case 'other_site':
        return lookUp({ ...visit, site: otherSite(visit.site) });
      case 'without':
        return turn({ ...visit, step: 'level', trouble: null });
      case 'open':
        return choosePlayer(choiceOf(trouble!.player!));
      case 'again':
        return again.current();
    }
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

  const { lead, about } = questionOf(visit, board);
  const typed = step === 'name' || step === 'account';
  const before = back(visit);
  useOver(stepsBack(visit), () => before && turn(before));
  const way = trouble?.remedies.map((what) => (
    <Btn key={what} look="quiet" disabled={busy !== null} onClick={() => remedy(what)}>{remedyLabel(what, visit.site)}</Btn>
  ));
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
                <Figurine piece={answer.piece} />
                <span>
                  {answer.label}
                  {answer.detail ? <small>{answer.detail}</small> : null}
                </span>
                {busy === answer.id ? <Dots /> : <kbd aria-hidden>{index + 1}</kbd>}
              </button>
            ))}
          </div>
        ) : null}
        {step === 'account' ? (
          <Segment label="Where you play" value={visit.site} options={(['chess.com', 'lichess'] as const).map((value) => ({ value, label: SITE_NAME[value] }))} onChange={(site) => turn({ ...visit, site, trouble: null })} />
        ) : null}
        {typed ? (
          <Field
            ref={field}
            bare
            label={lead}
            name={step}
            value={step === 'name' ? visit.name : visit.username}
            placeholder={step === 'name' ? 'Your first name' : `Your name on ${SITE_NAME[visit.site]}`}
            maxLength={step === 'name' ? 40 : 80}
            autoComplete={step === 'name' ? 'given-name' : 'off'}
            autoCapitalize={step === 'name' ? 'words' : 'none'}
            autoCorrect="off"
            enterKeyHint={step === 'name' ? 'next' : 'search'}
            problem={trouble?.says}
            onChange={({ target: { value } }) => turn({ ...visit, trouble: null, ...(step === 'name' ? { name: value } : { username: value }) })}
            action={<Btn look="ink" type="submit" busy={busy === 'look' || busy === 'name'}>{step === 'account' ? 'Find my games' : visit.way === 'learn' ? 'Start' : 'Go on'}</Btn>}
          />
        ) : null}
        {step === 'confirm' && account ? (
          <>
            <div className="found">
              <b>{account.name || account.username}</b>
              {account.name ? <span>{account.username}</span> : null}
              {factsOf(account).map((fact) => <span key={fact}>{fact}</span>)}
            </div>
            <div className="acts">
              <Btn look="ink" busy={busy === 'yes'} onClick={() => enter('yes', { kind: 'account', account })}>Yes, that is me</Btn>
              <Btn onClick={() => turn(before!)}>No, let me change it</Btn>
            </div>
          </>
        ) : null}
        {trouble && !typed ? <p className="problem" role="alert">{trouble.says}</p> : null}
        {way?.length ? <div ref={ways} className="acts">{way}</div> : null}
        {before && step !== 'confirm' ? <Btn className="back" icon="chevron-left" onClick={() => turn(before)}>Back</Btn> : null}
        {step === 'start' && others.length > 0 ? (
          <Btn className="back" icon="chevron-left" onClick={() => choosePlayer(choiceOf(others[0]!.id))}>{others[0]!.name || others[0]!.username ? `Back to ${calledOf(others[0]!)}` : 'Back'}</Btn>
        ) : null}
      </form>
      {pasting ? <Paste onPaste={paste} onClose={() => setPasting(false)} /> : null}
    </Alone>
  );
}
