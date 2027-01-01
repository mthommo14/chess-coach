import shared from '../../../../docs/shared.json';

import { THEMES } from './themes';

test('the themes are those the server picks a position for', () => expect(THEMES.map(({ theme }) => theme).sort()).toEqual([...shared.themes].sort()));
