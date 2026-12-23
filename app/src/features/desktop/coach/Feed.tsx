// The conversation about the board on show. An answer arrives whole: until then there are only a few words on what the
// coach is doing. While a line is played on the board its caption takes the last place.
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import type { AssistantItem, ChatState, TranscriptItem } from '@/features/chat/chatReducer';
import { errorText } from '@/features/chat/turnError';

import { replay, openLesson, openSet } from '../drive/actions';
import { useLesson, useReview } from '../drive/data';
import { plural } from '../format';
import { Icon, type IconName } from '../Icon';
import { pauseShow, playShow } from '../store/layers';
import { showName } from '../store/line';
import type { Show, Tab } from '../store/model';
import { openLibrary, shortOpening } from '../store/tabs';
import { useWorkspace, workspace } from '../store/workspace';
import { Btn } from '../ui';
import { Markdown } from './Markdown';
import { promptOf } from './prompt';
import { retryTurn, showAgain } from './turns';
import { workOf } from './work';

/** How far from its end, in pixels, the conversation still counts as read to the end. */
const NEAR_END = 140;
/** What the text box and some room above it take of a short phone. */
const SHORT_REST = 100;

export function Feed({ tab }: { readonly tab: Tab }) {
  const { chat, show, note } = tab;
  const box = useRef<HTMLDivElement>(null);
  const work = workOf(chat);
  const prompt = promptOf(tab, useReview(tab).data, useLesson(tab).data);
  const count = chat.items.length;
  const caption = show ? `${show.start} ${show.title}` : note ? 'note' : '';
  // The newest thing said is in view, from its first line when it is long.
  useLayoutEffect(() => {
    const feed = box.current!;
    const last = feed.lastElementChild;
    // On a short phone the conversation scrolls together with the board, which a line being shown keeps in view.
    const page = feed.closest('main')!;
    const scroller = feed.scrollHeight > feed.clientHeight ? feed : count > 0 && !caption ? page : null;
    if (!last || !scroller) return;
    const { top, height } = last.getBoundingClientRect();
    const long = height > scroller.clientHeight - (scroller === page ? SHORT_REST : 40);
    scroller.scrollTop = long ? scroller.scrollTop + top - scroller.getBoundingClientRect().top - 16 : scroller.scrollHeight;
  }, [tab.id, count, work, caption, chat.error]);
  // A longer caption stays in view too, unless the player has scrolled away to read.
  const at = show?.at;
  useLayoutEffect(() => {
    const feed = box.current!;
    if (feed.scrollHeight - feed.scrollTop - feed.clientHeight < NEAR_END) feed.scrollTop = feed.scrollHeight;
  }, [at]);
  return (
    <div ref={box} className="feed" id="coach" role="log" aria-label="Coach" tabIndex={-1}>
      {chat.items.map((item) => (
        <Item key={item.id} item={item} tab={tab} />
      ))}
      {work ? (
        <p className="working" role="status">
          <i aria-hidden />
          {work}
        </p>
      ) : null}
      {chat.error ? <Problem chat={chat} id={tab.id} /> : null}
      {show ? <Caption show={show} /> : note ? <NoteView tab={tab} /> : count > 0 || work ? null : <Start tab={tab} prompt={prompt} />}
    </div>
  );
}

function Item({ item, tab }: { readonly item: TranscriptItem; readonly tab: Tab }) {
  if (item.kind === 'notice') return <p className="aside">{item.text}</p>;
  if (item.kind === 'user') {
    if (!item.answer) return <div className="bubble">{item.text}</div>;
    return (
      <div className="bubble">
        <Icon name={item.answer.correct ? 'check' : 'x'} className={item.answer.correct ? 'good' : 'bad'} />
        {item.answer.move}
      </div>
    );
  }
  return item.status === 'streaming' ? null : <Answer item={item} tab={tab} />;
}

function Answer({ item, tab }: { readonly item: AssistantItem; readonly tab: Tab }) {
  const text = item.parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n').trim();
  const links: ReactNode[] = item.parts.flatMap((part) => {
    switch (part.kind) {
      case 'lesson': {
        if (tab.subject.kind === 'lesson' && tab.subject.id === part.lesson.id) return [];
        return [
          <Suggest key={part.id} icon="book-open" onClick={() => openLesson(part.lesson)}>
            Open {shortOpening(part.lesson.opening.name)} in new tab
          </Suggest>,
        ];
      }
      case 'puzzle_set':
        return [
          <Suggest key={part.id} icon="puzzle" onClick={() => openSet(part.set.id)}>
            Open {plural(part.set.count, 'puzzle')}
          </Suggest>,
        ];
      case 'board':
        return [
          <Suggest key={part.id} icon="board" onClick={() => showAgain(tab.id, part.event)}>
            {part.event.kind === 'find_move' ? 'Try it on the board' : 'Show again'}
          </Suggest>,
        ];
      default:
        return [];
    }
  });
  if (!text && links.length === 0) return item.status === 'stopped' ? <p className="aside">Stopped.</p> : null;
  return (
    <div className="answer">
      {text ? <Markdown text={text} /> : null}
      {links.length > 0 ? <div className="suggestions">{links}</div> : null}
    </div>
  );
}

function Suggest({ icon, onClick, children }: { readonly icon?: IconName; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" className="suggest" onClick={onClick}>
      {icon ? <Icon name={icon} /> : null}
      <span className="clip">{children}</span>
      <Icon name="corner-up-right" />
    </button>
  );
}

function Problem({ chat, id }: { readonly chat: ChatState; readonly id: string }) {
  const error = chat.error!;
  return (
    <div className="problem" role="alert">
      <p>{errorText(error)}</p>
      {error.retryOf ? (
        <Btn look="outline" icon="rotate-ccw" onClick={() => retryTurn(id)}>
          Retry
        </Btn>
      ) : null}
    </div>
  );
}

/** What the move on the board does. One caption, replaced with every move. */
function Caption({ show }: { readonly show: Show }) {
  const step = show.steps[show.at - 1];
  const title = showName(show) ?? show.title;
  const says = step ? step.says : show.opening;
  return (
    <>
      {show.ask ? <div className="bubble">{show.ask}</div> : null}
      <div className="caption" aria-live="polite">
        <strong>{title}</strong>
        {says && says !== title ? <p>{says}</p> : null}
      </div>
      {show.steps.length > 0 ? (
        <div className="mobilepause">
          <Btn look="outline" icon={show.playing ? 'pause' : 'play'} onClick={() => workspace.change(show.playing ? pauseShow : playShow)}>
            {show.playing ? 'Pause' : 'Play'}
          </Btn>
        </div>
      ) : null}
    </>
  );
}

function NoteView({ tab }: { readonly tab: Tab }) {
  const { title, text } = tab.note!;
  return (
    <div className="caption">
      {title ? <h2>{title}</h2> : null}
      {text ? <p>{text}</p> : null}
      {tab.last ? (
        <div className="mobilepause">
          <Btn look="outline" icon="play" onClick={replay}>
            Replay
          </Btn>
        </div>
      ) : null}
    </div>
  );
}

/** Before anything is said: one line about the board, or the three ways in from an untouched one. */
function Start({ tab, prompt }: { readonly tab: Tab; readonly prompt: string | null }) {
  const { library } = useWorkspace();
  if (prompt) return <div className="answer"><Markdown text={prompt} /></div>;
  if (tab.subject.kind !== 'play' || tab.line.moves.length > 0) return null;
  const open = (name: 'games' | 'puzzles' | 'openings') => () => workspace.update((space) => openLibrary(space, name));
  return (
    <div className="welcome">
      {library ? null : <h2>What shall we practise?</h2>}
      <Suggest onClick={open('games')}>Review a game</Suggest>
      <Suggest onClick={open('puzzles')}>Solve a puzzle</Suggest>
      <Suggest onClick={open('openings')}>Learn an opening</Suggest>
    </div>
  );
}
