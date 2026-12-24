import { ChatProtocolError, PING_MS, readChatStream, SILENT_MS, SseParser, type ByteReader } from './sse';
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

  it('takes a read that fails for an early close, and keeps what came before it', async () => {
    const events: string[] = [];
    const reader = readerOf(['event: text_delta\ndata: {"text":"a"}\n\n']);
    const read = reader.read.bind(reader);
    // iOS says it with a plain Error, a browser with a TypeError.
    for (const error of [new Error('The network connection was lost.'), new TypeError('Failed to fetch')]) {
      reader.read = async () => (events.length === 0 ? read() : Promise.reject(error));
      await expect(readChatStream(reader, (event) => events.push(event.event))).resolves.toEqual({ completed: false });
    }
    expect(events).toEqual(['text_delta']);
  });

  it('cancels the stream and passes on what the caller throws at an event', async () => {
    const reader = readerOf(['event: text_delta\ndata: {"text":"a"}\n\n', 'event: done\ndata: {}\n\n']);
    const fault = new TypeError('Cannot read properties of undefined');
    const reading = readChatStream(reader, () => {
      throw fault;
    });
    await expect(reading).rejects.toBe(fault);
    expect(reader.cancelled).toBe(true);
  });

  it('skips an event whose data does not fit, and goes on with the next', async () => {
    const line = { id: 'b', kind: 'line', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', orientation: 'white', caption: '', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null };
    const { moves: _, ...without } = line;
    const { events, result } = await collect([
      `event: board\ndata: ${JSON.stringify(without)}\n\n`,
      'event: text_delta\ndata: {"words":"a"}\n\n',
      'event: level\ndata: null\n\n',
      `event: board\ndata: ${JSON.stringify(line)}\n\n`,
      'event: done\ndata: {}\n\n',
    ]);
    expect(events).toEqual([{ event: 'board', data: line }, { event: 'done', data: {} }]);
    expect(result).toEqual({ completed: true });
  });

  describe('on a connection that may have gone silent', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    /** A reader that gives each chunk after its wait, and then never answers again. */
    function slowReader(chunks: readonly (readonly [ms: number, chunk: string])[]): ByteReader & { cancelled: boolean } {
      let index = 0;
      return {
        cancelled: false,
        read() {
          const next = chunks[index++];
          if (!next) return new Promise(() => undefined);
          return new Promise((resolve) => setTimeout(() => resolve({ done: false, value: encoder.encode(next[1]) }), next[0]));
        },
        async cancel() {
          this.cancelled = true;
        },
      };
    }

    it('takes three missed pings for an early close, and closes the connection', async () => {
      const events: string[] = [];
      const reader = slowReader([[0, 'event: text_delta\ndata: {"text":"a"}\n\n']]);
      const settled = jest.fn();
      const reading = readChatStream(reader, (event) => events.push(event.event));
      void reading.then(settled);
      await jest.advanceTimersByTimeAsync(SILENT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      expect(reader.cancelled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await expect(reading).resolves.toEqual({ completed: false });
      expect(reader.cancelled).toBe(true);
      expect(events).toEqual(['text_delta']);
    });

    it('goes on for as long as the pings come', async () => {
      const ping: readonly [number, string] = [PING_MS, ': ping\n\n'];
      const reader = slowReader([ping, ping, ping, ping, ping, [PING_MS, 'event: done\ndata: {}\n\n']]);
      const reading = readChatStream(reader, () => undefined);
      await jest.advanceTimersByTimeAsync(6 * PING_MS);
      await expect(reading).resolves.toEqual({ completed: true });
    });
  });

  it('ignores unknown event names and rejects malformed JSON', async () => {
    const { events } = await collect(['event: future_thing\ndata: not json\n\nevent: constructor\ndata: {}\n\nevent: done\ndata: {}\n\n']);
    expect(events.map((event) => event.event)).toEqual(['done']);
    await expect(collect(['event: text_delta\ndata: {not json}\n\n'])).rejects.toBeInstanceOf(
      ChatProtocolError,
    );
  });
});
