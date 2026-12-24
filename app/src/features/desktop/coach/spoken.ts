// What a screen reader is told when an answer is whole: its words without the signs of Markdown, with every move said,
// and then the answers that can be pressed. Pure.
import { lexer, type Token } from 'marked';

import type { AssistantItem, TranscriptItem } from '@/features/chat/chatReducer';

import { plural } from '../format';
import type { Choices } from '../store/model';
import { answerOf, type Told } from './messages';
import { sayMoves } from './moves';

const ENDS = /[.!?:,;]$/;

/** The words of a token, with a full stop where a block ends without one, so that two do not run together. */
function wordsOf(token: Token): string {
  if (token.type === 'space' || token.type === 'hr') return '';
  if (token.type === 'table') return [token.header, ...token.rows].map((row) => row.map((cell: { tokens: Token[] }) => cell.tokens.map(wordsOf).join('')).join(', ')).join('. ');
  if (token.type === 'list') return token.items.map((item: Token) => ended(('tokens' in item ? item.tokens! : []).map(wordsOf).join(' '))).join(' ');
  if ('tokens' in token && token.tokens) return token.tokens.map(wordsOf).join('');
  if (token.type === 'br') return ' ';
  // Sign by sign it says nothing, and there is a button that copies it.
  if (token.type === 'code') return /^\s*\[\w+ "/.test(token.text) ? 'The game as a PGN, to copy' : 'A text to copy';
  return 'text' in token ? String(token.text) : '';
}
const ended = (text: string) => (text === '' || ENDS.test(text) ? text : `${text}.`);

export const plainWords = (markdown: string): string =>
  lexer(markdown)
    .map((token) => ended(wordsOf(token).trim()))
    .filter(Boolean)
    .join(' ');

/** What the coach's newest words ask at their end. */
export function questionIn(items: readonly TranscriptItem[]): string | null {
  const last = items.at(-1);
  const part = last?.kind === 'assistant' ? last.parts.at(-1) : undefined;
  return part?.kind === 'text' ? (plainWords(part.text).split(/(?<=[.!?]) /).at(-1)!.match(/.*\?$/)?.[0] ?? null) : null;
}

export function spokenAnswer(item: AssistantItem): string {
  const said = answerOf(item).rows.flatMap((row) =>
    row.parts.map((part) => (typeof part === 'string' ? sayMoves(plainWords(part)) : part.kind === 'set' ? `${part.set.title}, ${plural(part.set.count, 'puzzle')}.` : `${part.lesson.title}, a lesson.`)),
  );
  if (item.status === 'stopped') said.push('Stopped.');
  return said.join(' ');
}

/** "What next? 1: Show me a trap. 2: Play it." */
export const spokenChoices = ({ prompt, options }: Choices): string => [...(prompt ? [ended(prompt)] : []), ...options.map((option, index) => `${index + 1}: ${ended(option.label)}`)].join(' ');

/** What the app says by itself about the board, as it is read out. */
export const spokenTold = ({ speaker, parts, note }: Told): string =>
  [speaker ? `${speaker.name}:` : '', ...parts.map((part) => (typeof part === 'string' ? sayMoves(plainWords(part)) : '')), note ? sayMoves(ended(note)) : ''].filter(Boolean).join(' ');

/** What makes a row another one: a count that goes on, "6 of 43", is not news each time. */
const newsOf = (row: Told): string => `${row.id} ${spokenTold(row).replace(/\d+ of \d+/g, '')}`;

/** What was told since `before`, for reading out. When a whole game or set comes at once, that is only how it went. */
export function toldSince(before: readonly string[], rows: readonly Told[]): { readonly news: readonly string[]; readonly says: string } {
  const fresh = rows.filter((row) => !before.includes(newsOf(row)));
  return { news: rows.map(newsOf), says: (fresh.length > 2 ? fresh.slice(0, 1) : fresh).map(spokenTold).join(' ') };
}
