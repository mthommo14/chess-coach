import { clampPracticeWidth, defaultPracticeWidth, INITIAL_PANES, layoutFor, paneReducer } from './paneRules';

describe('how Chat and Practice share the screen', () => {
  it('puts them side by side from 768 points and one at a time below', () => {
    expect(layoutFor(1440)).toBe('split');
    expect(layoutFor(768)).toBe('split');
    expect(layoutFor(767)).toBe('single');
    expect(layoutFor(390)).toBe('single');
    expect(layoutFor(320)).toBe('single');
  });

  it('keeps both columns at least 360 points and the board pane at most 70%', () => {
    expect(clampPracticeWidth(100, 1440)).toBe(360);
    expect(clampPracticeWidth(5000, 1440)).toBe(1008);
    expect(clampPracticeWidth(500, 800)).toBe(440);
    expect(clampPracticeWidth(600, 1440)).toBe(600);
    expect(defaultPracticeWidth(1440)).toBe(662);
    expect(defaultPracticeWidth(768)).toBe(360);
  });

  it('marks the pane that is not on screen when something happens there', () => {
    let state = paneReducer(INITIAL_PANES, { type: 'board_changed', layout: 'single' });
    expect(state.unseen).toEqual({ chat: false, practice: true });
    state = paneReducer(state, { type: 'select', pane: 'practice' });
    expect(state).toEqual({ active: 'practice', unseen: { chat: false, practice: false } });
    state = paneReducer(state, { type: 'coach_wrote', layout: 'single' });
    expect(state.unseen.chat).toBe(true);
    // The pane on screen never gets a dot.
    expect(paneReducer(state, { type: 'board_changed', layout: 'single' }).unseen.practice).toBe(false);
  });

  it('shows no dots when both panes are in view', () => {
    expect(paneReducer(INITIAL_PANES, { type: 'board_changed', layout: 'split' })).toBe(INITIAL_PANES);
    const marked = paneReducer(INITIAL_PANES, { type: 'board_changed', layout: 'single' });
    expect(paneReducer(marked, { type: 'layout', layout: 'split' }).unseen).toEqual({ chat: false, practice: false });
  });
});
