// How Chat and Practice share the screen. Pure, so the rules are unit tested.
//
// Wide screens show both side by side with a divider between them, the way T3 Code's web app puts
// its side panel beside the conversation (apps/web: usePreviewPanelInlineSize, 360px minimum for
// each column, at most 70% for the panel). Narrower screens show one pane at a time, and the pane
// that is not showing gets a dot when something happens in it.

export type Pane = 'chat' | 'practice';
export type Layout = 'split' | 'single';

/** Both panes fit side by side from here: two 360-point columns and the divider. */
export const SPLIT_MIN_WIDTH = 768;
export const PANE_MIN_WIDTH = 360;
export const PRACTICE_MAX_SHARE = 0.7;
export const PRACTICE_DEFAULT_SHARE = 0.46;

export function layoutFor(width: number): Layout {
  return width >= SPLIT_MIN_WIDTH ? 'split' : 'single';
}

/** The Practice pane's width, kept between its minimum and what leaves the chat its minimum. */
export function clampPracticeWidth(width: number, total: number): number {
  const max = Math.max(PANE_MIN_WIDTH, Math.min(Math.round(total * PRACTICE_MAX_SHARE), total - PANE_MIN_WIDTH));
  return Math.round(Math.max(PANE_MIN_WIDTH, Math.min(max, width)));
}

export function defaultPracticeWidth(total: number): number {
  return clampPracticeWidth(total * PRACTICE_DEFAULT_SHARE, total);
}

export interface PaneState {
  /** The pane on screen when only one fits. */
  readonly active: Pane;
  /** Something happened in a pane while it was not on screen. */
  readonly unseen: Readonly<Record<Pane, boolean>>;
}

export const INITIAL_PANES: PaneState = { active: 'chat', unseen: { chat: false, practice: false } };

export type PaneAction =
  | { readonly type: 'select'; readonly pane: Pane }
  /** The coach put something on the board. */
  | { readonly type: 'board_changed'; readonly layout: Layout }
  /** The coach wrote in the chat. */
  | { readonly type: 'coach_wrote'; readonly layout: Layout }
  /** The screen became wide enough for both panes, which are then both in view. */
  | { readonly type: 'layout'; readonly layout: Layout };

function mark(state: PaneState, pane: Pane, layout: Layout): PaneState {
  if (layout === 'split' || state.active === pane || state.unseen[pane]) return state;
  return { ...state, unseen: { ...state.unseen, [pane]: true } };
}

export function paneReducer(state: PaneState, action: PaneAction): PaneState {
  switch (action.type) {
    case 'select':
      if (state.active === action.pane && !state.unseen[action.pane]) return state;
      return { active: action.pane, unseen: { ...state.unseen, [action.pane]: false } };
    case 'board_changed':
      return mark(state, 'practice', action.layout);
    case 'coach_wrote':
      return mark(state, 'chat', action.layout);
    case 'layout':
      return action.layout === 'split' && (state.unseen.chat || state.unseen.practice)
        ? { ...state, unseen: { chat: false, practice: false } }
        : state;
  }
}
