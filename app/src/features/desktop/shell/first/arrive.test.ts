import type { Account } from '@/api/types';

import { playerOf } from './arrive';

const ZONE = 'Australia/Perth';
const account = (level: Account['level']) => ({ site: 'lichess', username: 'example_player', level }) as Account;

describe('what the server is told of somebody new', () => {
  it('takes the answers as they were given', () => {
    expect(playerOf({ kind: 'learn', name: ' Alex ' }, ZONE)).toEqual({ site: null, username: null, name: 'Alex', level: 'new', time_zone: ZONE });
    expect(playerOf({ kind: 'rules', name: '', level: 'club', sought: null }, ZONE)).toEqual({ site: null, username: null, name: null, level: 'club', time_zone: ZONE });
  });

  it('lets the games of an account say the level, also when there are none yet', () => {
    for (const level of ['strong', null] as const) {
      expect(playerOf({ kind: 'account', account: account(level), since: null }, null)).toEqual({ site: 'lichess', username: 'example_player', name: null, level: null, time_zone: null });
    }
  });

  it('says from which day the games of an account are wanted', () => {
    expect(playerOf({ kind: 'account', account: account('club'), since: '2026-09-27' }, null)).toMatchObject({ since: '2026-09-27' });
  });

  it('claims no level for whoever plays or asks before saying one', () => {
    for (const arrival of [{ kind: 'play' }, { kind: 'ask', words: 'How does a knight move?' }, { kind: 'board' }] as const) {
      expect(playerOf(arrival, ZONE)).toEqual({ site: null, username: null, name: null, level: null, time_zone: ZONE });
    }
  });
});
