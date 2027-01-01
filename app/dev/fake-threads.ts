// What `threads_api.py` does, for the tests of several devices, with a moment on the way there and back. An answer comes to
// the window that asked, if it is still open. Use it with fake timers, and make it before the first window is opened.
import type * as ClientModule from '@/api/client';
import type { KeptThread } from '@/api/types';

/** How a question fares: how long it is on its way, how long its answer is, and whether either is lost. */
interface Way {
  readonly there: number;
  readonly back: number;
  readonly lost?: 'question' | 'answer' | null;
}

export class FakeThreads {
  /** The server's own, made before there is a window: it goes on when the page that asked is closed. */
  private readonly later = setTimeout;
  rows = new Map<string, { rev: number; at: number; text: string | null }>();
  asked: string[] = [];
  away = false;
  /** No thread of more characters than this. */
  largest = Number.POSITIVE_INFINITY;
  /** The player keeps as much as they can, and what would add to it is refused. */
  full = false;
  /** It fails on every thread with this in it. */
  trips: string | null = null;
  restored: string[] = [];
  chats: object[] = [];
  /** How long it takes until a question is at the server. A hosted one that was asleep needs seconds. */
  slow = 10;
  way = (): Way => ({ there: this.slow, back: 10 });

  private newest = () => Math.max(0, ...[...this.rows.values()].map((row) => row.rev));
  private told = (id: string): KeptThread => {
    const { rev, at, text } = this.rows.get(id)!;
    return { id, rev, age: Date.now() - at, thread: text === null ? null : (JSON.parse(text) as KeptThread['thread']) };
  };
  private write(id: string, text: string | null, at: number) {
    const rev = this.newest() + 1;
    this.rows.set(id, { rev, at, text });
    return rev;
  }

  api(ApiError: typeof ClientModule.ApiError) {
    const answer = <T>(name: string, what: () => T) =>
      new Promise<T>((resolve, reject) => {
        this.asked.push(name);
        const page = setTimeout;
        const { there, back, lost } = this.way();
        const gone = () => new ApiError('unavailable', 'away', null);
        this.later(() => {
          try {
            if (this.away || lost === 'question') throw gone();
            const found = what();
            page(() => (lost === 'answer' ? reject(gone()) : resolve(found)), back);
          } catch (error) {
            page(() => reject(error as Error), back);
          }
        }, there);
      });
    return {
      threads: (since: number) =>
        answer('threads', () => {
          const threads = [...this.rows].filter(([, row]) => row.rev > since).sort(([, a], [, b]) => a.rev - b.rev);
          return { threads: threads.map(([id]) => this.told(id)), rev: this.newest(), more: false };
        }),
      keepThread: (id: string, { rev, age, thread }: { rev: number; age: number; thread: object }) => {
        const text = JSON.stringify(thread);
        return answer(`keep ${id}`, () => {
          if (text.length > this.largest) throw new ApiError('bad_request', 'too large', 400);
          if (this.trips && text.includes(this.trips)) throw new ApiError('internal', 'Something went wrong.', 500);
          const row = this.rows.get(id);
          if (row && row.rev !== rev) return { rev: row.rev, theirs: this.told(id) };
          if (this.full && text.length > (row?.text?.length ?? 0)) throw new ApiError('full', 'This cannot be kept.', 413);
          return { rev: this.write(id, text, Date.now() - age), theirs: null };
        });
      },
      dropThread: (id: string) =>
        answer(`drop ${id}`, () => {
          const row = this.rows.get(id);
          if (!row) throw new ApiError('not_found', 'never there', 404);
          return { rev: row.text === null ? row.rev : this.write(id, null, Date.now()) };
        }),
      chats: () => answer('chats', () => ({ chats: this.chats, next: null })),
      chat: () => answer('chat', () => []),
      changeChat: () => answer('change', () => ({})),
      deleteChat: () => answer('delete', () => ({ ok: true })),
      restoreChat: (id: string) => answer('restore', () => this.restored.push(id)),
      interrupt: () => answer('interrupt', () => ({ ok: true })),
    };
  }
}
