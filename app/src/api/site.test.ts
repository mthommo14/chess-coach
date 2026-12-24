import { isHosted, sessionEnded, setSite } from './site';
import { errorText } from '@/features/chat/turnError';

describe('the hosted copy', () => {
  afterEach(() => setSite({ hosted: false, access: 'in', players: null }));

  it('is off on the player’s own computer, where a refusal is no reason to sign in', () => {
    expect(isHosted()).toBe(false);
    sessionEnded();
    expect(isHosted()).toBe(false);
  });

  it('does not send the player to a computer the site does not run on', () => {
    const error = { kind: 'unreachable', message: '' } as Parameters<typeof errorText>[0];
    expect(errorText(error)).toContain('scripts/start.sh');
    setSite({ hosted: true, access: 'in', players: null });
    expect(errorText(error)).not.toContain('scripts');
  });
});
