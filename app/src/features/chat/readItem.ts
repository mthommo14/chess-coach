// What was said, as it comes out of storage. The build that kept it can be an older one, so a part of an answer that
// cannot be drawn any more is left out, and the rest of the talk stays. Pure.
import { isBoardEvent, isBoardState, isChatEvent, isFlag, isMaybe, isNumber, isOneOf, isText, isWith, type Check } from '@/api/shapes';
import type { Heard, Verdict } from '@/api/types';

import type { AssistantItem, AssistantPart, AssistantStatus, BoardAnswerNote, ToolStatus, TranscriptItem } from './chatReducer';

const isItem = isWith({ id: isText, createdAt: isText, local: isMaybe(isNumber) });
const isStatus = isOneOf<AssistantStatus>('streaming', 'done', 'stopped', 'failed');
const isAnswer = isWith<BoardAnswerNote>({ move: isText, correct: isFlag });
const isHeard = isWith<Heard>({ verdict: isOneOf<Verdict>('helped', 'wrong', 'missed'), words: isMaybe(isText) });
const isTool = isWith({ toolId: isText, name: isText, label: isText, status: isOneOf<ToolStatus>('running', 'ok', 'failed', 'stopped'), summary: isMaybe(isText) });

function fits(part: AssistantPart | null): boolean {
  if (!isText(part?.id)) return false;
  switch (part?.kind) {
    case 'text':
      return isText(part.text);
    case 'tool':
      return isTool(part);
    case 'board':
      return isBoardEvent(part.event);
    case 'puzzle_set':
    case 'lesson':
      // Kept as it came, under the name of its event.
      return isChatEvent({ event: part.kind, data: part });
    default:
      return false;
  }
}

/** What does not fit is none. What was left out stays left out: a question that never had a board is not one without. */
const orNone = <T>(value: T, is: Check): T | null => (value === undefined || is(value) ? value : null);

function readAnswer(item: AssistantItem): AssistantItem | null {
  if (!Array.isArray(item.parts) || !isStatus(item.status)) return null;
  const parts = item.parts.filter(fits);
  if (parts.length === 0 && item.parts.length > 0) return null;
  return { ...item, parts, board: orNone(item.board, isBoardState), heard: orNone(item.heard, isHeard) };
}

/** One line of the talk, or null when it is none. */
export function readItem(value: unknown): TranscriptItem | null {
  if (!isItem(value)) return null;
  const item = value as TranscriptItem;
  switch (item.kind) {
    case 'notice':
      return isText(item.text) ? item : null;
    case 'user':
      return isText(item.text) ? { ...item, board: orNone(item.board, isBoardState), at: orNone(item.at, isText), about: orNone(item.about, isText), answer: orNone(item.answer, isAnswer) } : null;
    case 'assistant':
      return readAnswer(item);
    default:
      return null;
  }
}
