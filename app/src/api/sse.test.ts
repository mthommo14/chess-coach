import { ChatProtocolError, readChatStream, SseParser, type ByteReader } from './sse';
import type { ChatEvent } from './types';

const encoder = new TextEncoder();

/** A reader that yields the given chunks in order, then closes. */
function readerOf(chunks: readonly (string | Uint8Array)[]): ByteReader & { cancelled: boolean } {
  let index = 0;
  return {
    cancelled: false,
    async read() {
      if (index >= chunks.length) return { done: true };
      const chunk = chunks[index++]!;
      return { done: false, value: typeof chunk === 'string' ? encoder.encode(chunk) : chunk };
    },
    async cancel() {
      this.cancelled = true;
    },
  };
}

async function collect(chunks: readonly (string | Uint8Array)[]) {
  const events: ChatEvent[] = [];
  const reader = readerOf(chunks);
  const result = await readChatStream(reader, (event) => events.push(event));
  return { events, result, reader };
}

describe('SseParser', () => {
  it('parses whole events with the event name and one data line', () => {
    const parser = new SseParser();
    const events = parser.feed(encoder.encode('event: text_delta\ndata: {"text":"Hi"}\n\n'));
    expect(events).toEqual([{ event: 'text_delta', data: '{"text":"Hi"}' }]);
  });

  it('joins events split across chunks at any byte', () => {
    const wire = 'event: session\ndata: {"session_id":"s1"}\n\nevent: text_delta\ndata: {"text":"ab"}\n\n';
    const bytes = encoder.encode(wire);
    for (let cut = 1; cut < bytes.length; cut++) {
      const parser = new SseParser();
      const events = [...parser.feed(bytes.slice(0, cut)), ...parser.feed(bytes.slice(cut))];
      expect(events).toEqual([
        { event: 'session', data: '{"session_id":"s1"}' },
        { event: 'text_delta', data: '{"text":"ab"}' },
      ]);
    }
  });

  it('ignores comment lines such as `: ping`', () => {
    const parser = new SseParser();
    const events = parser.feed(
      encoder.encode(': ping\n\nevent: text_delta\n: ping\ndata: {"text":"x"}\n\n: ping\n\n'),
    );
    expect(events).toEqual([{ event: 'text_delta', data: '{"text":"x"}' }]);
  });

  it('handles CRLF line endings, including a CRLF split across chunks', () => {
    const parser = new SseParser();
    const events = [
      ...parser.feed(encoder.encode('event: done\r')),
      ...parser.feed(encoder.encode('\ndata: {}\r\n\r\n')),
    ];
    expect(events).toEqual([{ event: 'done', data: '{}' }]);
  });

  it('reports an unfinished event at the end of the stream and drops it', () => {
    const parser = new SseParser();
    expect(parser.feed(encoder.encode('event: text_delta\ndata: {"text":"cut'))).toEqual([]);
    expect(parser.end()).toEqual({ events: [], incomplete: true });
  });
});

describe('readChatStream', () => {
  it('delivers typed events in order and completes on done', async () => {
    const { events, result } = await collect([
      'event: session\ndata: {"session_id":"s1"}\n\n',
      'event: tool_start\ndata: {"id":"t1","name":"search_my_puzzles","label":"Searching your games"}\n\n',
      'event: tool_end\ndata: {"id":"t1","ok":true,"summary":"Found 23 puzzles"}\n\n',
      'event: done\ndata: {}\n\n',
    ]);
    expect(result).toEqual({ completed: true });
    expect(events.map((event) => event.event)).toEqual(['session', 'tool_start', 'tool_end', 'done']);
    expect(events[1]).toEqual({
      event: 'tool_start',
      data: { id: 't1', name: 'search_my_puzzles', label: 'Searching your games' },
    });
  });

  it('keeps a multi-byte character intact when its bytes are split across chunks', async () => {
    // "Perth ♞ 🏆" has 3-byte and 4-byte characters; split inside each of them.
    const wire = encoder.encode('event: text_delta\ndata: {"text":"Perth ♞ 🏆"}\n\nevent: done\ndata: {}\n\n');
    const knight = wire.indexOf(0xe2);
    const trophy = wire.indexOf(0xf0);
    const chunks = [
      wire.slice(0, knight + 1),
      wire.slice(knight + 1, knight + 2),
      wire.slice(knight + 2, trophy + 2),
      wire.slice(trophy + 2),
    ];
    const { events, result } = await collect(chunks);
    expect(result.completed).toBe(true);
    expect(events[0]).toEqual({ event: 'text_delta', data: { text: 'Perth ♞ 🏆' } });
  });

  it('skips `: ping` comments between events', async () => {
    const { events } = await collect([
      ': ping\n\n',
      'event: text_delta\ndata: {"text":"a"}\n\n: ping\n\n',
      ': ping\n\nevent: done\ndata: {}\n\n',
    ]);
    expect(events.map((event) => event.event)).toEqual(['text_delta', 'done']);
  });

  it('passes an error event through, then done', async () => {
    const { events, result } = await collect([
      'event: text_delta\ndata: {"text":"Let me look"}\n\n',
      'event: error\ndata: {"code":"unavailable","message":"The analysis service stopped responding."}\n\n',
      'event: done\ndata: {}\n\n',
    ]);
    expect(result.completed).toBe(true);
    expect(events[1]).toEqual({
      event: 'error',
      data: { code: 'unavailable', message: 'The analysis service stopped responding.' },
    });
  });

  it('reports an early close when the stream ends before done', async () => {
    const { events, result } = await collect([
      'event: session\ndata: {"session_id":"s1"}\n\n',
      'event: text_delta\ndata: {"text":"Half a sen',
    ]);
    expect(result).toEqual({ completed: false });
    expect(events.map((event) => event.event)).toEqual(['session']);
  });

  it('stops reading and cancels the stream after done', async () => {
    const { events, reader } = await collect([
      'event: done\ndata: {}\n\nevent: text_delta\ndata: {"text":"late"}\n\n',
      'event: text_delta\ndata: {"text":"later"}\n\n',
    ]);
    expect(events.map((event) => event.event)).toEqual(['done']);
    expect(reader.cancelled).toBe(true);
  });

  it('ignores unknown event names and rejects malformed JSON', async () => {
    const { events } = await collect(['event: future_thing\ndata: {}\n\nevent: done\ndata: {}\n\n']);
    expect(events.map((event) => event.event)).toEqual(['done']);
    await expect(collect(['event: text_delta\ndata: {not json}\n\n'])).rejects.toBeInstanceOf(
      ChatProtocolError,
    );
  });
});
