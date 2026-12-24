import type { BoardEvent, ChatEvent, ChatTurn, Walk } from '@/api/types';
import { INITIAL_CHAT_STATE, type ChatState, type NoticeItem, type TranscriptItem, type UserItem } from '@/features/chat/chatReducer';

import { START_FEN } from './model';
import { askedOf, choicesFrom, FROM_BEFORE, keptItems, LOST_MESSAGE, pendingOf, say, sayStep, sayWords, settled, wordsFrom } from './words';

const AT = '2026-12-24T00:00:00Z';
const turn = (message: string, set: Partial<ChatTurn> = {}): ChatTurn => ({
  id: 1,
  message,
  board: null,
  status: 'done',
  events: [{ event: 'text_delta', data: { text: `About ${message}` } }],
  created_at: AT,
  heard: null,
  ...set,
});
const asked = (id: string, text: string, set: Partial<UserItem> = {}): UserItem => ({ kind: 'user', id, text, createdAt: AT, ...set });
const remark = (id: string, local: number): NoticeItem => ({ kind: 'notice', id, text: id, createdAt: AT, local });
const chatOf = (items: readonly TranscriptItem[], set: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, sessionId: 's', items, ...set });

/** What a conversation reads like, from the top. */
const said = (chat: ChatState) =>
  chat.items.map((item) => (item.kind === 'assistant' ? item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join('') : item.text));

describe('a conversation from the server', () => {
  test('is the questions with their answers', () => {
    const chat = wordsFrom('s', [turn('One'), turn('Two', { status: 'stopped' })], [], null);
    expect(said(chat)).toEqual(['One', 'About One', 'Two', 'About Two']);
    expect(chat.items.map((item) => (item.kind === 'assistant' ? item.status : null))).toEqual([null, 'done', null, 'stopped']);
    expect(chat).toMatchObject({ sessionId: 's', error: null, turn: { status: 'idle' } });
    expect(askedOf(chat)).toBe(2);
  });

  test('has beside each answer its number and what the player said about it', () => {
    const wrong = { verdict: 'wrong', words: 'It is a pin' } as const;
    const chat = wordsFrom('s', [turn('One', { id: 4 }), turn('Two', { id: 7, heard: wrong })], [], null);
    expect(chat.items.flatMap((item) => (item.kind === 'assistant' ? [[item.turn, item.heard]] : []))).toEqual([[4, null], [7, wrong]]);
  });

  test('has what only this browser knows at its place', () => {
    const chat = wordsFrom('s', [turn('One'), turn('Two')], [remark('first', 0), remark('between', 1), remark('last', 2)], null);
    expect(said(chat)).toEqual(['first', 'One', 'About One', 'between', 'Two', 'About Two', 'last']);
  });

  test('has a question once when it failed and was asked again', () => {
    expect(said(wordsFrom('s', [turn('One', { status: 'failed', events: [] }), turn('One')], [], null))).toEqual(['One', 'About One']);
  });

  test('says of an answer that the server lost that it was lost, and that it can be asked again', () => {
    const chat = wordsFrom('s', [turn('One'), turn('Two', { status: 'failed', events: [] })], [], null);
    expect(said(chat)).toEqual(['One', 'About One', 'Two', '']);
    expect(chat).toMatchObject({ turn: { status: 'idle' }, error: { kind: 'failed', message: LOST_MESSAGE, retryOf: 's:1' } });
    expect(pendingOf(chat)?.text).toBe('Two');
  });

  test('says of an answer that failed what the server said about it', () => {
    const broke: ChatEvent = { event: 'error', data: { code: 'internal', message: 'It broke.' } };
    expect(wordsFrom('s', [turn('One', { status: 'failed', events: [broke] })], [], null).error).toMatchObject({ kind: 'failed', message: 'It broke.' });
  });

  test('has an answer once that came here before the words of the thread could be read', () => {
    const answer: TranscriptItem = { kind: 'assistant', id: 'a', parts: [{ kind: 'text', id: 'p', text: 'About Two' }], createdAt: AT, status: 'done', turn: 2 };
    const here = chatOf([remark('n', 1), asked('u2', 'Two'), answer]);
    expect(said(wordsFrom('s', [turn('One'), turn('Two')], keptItems(here), null))).toEqual(['One', 'About One', 'n', 'Two', 'About Two']);
  });

  test('says how a move did that was played as an answer', () => {
    const event = { id: 'e1', kind: 'find_move', fen: START_FEN, answers: [{ uci: 'e2e4', san: 'e4' }] } as unknown as BoardEvent;
    const answer = { event_id: 'e1', uci: 'e2e4', san: 'e4' };
    const board = { answer } as ChatTurn['board'];
    const chat = wordsFrom('s', [turn('One', { events: [{ event: 'board', data: event }] }), turn('', { board })], [], null);
    expect(chat.items.find((item) => item.kind === 'user' && item.answer)).toMatchObject({ answer: { move: '1.e4', correct: true } });
  });
});

describe('a question whose answer was not seen to its end', () => {
  test('has its answer when the server finished it', () => {
    const chat = wordsFrom('s', [turn('One'), turn('Two')], [asked('u2', 'Two', { local: 1 })], 'u2');
    expect(said(chat)).toEqual(['One', 'About One', 'Two', 'About Two']);
    expect(chat.error).toBeNull();
  });

  test('stands last and can be asked again when the server never got it', () => {
    const chat = wordsFrom('s', [turn('One')], [asked('u2', 'Two', { local: 1 })], 'u2');
    expect(said(chat)).toEqual(['One', 'About One', 'Two']);
    expect(chat.error).toMatchObject({ kind: 'dropped', retryOf: 'u2' });
    expect(pendingOf(chat)?.id).toBe('u2');
  });

  test('is not taken for the same words asked the day before', () => {
    const before = turn('Why?', { created_at: '2026-12-23T00:00:00Z' });
    expect(said(wordsFrom('s', [before], [asked('u2', 'Why?', { local: 1 })], 'u2'))).toEqual(['Why?', 'About Why?', 'Why?']);
  });

  test('keeps why it failed', () => {
    const error = { kind: 'unreachable', message: 'No server.', retryOf: 'u2' } as const;
    expect(wordsFrom('s', [], [asked('u2', 'Two', { local: 0 })], 'u2', error).error).toBe(error);
  });
});

test('what the version before kept of an answer goes once the server has it, and stays when it has not', () => {
  const answer: TranscriptItem = { kind: 'assistant', id: 'a', parts: [{ kind: 'text', id: 'p', text: 'Old words' }], createdAt: AT, status: 'done', local: FROM_BEFORE };
  const kept = [asked('u', 'One', { local: FROM_BEFORE }), answer];
  expect(said(wordsFrom('s', [turn('One')], kept, null))).toEqual(['One', 'About One']);
  expect(said(wordsFrom('s', [], kept, null))).toEqual(['One', 'Old words']);
});

describe('what this browser says itself', () => {
  test('comes after the questions there are, and is put right at its place', () => {
    const chat = chatOf([asked('u', 'One')]);
    const once = say({ chat, words: 'here' }, [{ ...remark('n', 0), text: 'Now you try' }]);
    expect(once.items.at(-1)).toMatchObject({ id: 'n', local: 1 });
    const more = say({ chat: { ...once, items: [...once.items, asked('u2', 'Two')] }, words: 'here' }, [{ ...remark('n', 0), text: 'Your move' }]);
    expect(more.items.map((item) => item.id)).toEqual(['u', 'n', 'u2']);
    expect(more.items[1]).toMatchObject({ text: 'Your move', local: 1 });
  });

  test('comes after every question while the words have yet to be read', () => {
    const chat = say({ chat: chatOf([]), words: 'kept' }, [remark('n', 0)]);
    expect(said(wordsFrom('s', [turn('One'), turn('Two')], chat.items, null)).at(-1)).toBe('n');
  });

  test('is all that is kept, with a question on its way', () => {
    const chat = chatOf([asked('u', 'One'), remark('n', 1), asked('u2', 'Two')], { turn: { status: 'running', startedAt: AT, assistantId: 'x' } });
    expect(keptItems(chat)).toEqual([remark('n', 1), asked('u2', 'Two', { local: 1 })]);
  });

  test('includes a question that never arrived, once something else is asked', () => {
    const chat = chatOf([asked('u', 'One'), asked('u2', 'Two')], { error: { kind: 'unreachable', message: '', retryOf: 'u2' } });
    expect(settled(chat)).toMatchObject({ error: null, items: [{ id: 'u' }, { id: 'u2', local: 1 }] });
  });
});

describe('a step of a lesson', () => {
  const step = (says: string) => ({ says, board: { id: 'w:moves:3' } }) as unknown as Walk;
  const first = { ...sayStep([], step('Your knight comes out.'), 's1', AT)!, local: 0 };
  const later = { ...sayWords('s2', 'And then?', AT), local: 0 };

  test('keeps its place when it is shown again', () => {
    expect(first).toMatchObject({ id: 's1', parts: [{ kind: 'board', id: 's1:b' }, { kind: 'text', text: 'Your knight comes out.' }] });
    expect(sayStep([first, later], step('Your knight comes out again.'), 's3', AT)).toMatchObject({ id: 's1' });
  });

  test('is said anew once the player has said something since', () => {
    expect(sayStep([first, asked('q', 'Let me play the moves.')], step('What do you play?'), 's3', AT)).toMatchObject({ id: 's3' });
    expect(sayStep([first, asked('q', 'Again.'), { ...first, id: 's3' }], step('Once more.'), 's4', AT)).toMatchObject({ id: 's3' });
  });

  test('is not said when the coach has just said it', () => {
    const { local: _, ...theirs } = first;
    expect(sayStep([asked('q', 'Walk through it together.'), theirs], step('Your knight comes out.'), 's3', AT)).toBeNull();
    expect(sayStep([theirs, asked('q', 'Why?')], step('Your knight comes out.'), 's3', AT)).toMatchObject({ id: 's3' });
  });
});

test('the answers to press are those of the newest words', () => {
  const choices = { event: 'choices', data: { prompt: 'Which?', options: [{ label: 'This', message: 'This one' }] } } as const;
  expect(choicesFrom([turn('One', { events: [choices] })])).toEqual({ prompt: 'Which?', options: [{ label: 'This', message: 'This one', detail: null, start: null }] });
  expect(choicesFrom([turn('One', { events: [choices] }), turn('Two')])).toBeNull();
  const place: ChatEvent = { event: 'choices', data: { prompt: null, options: [{ label: 'Add your account', message: 'Add your account', open: 'you' }] } };
  expect(choicesFrom([turn('One', { events: [place] })])?.options[0]).toMatchObject({ label: 'Add your account', open: 'you' });
});
