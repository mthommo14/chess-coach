// A streaming parser for server-sent events, following the WHATWG event-stream format,
// plus a reader that turns a byte stream into typed chat events.
// It works from raw bytes so it behaves the same on iOS (expo/fetch) and on the web.

import { isChatEvent, isEventName } from './shapes';
import type { ChatEvent } from './types';

export interface RawSseEvent {
  readonly event: string;
  readonly data: string;
}

/**
 * Feed it byte chunks as they arrive; it returns every event completed by that chunk.
 * Multi-byte characters and line endings split across chunks are handled.
 */
export class SseParser {
  private readonly decoder = new TextDecoder('utf-8');
  private buffer = '';
  private eventName = '';
  private dataLines: string[] = [];
  private hasField = false;

  feed(chunk: Uint8Array): RawSseEvent[] {
    return this.consume(this.decoder.decode(chunk, { stream: true }), false);
  }

  /**
   * Call when the stream closes. `incomplete` is true when bytes or fields were left
   * over without the blank line that finishes an event; that partial event is dropped,
   * as the format requires.
   */
  end(): { readonly events: RawSseEvent[]; readonly incomplete: boolean } {
    const events = this.consume(this.decoder.decode(), true);
    const incomplete = this.buffer.length > 0 || this.hasField;
    this.buffer = '';
    this.resetEvent();
    return { events, incomplete };
  }

  private consume(text: string, final: boolean): RawSseEvent[] {
    this.buffer += text;
    const events: RawSseEvent[] = [];
    let start = 0;
    for (let index = 0; index < this.buffer.length; index++) {
      const char = this.buffer[index];
      if (char !== '\n' && char !== '\r') continue;
      // A CR at the very end may be the first half of a CRLF split across chunks.
      if (char === '\r' && index === this.buffer.length - 1 && !final) break;
      const line = this.buffer.slice(start, index);
      if (char === '\r' && this.buffer[index + 1] === '\n') index++;
      start = index + 1;
      const event = this.processLine(line);
      if (event) events.push(event);
    }
    this.buffer = this.buffer.slice(start);
    return events;
  }

  private processLine(line: string): RawSseEvent | null {
    if (line.length === 0) {
      if (!this.hasField) return null;
      const event: RawSseEvent = {
        event: this.eventName || 'message',
        data: this.dataLines.join('\n'),
      };
      this.resetEvent();
      return event;
    }
    if (line.startsWith(':')) return null; // A comment, such as `: ping`.
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') {
      this.eventName = value;
      this.hasField = true;
    } else if (field === 'data') {
      this.dataLines.push(value);
      this.hasField = true;
    }
    // `id` and `retry` are not used by this API.
    return null;
  }

  private resetEvent() {
    this.eventName = '';
    this.dataLines = [];
    this.hasField = false;
  }
}

export class ChatProtocolError extends Error {}

/** Turns a raw event into a chat event, or null for one that this app does not know or whose data does not fit. */
export function toChatEvent({ event, data }: RawSseEvent): ChatEvent | null {
  if (!isEventName(event)) return null;
  let read: { readonly event: string; readonly data: unknown };
  try {
    read = { event, data: JSON.parse(data) };
  } catch {
    throw new ChatProtocolError(`The coach sent a malformed "${event}" event.`);
  }
  return isChatEvent(read) ? read : null;
}

/** The part of a ReadableStream reader this module needs. */
export interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
}

export interface ReadChatStreamResult {
  /** True when the stream delivered `done`; false when it closed early, the connection broke or it went silent. */
  readonly completed: boolean;
}

/** After this long without anything else the server sends `: ping`: `PING_SECONDS` in the engine's `coach/chat.py`. */
export const PING_MS = 10_000;
/** A stream that brings nothing for three pings is broken, though nothing has said so: the computer slept, or the network lost it. */
export const SILENT_MS = 3 * PING_MS;

/** The next chunk, or null when the read fails or nothing comes for too long. */
function nextChunk(reader: ByteReader): Promise<{ done: boolean; value?: Uint8Array } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SILENT_MS);
  });
  return Promise.race([reader.read().catch(() => null), silent]).finally(() => clearTimeout(timer));
}

/**
 * Reads chat events until `done`, the end of the stream or a silence, calling `onEvent` for each. What `onEvent` throws is
 * a fault of the app and no broken connection, so it ends the reading and goes on to the caller.
 */
export async function readChatStream(
  reader: ByteReader,
  onEvent: (event: ChatEvent) => void,
): Promise<ReadChatStreamResult> {
  const parser = new SseParser();
  const deliver = (raws: readonly RawSseEvent[]): boolean => {
    for (const raw of raws) {
      const event = toChatEvent(raw);
      if (!event) continue;
      onEvent(event);
      if (event.event === 'done') return true;
    }
    return false;
  };

  try {
    for (;;) {
      const chunk = await nextChunk(reader);
      if (!chunk) return { completed: false };
      if (chunk.done) return { completed: deliver(parser.end().events) };
      if (chunk.value && deliver(parser.feed(chunk.value))) return { completed: true };
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
