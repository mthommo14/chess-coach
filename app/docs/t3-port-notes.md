# T3 Code mobile chat: port notes

Chess Coach's chat ports the look and behaviour of the thread screen in T3 Code's mobile app (`apps/mobile`, MIT licensed, Expo SDK 58).
T3's app needs a custom native build, so nothing was copied wholesale.
Each piece was re-implemented on parts that Expo Go includes, using T3's values (colours, sizes, timings) and behaviour as the reference.

The reference was a sparse, shallow clone of `https://github.com/pingdotgg/t3code` at commit `e798ca5`, read on 2026-12-20.
No T3 names, logos, wordmarks or icons are used anywhere in the app, as T3 Code's `TRADEMARK.md` requires.

## How to read T3's class names

T3 styles with Uniwind (Tailwind for React Native) and sets the Tailwind `rem` to 14px in `metro.config.js`.
So one spacing unit is 3.5px, not 4px: `px-3.5` is 12.25px, `min-h-8` is 28px, `rounded-2xl` is 14px.
Text sizes are explicit pixel values in `global.css`, so they carry over as written.
Every size in our port was converted with this rule.

## File by file

| T3 file (under `apps/mobile/`) | What we took | Our file |
|---|---|---|
| `global.css` | The type scale (11/14, 12/16, 13/17, 14/19, 16/23, 18/23, 21/28, 26/32, 30/36) and the four weights (regular, medium, semibold, bold), and the 14px rem used to convert every spacing class. | `src/theme/typography.ts` |
| `generated-uniwind-themes.css` | The default `light` and `dark` token values, unchanged: screen, card, card-alt, foreground and its secondary and muted tones, border, primary, danger, warning, user bubble, composer surface and border, glass fallback, markdown colours, icon tones. Only the tokens the chat and puzzle screens use were brought over. | `src/theme/tokens.ts` |
| `src/components/ui/AppText.tsx` | The `textRole` prop that maps a role (micro, caption, label, footnote, body, headline, title, largeTitle, display) onto the type scale, with foreground colour by default; the text input's 14px radius, 1px input border and focus colour. | `src/ui/AppText.tsx` |
| Font setup (`src/lib/fontFamilies.ts`, `src/lib/typography.ts`, `app.config.ts`) | T3 defaults to the system font on iOS (SF Pro) and bundles DM Sans only for Android. We use the system font everywhere, which matches T3 on iPhone and needs no font loading. | `src/theme/typography.ts` |
| `src/features/threads/ThreadFeed.tsx` | The conversation layout: 16px side padding, 12px top padding; user messages right-aligned in a 20px-radius bubble at most 85% of the content width, 12.25px by 8.75px padding, with a 13px medium timestamp under it; assistant messages as plain Markdown without a bubble, 3.5px side inset, 17.5px gap after a finished reply; user rows enter with `FadeInDown` and assistant rows with `FadeIn`, both 220ms, only when fresh; the Markdown colours (body, strong, links, inline code in the secondary foreground, code background, rules); the placeholder title and detail sizes. | `src/features/chat/ChatFeed.tsx`, `UserMessage.tsx`, `AssistantMessage.tsx`, `Markdown.tsx` |
| `src/features/threads/CollapsibleUserMessageBody.tsx` | Long user messages fold at 176px when they are at least twice that tall, with a 24.5px gradient fade in the bubble colour and a "Show full message" / "Show less" toggle. | `src/features/chat/UserMessage.tsx` |
| `src/features/threads/thread-work-log.tsx` | A compact row per tool call: 28px minimum height, 1px gap between rows, a 24px icon slot with a 14px icon, a 14px label in the muted foreground, one line with tail truncation; a shimmer sweep across the label while the call runs; a fresh row fades in over 200ms; a failed call shows a small cross tinted with the danger colour at 40%. T3 also groups a run of calls behind one toggle row; since QA round 1 a run shows as one line, the running call while it works and a past-tense summary that opens to each call once it is done, with failed calls always on their own row. | `src/features/chat/ToolRow.tsx`, `src/features/chat/toolGroups.ts`, `src/ui/Shimmer.tsx` |
| `src/features/threads/threadFeedEndFollow.ts` | End following: the feed follows new content only while the reader is at the end, and re-arms only when they return to the end itself, so scrolling up to read stops it. | `src/features/chat/endFollow.ts` |
| `src/features/threads/thread-feed-scroll-position.ts` | Read for how T3 anchors a just-sent message and restores scroll in long work groups. We took the rule that sending always brings the end into view; work-group scroll restoration is not needed because our feed is not virtualised. | `src/features/chat/endFollow.ts` |
| `src/features/threads/threadStreamHaptics.ts` | The streaming haptic rule: a new reply ticks once, then growth ticks at most once per 320ms with a selection haptic, and opening a chat mid-stream is silent. T3 ships this off by default behind a setting; we have no settings screen, so it stays off by default here too, behind one constant. | `src/features/chat/streamHaptics.ts` |
| `src/features/threads/ThreadComposer.tsx` | The floating composer: 12px side padding, 6px above, the bottom safe area plus a 6px gutter below, a fade from the screen colour behind it; a pill with a 27px radius, 2px vertical padding, a soft 28px shadow, the composer surface colour and border; a multi-line editor that grows to four lines; a 44px send target with a 30px primary circle and an up arrow, dimmed when there is nothing to send; a danger-coloured stop button in the same slot while a turn runs. | `src/features/chat/Composer.tsx` |
| `src/features/threads/composerSendPresentation.ts` | The idea that one slot shows either Send or the running-turn action. T3 can queue or steer a running turn; the Chess Coach API answers a second message with `409`, so our running-turn action is always Stop. | `src/features/chat/composerSendPresentation.ts` |
| `src/features/threads/ComposerErrorNotice.tsx` | An error notice floating just above the composer with a danger circle icon and a dismiss button, on glass on iOS and a solid card elsewhere. Ours adds Retry for a failed turn. | `src/features/chat/ComposerErrorNotice.tsx` |
| `src/features/threads/floating-working-control.tsx` | The floating capsule centred above the composer: 44px tall, fully rounded, 1px border, glass fallback colour, soft shadow; an activity indicator with a 13px medium label; actions separated by a 16px hairline; a round scroll-to-end button with a down chevron that appears beside it when the reader has scrolled up; fade in over 180ms and out over 120ms. | `src/features/chat/WorkingControl.tsx` |
| `src/features/threads/floating-working-status.ts` | The status kinds: working, stopping ("Stopping…"), and connection trouble shown with a red dot and a tap to retry. We use the connection kind for "the coach is unreachable". | `src/features/chat/workingStatus.ts` |
| `src/features/threads/ProposedPlanCard.tsx` | The card style for something the agent produced: 20px radius, 1px border, the card-alt background, 14px padding and 10.5px gaps, a bold 16px title, Markdown body, and a button row. Our puzzle set card uses this shape. | `src/features/chat/PuzzleSetCard.tsx` |
| `src/features/threads/ThreadHeader.tsx` | A native iOS stack header with the thread title, a subtitle for status, and trailing actions. On a wide screen ours shows "ChessBrain", his name and rating, and buttons for the set list and a new chat; on a phone the title is the Chat and Practice control, with the set list on the left and a new chat on the right. | `src/app/index.tsx` (header options) |
| `src/components/ui/Button.tsx` | Tones (primary, secondary, danger, text, contrast), fully rounded, 44px minimum height with 21px sides, a 35px compact size, medium-weight label, dimmed when disabled. | `src/ui/Button.tsx` |
| `src/components/ui/IconButton.tsx` | A 48px target with a 24px icon, in standard, primary, danger and tonal variants. | `src/ui/IconButton.tsx` |
| `src/components/ui/GlassSurface.tsx` | Liquid glass where iOS supports it (`expo-glass-effect`), otherwise a bordered surface in the glass fallback colour; 32px radius; shadow at 8% (light) or 22% (dark) opacity, 28px radius, 14px down. | `src/ui/GlassSurface.tsx` |
| `src/components/ui/EmptyState.tsx` | The plain empty state: a bold 21px title, a muted 16px detail, and the action 17.5px below. Ours puts the profile's suggestions there as chips. | `src/ui/EmptyState.tsx` |
| `src/components/ui/Notice.tsx` | A 14px-radius bordered box with 12.25px by 10.5px padding, an optional 16px icon, a 14px message, and a dismiss cross; the danger tone uses the danger background, border and foreground. | `src/ui/Notice.tsx` |
| `src/components/ui/ErrorBanner.tsx` | The danger-toned notice, used for errors in the puzzle set list. | `src/ui/ErrorBanner.tsx` |

## The workspace: Chat and Practice

The workspace brief asked for a conversation with a working surface beside it, the way T3 Code arranges its chat and side panel.
For this part the reference was a second sparse, shallow clone of `https://github.com/pingdotgg/t3code` at commit `3385430`, with `apps/web` and `apps/mobile`, read on 2026-12-20.

| T3 file | What we took | Our file |
|---|---|---|
| `apps/web/src/hooks/usePreviewPanelInlineSize.ts` | The side panel's widths: at least 360 points, at most 70% of the window, and never so wide that the chat column falls under 360. T3's default is 540 points; ours is 46% of the width, because the board is the panel's whole content. | `src/features/workspace/paneRules.ts` |
| `apps/web/src/hooks/useResizableWidth.ts`, `useResizeDrag.ts` | The drag rule: the width follows the pointer from where the drag started, is clamped to the bounds on every move, and is saved only when the drag ends. | `src/app/index.tsx`, `src/features/workspace/WorkspaceProvider.tsx` |
| `apps/web/src/components/preview/RightPanelResizeHandle.tsx` | A divider that lights up under the pointer and shows the resize cursor on the web. | `src/features/workspace/PaneDivider.tsx` |
| `apps/mobile/src/features/layout/workspace-pane-divider.tsx` | The divider itself: a 44-point touch strip centred on a hairline, a 2-point line in the primary colour while dragging, a pan that starts after 4 points sideways and gives way to a vertical scroll after 24, and 24-point steps for VoiceOver's adjustable actions. | `src/features/workspace/PaneDivider.tsx` |
| `apps/web/src/rightPanelLayout.ts`, `apps/mobile/src/lib/layout.ts` | Wide windows show the panel inline; narrow ones never squeeze it beside the chat. T3 switches at 980 points on the web; ours switches at 768, the narrowest width with room for two 360-point columns and the divider. | `src/features/workspace/paneRules.ts` |
| `apps/mobile/src/features/layout/workspace-inspector-sheet.tsx` | Read for what T3 does on a phone: its inspector becomes a form sheet over the thread, at 60% or 95% of the height. We did not take this, for the reasons below. | (not ported) |
| `apps/mobile/src/components/ui/SegmentedControl.shared.tsx`, `segmentedControlColors.ts` | The segmented control that switches panes on a phone: a fully rounded track with 3 points of padding, a 36-point minimum height, a selection pill that slides in 160 ms, footnote text, bold when selected and medium otherwise; the track is the prominent-action colour at 7% (light) or 10% (dark) over the screen, the selected pill is the secondary colour in light and the prominent action at 32% in dark. T3 uses UIKit's native control on iOS through its own native module; Expo Go cannot load it, so ours is the shared JavaScript version everywhere. The dot after a label is ours. | `src/ui/SegmentedControl.tsx` |
| `apps/mobile/src/features/layout/inspector-panes.ts` | Panes that have been opened stay mounted, so switching keeps their state and scroll position. Both of our panes stay mounted; the hidden one is not drawn. | `src/app/index.tsx` |

### Why the phone shows one pane at a time instead of a sheet

T3's phone app shows its side panel as a sheet over the conversation.
For Chess Coach that would get the order of use backwards: he spends long stretches on the board, solving and trying moves, and the chat is what he glances at.
A sheet would also cover the composer, so asking "what about this?" would mean closing the board first, and on the web a sheet is drawn as a full-screen modal.
So the phone shows one full-height pane at a time, switched with T3's segmented control in the header, which costs no height on a 568-point screen.
A dot on the other pane's label says when the coach put something on the board or wrote in the chat.
The coach's reply to an answer also shows under the board, so a find-the-move needs no switching at all.

## What we swapped to stay inside Expo Go

| T3 uses | Why it cannot be used | What we use |
|---|---|---|
| `react-native-enriched-markdown` (a T3 fork, native, selectable Markdown) | Custom native code, not in Expo Go. | Our own renderer built on the `marked` lexer (pure JavaScript), drawing React Native `Text` and `View`. |
| Uniwind and Tailwind class names, generated theme variants | Needs a Metro plugin and theme generation; not worth the build complexity for two themes. | Plain `StyleSheet` styles and a small theme context that follows the system colour scheme. |
| `@legendapp/list` with `KeyboardAwareLegendList` | The list itself is JavaScript, but the keyboard variant and T3's tuning are built around its custom screens fork. | A `ScrollView` with our own end following, inside `react-native-keyboard-controller`'s chat-friendly keyboard handling (included in Expo Go). |
| `react-native-screens` 5 fork and T3's own V5 stack header | Custom native build. | Expo Router's native stack (`react-native-screens` 4, in Expo Go), which keeps the native header and the back swipe. |
| `react-native-nitro-modules` and Nitro-based modules | Not allowed in Expo Go. | Not needed. |
| `@react-native-masked-view/masked-view` for the shimmer mask | Included in Expo Go, but it has no web implementation, and every screen must work on web. | The same sweep built from narrow Reanimated slices whose opacity follows T3's mask curve, which works on iOS and the web. |
| SF Symbols through `expo-symbols`, Material symbols on Android, custom Tabler icons | `expo-symbols` is in Expo Go but draws nothing on web. | `expo-symbols` on iOS, with matching hand-drawn SVG icons on web and Android. |
| DM Sans and MesloLGS NF fonts | Would need font loading; T3 uses the system font on iOS anyway. | The system font and system monospace. |
| `gt-react-native` translations | Not needed for a single-language app. | Plain English strings. |
| Effect atoms (`@effect/atom-react`) for thread state | Heavy for one chat; T3's state shape is tied to its server protocol. | A reducer over the Chess Coach chat events (`src/features/chat/chatReducer.ts`). |
