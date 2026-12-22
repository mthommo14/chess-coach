# C2-D2 Chess Coach on desktop

Keep the squares still while the question changes.
The same knight on c3 should stay under the pointer as Alex moves from a review to a conversation or a rematch.
The board is the largest and brightest thing on the screen, on a plain blue wall with one dock beside it.
A move's colour and mark are the same on its square, in the coach's note, in the move list and on the graph.
Keep the rest quiet: flat surfaces, plain lists, no borders where a gap does the job, and words rather than icons on buttons.

The app is called C2-D2 Chess Coach on the desktop and in the browser's title.
Its mark is the two white pawns that start on c2 and d2, side by side, one solid and one cut out.
`Brand.tsx` draws the mark and the name as paths, and `public/favicon.svg` is the same pair.

[The offline study](desktop-mock.html) is an earlier drawing with an older look and other names for some things.
It is kept for the flow from a review to a rematch: choose **Review game**, then **Play from here**, **Start playing**, c3 and d5.
Its names, results, clocks and evaluations are illustrative, and it does not run Stockfish or save anything.
The timing, focus, error and data rules below describe the build.

## What informed the design

| Reference | Keep | Leave out |
| --- | --- | --- |
| [Chess.com board](https://support.chess.com/en/articles/8614003-how-do-i-manage-my-live-chess-settings) and [appearance](https://support.chess.com/en/articles/8594320-how-do-i-change-my-background-board-and-pieces) | A narrow left rail, players at opposite edges and a board large enough to read across a desk | Social links, account prompts, textures, branded green, art and sounds |
| [Game review](https://www.chess.com/news/view/game-review-design-update) | A graph beside the game, move quality and a clear next action | A second start screen, animated coach portrait, badges on top of pieces and a guessed performance rating |
| [Puzzles](https://support.chess.com/en/articles/8608686-how-do-puzzles-work-on-chess-com) | A fixed board, side to move, optional help and immediate feedback | Speed scoring, streak pressure and a rating for personal puzzles |
| [Analysis board](https://support.chess.com/en/articles/8583825-how-do-i-use-the-analysis-board) | Evaluation on the left of the board, paired notation and stepping | Permanent engine lines, opening explorer and position editor competing for the same space |
| [Lichess analysis](https://lichess.org/analysis) and [graph example](https://lichess.org/forum/general-chess-discussion/how-to-train-endgames) | A zero line, a precise cursor and the connection between arrows and notation | Multiple simultaneous variations, overlapping arrows and a chart below the fold |
| [T3 Code desktop](https://github.com/pingdotgg/t3code#readme), [composer](https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md) and [our port](t3-port-notes.md) | One reading column, right-aligned questions, unboxed answers, collapsible work and a fixed composer | Model menus, command approvals, code controls, queueing and T3 branding |

## Shell and routes

Keep the existing local web origin and relative API requests.
Use a desktop branch in `src/app/index.tsx` inside the existing provider tree in `_layout.tsx`.
Hide the stack header on this branch and keep the route state in web history.
Use query parameters below as proposed UI locations, with no changes to the HTTP contract.

| Destination | Location | Entry and return |
| --- | --- | --- |
| Coach | `/` | Default, with shared Practice board and chat |
| Games | `/?view=games` | Newest first, restore filter, scroll and originating row on return |
| Game review | `/?view=review&game={id}&ply={n}` | Games or a linked position, with Games current in the rail |
| Play from here | `/?view=play&game={id}&ply={n}` | Review only, keep Games current and return to the chosen ply |
| Puzzles | `/sets` | Desktop branch of the existing route with list and request form |
| Solve | `/?view=solve&set={id}` | Puzzles stays current, return to All sets or the initiating review |
| Progress | `/?view=progress` | Mistakes, evidence, goals and next check |
| Appearance | `/?view=appearance` | Live preview on an isolated board with a return through browser Back |

Push a history entry on a screen change and replace it on a ply change.
Use the four rail actions in order, “Coach”, “Games”, “Puzzles” and “Progress”.
Anchor “Appearance”, “Light theme” or “Dark theme” and the profile at the foot.
Show the name and “{rating} rapid” only when available from configured data.
Use “You” when there is no display name and omit a missing rating.
Keep review, rematch and preview cursors local to their screens.
Keep Chat and Practice mounted while navigating, pause hidden playback timers and exclude hidden panes from focus and accessibility.
A background board event updates Practice and marks Coach with “New position” while a review stays on its selected move.
Restore draft, selection, scroll position and the active puzzle when the viewport changes.

### Geometry

All dimensions are CSS pixels at 100% zoom.
Native and web below 900 keep the current component tree, tokens, header, gestures, rows, shortcuts, persisted widths and chat behaviour.
Below 768 that means the existing single pane and switch with dots.
From 768 through 899 it means chat left, draggable divider and Practice right.
On narrowing a desktop-only route show the existing workspace or set list, retaining the desktop return location in memory.
Desktop settings must never write the old divider.
A browser window narrowed below 900 keeps the light or dark theme picked in Appearance.

`geometry.ts` works out the sizes and hands them to `desktop.css` as `--rail`, `--bar`, `--dock`, `--pad` and `--strip`.
The media queries in `desktop.css` change type and spacing at the same widths.

| Web width | Rail | Dock | Dock side inset | Row above and below the board | Least gap beside the board |
| --- | --- | ---: | ---: | ---: | ---: |
| 900 to 1179 | Across the top, 56 high | 352 | 16 | 50 | 12 |
| 1180 to 1359 | 144 wide | 396 | 18 | 54 | 16 |
| 1360 to 1659 | 160 wide | 444 | 24 | 60 | 20 |
| 1660 and up | 192 wide | 30% of the width, from 510 to 624 | 36 | 64 | 30 |

The dock runs the full height at the right edge and the stage takes what is left, with no gap or border between them.
Below 560 high the page scrolls.
Keep 24 to the left of the board on every board screen for a 20-wide evaluation bar and a gap of 4, and draw the bar only in Review.
For scale `s` from 0.70 through 1.00, use `cell = floor(min(stage - 2 * gap - 24, height - 2 * row) * s / 8)` and `B = 8 * cell`.
Centre the board and its bar in the stage, on whole pixels.
The board, clocks and bar never shrink to fit an answer or a long move list.

| Viewport | Board x, y and side | Review bar x | Dock x and width | Dock heading | Graph y | Move list y |
| --- | --- | ---: | --- | ---: | ---: | ---: |
| 960 × 700 | 44, 106, 544 | 20 | 608, 352 | 58 | 271 | 334 |
| 1280 × 720 | 222, 56, 608 | 198 | 884, 396 | 58 | 215 | 278 |
| 1440 × 900 | 206, 66, 768 | 182 | 996, 444 | 80 | 267 | 388 |
| 1920 × 1080 | 304, 64, 952 | 280 | 1344, 576 | 80 | 275 | 428 |

Use those bounds for Coach, Review, Solve, Lesson, Play and Appearance at 100% board size.
Rail rows are 48 high, the page on screen has bold ink and two small squares at the edge, and across the top it is underlined instead.
Up to 810 high the dock heading, graph, note and buttons take their shorter sizes.
The note and the graph in Review have a fixed height at each size, so nothing under them moves from one move to the next.
Keep actions in a fixed footer and let the middle scroll.
Only the feed scrolls behind the composer.
List pages scroll in the area right of the rail, up to 1420 wide with 40 at the sides, or 24 below 1360.
Their heading is 112 high.

## Colour and type

`palette.ts` holds the colours for both themes and gives each one to `desktop.css` as a CSS variable of the same name.
It also fills the `ThemeColors` of `src/theme/tokens.ts` from them, so the chat and other shared parts follow the desktop's colours.

| Name | Used for | Light | Dark |
| --- | --- | --- | --- |
| wall | Around the board and under the rail | #CCDEEA | #173A55 |
| panel | The dock and tables | #F8FBFD | #112B40 |
| ink | Text | #102739 | #F3F7FA |
| muted | Secondary text | #375368 | #B9CAD8 |
| action | Links, focus and the selected choice | #185587 | #A7D5FF |
| main, inverse | The main button and its label | #101D2A, #FFFCF1 | #FFFCF1, #101D2A |
| note | Behind the coach's words | #C4DCEA | #244964 |
| wash | A quiet control | #E1EDF6 | #203F58 |
| current | The current move | #D6E2EB | #28445D |
| field | The edge of a control | #607A8F | #819DB4 |
| line | A divider or an empty track | #C2D6E3 | #38566D |
| on | The symbol on a grade's disc | #FFFFFF | #102739 |
| good-wash, bad-wash, warn-wash | Behind a message | #DDE9E7, #F0E5EB, #EBEBE4 | #254A52, #3C3F54, #3A4949 |

What is drawn on the board has the same colours in both themes, because the squares do.
The pieces are ivory #FFFCF1 and ebony #101D2A.
The last move is tinted with #75C0FF when it has no grade and with its grade's colour when it has one.
The selected square is #B7DAFA, and arrows are #104E79, #146543 for a good move and #A72246 for a bad one.

### Measured contrast

For each sRGB channel divided by 255, use `c/12.92` through 0.04045 and `((c+0.055)/1.055)^2.4` above it.
Compute luminance as `0.2126R + 0.7152G + 0.0722B` and contrast as `(lighter + 0.05)/(darker + 0.05)`.
These are calculated opaque ratios rounded to two decimals.

| Pair | Light | Dark |
| --- | ---: | ---: |
| Ink on wall | 11.09:1 | 11.00:1 |
| Ink on panel | 14.74:1 | 13.51:1 |
| Ink on note | 10.77:1 | 8.81:1 |
| Muted on wall | 5.85:1 | 7.05:1 |
| Muted on panel | 7.77:1 | 8.66:1 |
| Action on wall | 5.66:1 | 7.67:1 |
| Action on panel | 7.52:1 | 9.43:1 |
| Inverse on main | 16.61:1 | 16.61:1 |
| Field on wall | 3.25:1 | 4.18:1 |
| Field on panel | 4.32:1 | 5.14:1 |
| Mistake on note | 4.94:1 | 5.21:1 |
| Blunder on note | 4.99:1 | 4.72:1 |

Use field for boundaries required to recognise a control, and line only where nobody needs to see it.
Use the two-colour ring specified below for overlays on unpredictable squares.

### Board presets

| Name | Light | Dark | Square pair | #08131E on dark |
| --- | --- | --- | ---: | ---: |
| Harbour | #F2E8D3 | #6B879C | 3.10:1 | 4.96:1 |
| Clay | #F9E2CD | #AD745E | 3.09:1 | 4.84:1 |
| Heather | #EEE6F5 | #8E7CA7 | 3.09:1 | 4.98:1 |
| Forest | #E4EFDF | #658F84 | 3.05:1 | 5.18:1 |
| Coffee | #F5E7D6 | #A07E66 | 3.05:1 | 5.05:1 |
| Graphite | #E5E8EA | #7E8490 | 3.05:1 | 4.98:1 |

Use the same board in either app theme.
For custom colours the coordinates take whichever of near-black and white reads better on the square.
A coordinate on a tinted square gets a small patch of the square's own colour behind it.
Warn below 3:1 between squares with “These squares look alike” and offer “Use Harbour”.
Allow the choice and keep the warning visible.

### Type and shapes

Source Serif 4 is for titles and Source Sans 3 for everything else, both served from `public/fonts/`.
Use tabular figures everywhere.
Titles are 26/32 at weight 650, with 40/46 for a list page and for the result of a set.
Body text and moves are 18/24, buttons and smaller text 16/22, and details 14/19.
In narrow windows moves and footer buttons go down to 16 and 14.
Use 450 for prose, 600 to 650 for labels and moves and 700 for the main button.
Use system monospace only for technical notation such as FEN.
The board, the dock, tables and step tiles have square corners.
Controls have a radius of 5, and the coach's note has 14 on three corners with the fourth pointing at the mark.
Nothing has a shadow except the piece being dragged and what floats over the page.

### Pieces, grades and icons

There are two sets of pieces: Flat, drawn for this app and the default, and Classic, the set the phone uses.
Appearance has the choice, and it applies to every board, the taken pieces and the snapshots in the chat.
`npm run pieces` turns the SVG files of both into modules.
`GradeMark.tsx` draws the eight grades as a disc with a symbol, so none depends on colour alone.
The icons in `ui.tsx` are only for the board's controls, closing and a chosen swatch, and are drawn in one weight.
Buttons with a label have no icon.

## Board drawing and motion

Use the existing `Board`, piece tracking and orientation helpers for every position.
The following changes are desktop props with the current defaults everywhere else.
Let C equal one cell and place each cell at integer multiples of C from the board origin.
Centre the pieces in a square of side `round(0.92C)`.
Use this paint order from back to front.

1. Draw the 64 opaque squares, with a1 dark and the player's colour at the bottom by default.
2. Tint the last move's origin and destination, then event highlights, then the selected square.
   Mark the origin with a small dark square at its centre and the destination with a 2-pixel dark edge.
3. Draw a radial check mark behind the king from boardCheck at the centre to transparent at 0.5C and add the word “Check” beside the turn.
4. Paint coordinates at 700 weight, 14 pixels.
   Put ranks 3 from the left and top, files 3 from the bottom and right, on the outside row and column only.
   Reverse both on flip and hide both on still snapshots.
5. Draw the pieces, then a hint ring of radius 0.43C with a stroke of max(2, 0.08C).
6. Show legal empty destinations as centred dots of diameter 0.19C and captures as rings of radius 0.425C with stroke max(3, round(0.055C)).
   Add a 2-pixel ivory edge and keep the piece inside a capture legible.
   Include castling, en passant and all promotions from the same legal move generator as input.
7. Draw event arrows above pieces, ignoring pointer events, only on the event's starting ply.
   For straight moves, start at centre, stop 0.12C short of the target centre, use a round 0.17C shaft and a triangle 0.42C long and 0.60C wide.
   For a knight, travel the longer axis first with a round elbow, starting 0.45C from the source centre, with the head 0.50C long ending 0.12C short.
   Paint a 1-pixel white edge under each arrow and give a text equivalent such as “Knight from c3 to d5”.
   Draw only validated event arrows and never give away an answer on a fresh puzzle.
8. Put keyboard focus and the drop target above these marks, then the floating piece, then promotion.
   For focus use a 3-pixel ebony outline inside the square, edged in ivory.
   Show a dashed inset on a legal drop target and a solid one on selection.
   The promotion dialog covers the board with backdrop and a centred card of radius 16, padding 8 and gaps 4.
   Offer queen, knight, rook and bishop in that order, each `floor(min(1.25C, (B - 48)/4))` square with a 90% glyph.
   Focus “Promote to queen” first, trap focus and commit the full UCI only after choice.
   Escape or outside click cancels and returns to the source.

### Timing

Use ease-out cubic `1 - (1-t)^3` unless specified.
Never animate layout widths or glyph sizes while a move is in flight.

| Event | Motion and interruption |
| --- | --- |
| Tap or step | Move a tracked piece 220 ms with ease-out cubic, move both castling pieces together and fade a captured piece out in 90 ms |
| Drag | Show grab on movable pieces, lift after 8 pixels, switch to grabbing, fade source to 30% and scale the ghost from 1 to 1.18 over 90 ms |
| Pointer movement | Track the pointer centre per frame without easing, even outside the board |
| Drop | Commit a legal drop immediately with no second slide, or return an invalid drop in 120 ms and announce “Illegal move” |
| Last move | Crossfade both tints over 110 ms from move start, clearing stale hints and arrows immediately |
| Check or wrong answer | Fade in check over 100 ms, or move the board 3 pixels left, 3 right and back over three 55 ms quadratic ease-in-out steps with visible text |
| Flip or non-adjacent seek | Reproject the position immediately without spinning the board or flying pieces across unrelated positions |
| Evaluation | Interpolate bar fill over 160 ms, with the text and the graph cursor changing immediately and the trace fixed |
| Continuous scrubbing | Follow the nearest ply once per frame without easing, cancelling old tweens and ignoring stale responses |
| Dock change | Keep board, dock bounds, header and footer slots, fade only the new contents in over 140 ms with no horizontal slide |
| Buttons and menus | Hover fill in 120 ms, immediate press and focus, promotion opacity in 150 ms |
| Chat | Keep existing 220 ms fresh-row entrance, 200 ms tool fade, 180 ms working control entrance and 120 ms exit |
| Streaming | Append deltas in order at most once per frame, without reanimating previous text or delaying words for effect |
| Practice | Retain 700 ms lead-in, 450 ms reply, 700 ms per revealed move, 800 ms replay and 1000 ms coach line steps |

When reduced motion is set use zero-duration changes, a stationary drag glyph at 1×, static activity text and no shimmer, shake or smooth scroll.
Keep reading pauses between puzzle moves and allow stepping a line manually.
Keep the same board, header and footer dimensions from the first paint.
Read stored appearance before revealing the shell and use an opaque placeholder in the final bounds until hydration.
Reserve the graph, player names, tabular clocks, move rows, thumbnail sizes and status line as soon as the screen opens.
Keep old data visible during refresh with a small “Updating…” in the reserved action area.
Use stable IDs, reserve the scrollbar gutter and anchor the first visible row by ID and pixel offset during changes above it.
Ignore a result whose game, ply, set or rematch generation no longer matches.

## Interaction contract and copy

The following shared states apply to every control in the screen notes.
A read-only value has no hover, pressed or disabled affordance.
A synchronous toggle or navigation button inherits loading, empty and error content from its destination.
Use the quoted labels verbatim and replace braces with data.
Format stored UTC times in Perth time and include the full date and AWST in accessible names.

| Component | Rest, hover and activation | Focus and disabled | Pending, empty and failure |
| --- | --- | --- | --- |
| Rail, navigation and back links | Muted label, light fill on hover, bold ink with two small squares or an underline on the current page | Focus ring, current page announced | Rail stays usable, profile reserves two lines, show “You” offline |
| Button, icon and text link | `primary` 52 high and filled, `secondary` 46 with an edge, `plain` words only, `link` in the action colour, fill on hover | Shared ring, disabled at 60% opacity, no hover or event, visible reason alongside | Keep width and label, add a spinner, re-enable on failure and show Retry nearby |
| Filter, segmented control and radio | 3 track padding, 32 option, card fill and bold selected option, hover border | Arrow keys select within group, expose selected value, skip unavailable options | Keep selection during refresh, retain options after failure |
| List row, move, moment and snapshot | Subtle fill or a field edge on hover, one primary action per row, selected move has accent wash and current marker | Focus the action, allow keyboard activation and expose full truncated text | Keep height for loading rows, preserve useful stale rows on failure and show an inline notice |
| Text, select and colour fields | 1-pixel field edge, stronger on hover, persistent label, 12 side inset | Ring on field, read-only text selectable, announce invalid reason | Preserve entered value on error, disable only actions depending on invalid input |
| Switch, swatch and slider | 42 × 24 switch inside 44 target, moving thumb, 2-pixel selected swatch edge, labelled percentage | Space toggles, arrow keys move slider, group announces selection | Show defaults if no saved choice, keep current preview on a save failure |
| Board and toolbar | Use board rules above and existing tap or drag, inactive cursor on review | One tab stop, disable impossible stepping, moves and reset independently | Blank grid at final size until ready, “Position unavailable” with “Try again” on invalid input |
| Graph, bar, clock and meter | Hover graph for the exact ply, dashed guide and score, click to select, other values read-only | Focus graph as slider, report value as text, skip unavailable points | Reserve dimensions, “No evaluation” or “Clock unavailable” for missing data, no fabricated zero |
| Tool disclosure and working control | Summary expands on click, chevron turns, fixed-height label, show failed calls separately | Space or Enter toggles, expose expanded state, stopped tools stay readable | Shimmer only during work, omit absent tools, show failed summary and “Retry” on a failed turn |
| Notice, empty state and dialog | Inline title, detail and one recovery action, no hover on message text | Announce once, focus dialog heading, restore initiating focus on dismiss | Keep the primary action in place during retry, replace error only after success |

### Coach

Use “Coach” and “New chat” in the dock header.
Above a free board show “Your board” and “White to move” or “Black to move”.
When a game is linked show its opening, time control and “Review game”.
Otherwise use the event caption and omit the game link.
Below the board keep turn, current SAN and “Reset the board”, “Back one move”, “Forward one move” and “Flip the board”.
Keep puzzle prompts, line notes, answer feedback and “Back to {set}, {n} of {total}” reachable in the dock when relevant.
In a find-move prompt reserve the top context row for the instruction.
Never evaluate a hidden puzzle answer in the UI.

Reuse the actual chat feed, end-follow logic, Markdown, user fold, working control and composer.
Start with “What should we work on?” and the profile suggestions.
Show “Can’t reach the coach” with “Check that Chess Coach is running on this computer” and “Try again” on desktop.
Disable New chat while empty or running.
Keep 16 feed side padding, 12 top padding and 85% maximum question width.
Fold long questions at 176 pixels when at least 352 high, using “Show full message” and “Show less”.
Keep “A position”, “A line, {n} moves” and “Find the move” beside a 104-square snapshot, 88 on short screens.
Reopen the exact stored BoardEvent on activation.
Group adjacent calls in 28-high rows and preserve event order across text, tools and cards.
Show the puzzle title, “{n} puzzles”, rationale and “Start”, “Continue · {next} of {total}” or “Play again”.
At 780 high or below place the action beside short card text and wrap it below if necessary.

Keep “Ask the coach” as the placeholder and “Message the coach” as the input name.
Use 12 side gutters, 18 bottom, 44 to 113 editor height and a 30 circle in a 44 target.
Disable “Send” on blank input and enforce the existing 4000 character limit.
Swap it for “Stop the coach” during work with the existing 700 ms guard.
Keep “Working for {elapsed}”, “Stopping…” and the jump button above the composer.
Stop following when over 4 pixels from the end, show the jump control beyond 24 and resume only at the end or on send.
Preserve partial text on failure and use the current “Retry” and dismiss actions.
Retry sends the original BoardState, including the position shown on that turn.
Keep the existing conflict, session loss, reconnect, interruption and automatic answer handling.

### Games

Title “Games”, subtitle “Recent rapid games · Perth time”, filters “All”, “Wins”, “Losses”, “Draws”.
Use a single table with 42 header height, minimum 90 rows, 20 side padding and 14 gaps.
Allocate tracks `1.15fr 0.78fr 1.4fr 2fr 0.76fr 108px`.
Use “Opponent” with date, “Result” with “Win”, “Loss” or “Draw” and player's colour, “Opening” with time control, “Verdict” with tags, “Accuracy” with one decimal and a final “Review” or “Analyse” action.
Show the full verdict on one line when it fits and expose it on focus when clipped.
Use “Unknown opening” and “Unavailable” when the record lacks a value.

Ask the backend for one deterministic verdict, evidence ply and tags.
Proposed priority is missed forced mate, lost decisive advantage, clock loss, terminal result, then “{result} in {n} moves”.
For “Missed mate on move {n}” require a forced mate before the player's move and none afterwards.
For “Winning, then lost it on move {n}” require a loss and the first player move that drops from at least 80% to at most 50% player win chance.
Use the stored engine win chance and result, with ties settled by earliest ply.
Example tags are “Missed mate”, “Blunder”, “Time” and “Repetition”, only with evidence.
Never ask chat to invent a verdict or calculate an average from missing moves.

An untouched row reads “Awaiting analysis”, “Pending” and “Analyse”.
On activation disable duplicate submission, then show “Queued”, “Analysing · {done} of {total}” and a thin progress bar in the verdict slot.
Show “Analysing…” without a percentage if total is unknown.
Keep the job alive across views, restore outstanding jobs on reload and announce “Analysis ready · {opponent}” without navigating.
Replace the same row in place with “Review”.
On failure show “Analysis failed” and “Try again”, retaining the game.
For first load use six reserved rows, then “No games yet” with “Refresh games” or “No games match” with “Show all”.
Use “Couldn’t load your games” with “Try again” for a failed read.

### Game review

Show “Game review”, “All games”, players, result, opening and time control.
The part of this section on key moments and on the buttons under the list was replaced: see “The review, move by move” below.
Enter at the position before the first key player decision, or at the start when none exists.
A supplied legal ply overrides the default.
Ply zero is the start and ply n shows the position after n half-moves.
Use that single cursor for FEN, highlights, clocks, graph, selected move, explanation and all three actions.
A hover preview never changes that cursor.
Show both recorded clocks after the selected ply, using the last known value for the side that did not move.
Show “{SAN} · {seconds}s spent” only with recorded elapsed time or a valid clock difference including increment.
Show “{player} · {time} used in {moves} moves” with complete timing data.
Use “Clock unavailable” when the record cannot support the calculation.

Use White's perspective for both “Evaluation · White” and the graph, with signed pawns to two decimals or “+M{n}” and “-M{n}” for known mate distances.
Show “White mates” or “Black mates” if the distance is unknown.
For the bar use ivory against ebony with white height `clamp(6, 50 + 5 * pawns, 94)%`, using the respective limit for mate.
White is at the bottom unless the board is flipped.
Keep the score upright inside the longer segment, with one decimal below ten pawns and none above, and repeat the exact value in the coach's note.
Plot x as ply divided by total plies and y as `50% - 39.77% * clamp(-10, pawns, 10) / 10`.
Reserve extrema for mates and keep gaps for unknown evaluations.
Fill White's share of the graph in ivory on ebony, with a dashed line at zero.
Put a dot at each brilliant move, inaccuracy, mistake and blunder, and a larger one with an upright line at the move on the board.
Use “Start”, middle move number and final move number on the axis where the graph is tall enough.
Hovering the graph shows the move and score at that point without changing the board.

Use “Key moments” for up to three decisions ranked by player loss, breaking ties by earliest ply and displaying in time order.
Pair a mistake with its preceding position so the player can try it again.
Select the moment to seek and show one sentence from verified data.
Use “No key moments found” without suppressing ordinary moves.
“Moves” uses a 30 number gutter, equal White and Black columns, 32 minimum cells and a 2 gap.
Show SAN on the left and both symbol and word on the right.
Keep selected SAN in view and centre only when stepping outside the visible rows.
Treat all labels as engine data under the house rules.

| Label | Symbol | Mover's expected points lost | Light | Dark |
| --- | --- | --- | --- | --- |
| Brilliant | !! | See “The review, move by move” | #00657A | #68DAF0 |
| Best | Two ticks | Engine move, checked first | #146543 | #81D9A3 |
| Excellent | ! | Below 0.02 | #24675B | #8CCFBD |
| Good | ✓ | 0.02 to below 0.05 | #425D61 | #BCCFCC |
| Book | An open book | An opening the book knows | #5E537C | #CDBDF6 |
| Inaccuracy | ?! | 0.05 to below 0.10 | #795800 | #F3D474 |
| Mistake | ? | 0.10 to below 0.20 | #9D3715 | #FFAC8C |
| Blunder | ?? | 0.20 or more | #A72246 | #FF99B1 |

Keep “Ask the coach about this” full width, with “Play from here” and “Practise this” below.
Ask opens Coach with an editable “What should I look for after {move}?” or “What should I look for at the start?”.
Load the selected position as a fresh free Practice start, with the shown FEN as start and current FEN, empty history and no fabricated event ID.
Attach context through the existing send path and preserve any suspended puzzle.
Never relabel historical opponent moves as the player's actions.
If a draft exists show “Send or clear your draft in Coach first” with “Open Coach”.
For Play require a nonterminal position from this game with the player to move.
Otherwise say “Choose a position with {colour} to move” and offer “Previous decision”.
For Practise require an engine-verified puzzle matching the game and exact position.
Say “No puzzle for this position” and offer “Nearest puzzle” when one exists.
While loading show the reserved board and list, then “Review unavailable” with “Try again” or “All games” when the game has gone.

### Puzzles

Use “Puzzles” with “Pick up a set or ask for one from your games.”
Show “Puzzle sets” newest first and “Make a set” alongside.
Reuse the current summary and progress rules, including local replay counts.
Each row shows title, rationale, “Not started”, “{done} of {total} done, {first} first try” or “Done, {first} of {total} first try” and “Start”, “Continue” or “Play again”.
Show three placeholder rows while loading.
Use “No puzzle sets yet” with “Make a set” focusing the form.
Keep “Couldn’t load your sets” and “Try again”, with the last list visible if present.

Label the form “Focus”, “Source” and “Puzzles”.
Offer known themes such as “Mate in one”, “Hanging pieces” and “Knight forks”, plus available profile clusters.
Offer “My games”, “Library” and “Both”, and 3, 5 or 10 puzzles.
Default to the leading cluster or “Mate in one”, “My games” and 3.
“Ask the coach” goes to the composer with “Make a set of {count} puzzles on {focus} from {source}.”
Use “my games”, “the library” or “my games and the library” in that sentence.
Add “Check the request in Coach before you send it.”
Protect an existing draft as in Review and leave a running turn alone.
Use the returned set title and actual count from the puzzle_set event.
If no set arrives, retain the explanation and offer “Change request” back to the form.

Solve uses the same sized board, with the puzzle's source and rating above it.
The dock shows the set's title, “{current} of {total}”, “All sets” or “Back to the review”, and a numbered tile for each puzzle.
A tile is underlined once its puzzle is done and coloured by how it went, and a done puzzle can be opened again.
Below them are a king of the side to move, the existing `puzzlePrompt` and the coach's note.
The note says “Watch the last move” during the lead-in and “After {move}” when it is the player's turn.
“Hint” marks the source and announces its square, “Solution” plays the verified line and “Skip” records a skip.
Keep the phase rules from `PuzzleTools`.
Return wrong tries immediately and retain the current feedback and attempt history.
After a wrong try the note says “Try again” and names the move, and “Why not {move}?” sends that question to the coach.
“Ask the coach” opens the chat without sending anything.
Alternate tactic replies through the existing state machine and accept its mating alternatives.
For safe moves use the provided acceptable list.
Never display the played move, explanation, solution, evaluation or theme hint early.
On completion use “Solved first try”, “Solved”, “Not solved” or “Skipped” with counts, explanation and “Next puzzle” or “See how you did”.
Keep “See what {move} runs into”, “Back to the position” and “Ask the coach” when applicable.
The summary splits first try, with help, failed, skipped and earlier attempts and offers “Tell the coach” and “Play it again”.
Reuse the queue for failed attempt posts.
Show “Loading set…”, “Couldn’t load this set” with “Try again”, or “This set is no longer available” with “All sets”.
Keep result and progress on reload and restart a half-solved position as today.

### Play from here

Keep the starting game, cursor and FEN immutable and store the branch separately.
Title “Play from here”, link “Back to review”, source “{player} vs {opponent} · After {move}”, then “Play as {colour}”.
Offer “Stockfish strength” with “Gentle”, “Balanced” and “Full”, default Balanced.
Propose engine skill levels 3, 10 and 20 for these choices subject to backend support.
These choices govern the opponent only.
Keep review analysis at the project's full depth and show no estimated opponent rating.
“Start playing” locks the choice, restores the exact rights and turn from the FEN and starts an untimed game.
Keep historical clocks off the playing surface.
Show “Your move” or “Stockfish is thinking…” with “Your line” and “No moves yet” until the first SAN.
While thinking lock the pieces and allow “Take back”.
It cancels a pending request, removes the player's move and any reply, then restores the preceding player decision.
Disable it before the first move.
Discard late replies by branch generation and validate every reply against the current position.
On failure leave the player move visible and show “Stockfish didn’t reply” with “Try again” and “Take back”.
Return to review without writing a result to the original game.

Detect terminal states from chess rules including draws.
Offer “Finish practice” for an unfinished line and describe it as “Stopped here”.
Use “Checkmate · You won”, “Checkmate · Stockfish won”, “Stalemate” or “Draw · {reason}” for terminal outcomes.
Show “Your line” and “In the game” with first different SAN, result and complete move sequences available to step through.
Compare engine scores only at an equal number of plies from the branch and from the same perspective.
When unavailable write “No comparable evaluation”.
A different result against a weaker opponent is never evidence of improvement.
Offer “Try again”, “Take back” and “Back to review”.
The offline example allows the recorded line or the immediate mate and stops at the last recorded position if the player follows it.
Production continues until a terminal position or an explicit finish.

### Progress

Use one page with two ruled columns and no score tiles.
Title “Progress”, subtitle “{n} analysed rapid games · Through {date}”.
Use a consistent time class, analysis coverage and date range throughout.
“Recurring mistakes” shows cluster title, “{events} mistakes in {games} of {sample} games” and a bar of distinct affected games divided by the sample.
Order by share of expected loss and allow overlap between clusters.
For zero games show “No analysed games yet” and “Open Games”.
For games without matching errors show “No recurring mistakes found in these games”.
Reserve rows during fetch, retain the last dated sample on failure and show “Couldn’t update progress” with “Try again”.

Under “Trend · Games with {mistake}” show **“Not enough games yet”** and “{n} of 20 games analysed.” below 20 eligible games.
Show no delta, direction, slope or change claim.
At 20 through 39 show the current 20 and “Waiting for a second group of 20 games”.
At 40 or more compare two disjoint consecutive groups of 20 using the same mistake definition.
Show counts such as “7 of 20 games” and “Previous 20 games · 9 of 20” with “The difference could be chance.”
If definitions changed, withhold the comparison.
The 12 and 40 switches in the study demonstrate the two states and are sample controls only.

“Goals” shows “Keep 6:00 at move 20” and “{met} of {eligible} eligible 10 + 0 games”.
Count games with a recorded clock after the player's twentieth move and at least 360 seconds remaining as met.
Exclude missing clocks and shorter games from the denominator and state exclusions in the detail.
With no eligible games show “No move 20 clocks yet”.
Use “Check before you move” with separate lines for “What changed?”, “What checks and captures do you have?” and “Is the destination safe?”.
Use “Simplify when ahead” as an instruction with no guessed completion rate.
Under “What the coach will check next time” use the leading cluster's advice and one measurable clock check.
For example, “In your next review, look for captures you missed while ahead.”
Add “Check how much time you had at move 20.”
“Review a game” opens Games.
Keep it a review prompt with no promise of a scheduled task.

### Appearance

Use “Board preview” on the left with a fixed legal position independent of live Practice.
Show the preset name or “Custom”, “Select a piece to preview legal moves.” and “Flip the board”.
Change preview selection without committing a move.
Use the eight by eight board for context even when only the theme changes.
“Appearance” contains “App theme” with “Light” and “Dark”, “Board colours” with a three-column radio grid, “Light squares” and “Dark squares” with colour inputs, then “Coordinates”, “Move highlights”, “Legal-move dots”, “Board size” and “Pieces”.
Use a 36-high, two-row checker sample per preset, a persistent name and a 2-pixel selected edge plus check.
Keep custom colours as six-digit hex with visible values.
Invalid text keeps the last valid preview and shows “Enter six hex digits” under the field.
Show “Pieces” with “Flat” and “Classic”.

Use system theme until the first explicit choice, Harbour, all three switches on and 100% size by default.
Theme in the rail and in this panel writes the same choice.
Scale from 70% to 100% in 5-point steps and show the percentage while moving.
A smaller board stays centred and leaves the dock fixed.
At the minimum stage height keep the toolbar in one row by collapsing current SAN to accessible text before hiding any action.
“Reset” restores board defaults while preserving app theme.
Apply changes immediately to all desktop boards and snapshots, excluding marks hidden by puzzle rules.
Persist versioned local data under `chess-coach.desktop-appearance.v1` on release or after 250 ms idle using the existing storage helper.
Validate every stored field, fall back by field and never overwrite before hydration.
Use “Changes apply until you close this tab” if local saving fails.

## Keyboard and assistive technology

Provide “Skip to board” and “Skip to panel” before navigation, with “Skip to content” on list pages.
Use named navigation, main, board and complementary regions and one logical page heading.
Keep visual and focus order aligned.
On a route change focus the title except for explicit composer handoffs.
Restore focus when closing, stepping or returning to a row.
Use a visible 2-pixel focus outline with a 2-pixel gap in the focus colour.
Do not remove focus when an icon changes to a spinner.
Give every icon-only action an accessible name and matching tooltip.
Only expose a tooltip after focus or 400 ms hover, and dismiss it with Escape.
Use a minimum 32 × 32 pointer target and 44 × 44 for touch, including invisible padding where needed.

| Context | Keys | Effect |
| --- | --- | --- |
| Everywhere | Tab, Shift+Tab | Move between groups with no keyboard trap outside dialogs |
| Coach | / | Focus “Message the coach” |
| Composer | Enter, Shift+Enter | Send when available, or add a line |
| Board navigation outside the square grid | Left, Right | Previous or next legal history ply |
| Review or graph | Home, End | First or final position |
| Review while a line is shown | Left, Right, Home, End, Escape | Step through the line, or leave it |
| Review during another try | Escape | Back to the move that was played |
| Review graph | Left, Right | Move one ply and announce move, score and label |
| Focused board grid | Arrow keys | Move focus by one visible cell without wrapping, respecting orientation |
| Focused board grid | Enter or Space | Select source, choose destination or deselect source |
| Promotion | Left, Right, Enter | Move between pieces and choose the focused one |
| Switches and radio groups | Space, arrow keys | Toggle or choose within the focused group |
| Any temporary layer | Escape | Close the top layer, cancel a drag or clear selection |

Scope character shortcuts to the focused workspace with an option to turn them off.
Do not intercept text editing, composition, browser modifiers, select menus or range keys.
Attach one history listener only while its surface is visible.
Use roving focus on squares with names like “c3, white knight, selected” and “d5, legal destination”.
Expose the same moves through keyboard and click as drag.
Use real table semantics for games, a text alternative for every graph point in the move list and persistent symbols plus words for labels.
Announce turn changes and final feedback politely once, errors once as alerts and analysis progress at start, quarter marks and completion.
Keep streaming tokens outside live regions and announce “Reply ready” once.
Provide text for arrows, check, captured pieces, last move, checkmate and colour to play even when visual marks are off.
Never reveal puzzle answers through hidden accessible text.
Support browser zoom by reflowing at CSS breakpoints without disabling text scaling.
Keep every function available to keyboard users without timed keystrokes.

## Build order and dependencies

1. Ship a working Coach slice at 900 and above.
   Add `DesktopShell`, `Rail`, `BoardStage` and `CoachDock` with pure geometry tests.
   Branch only at the existing route and reuse `ThemeProvider`, `WorkspaceProvider`, `ChatProvider` and `PracticeProvider`.
   Extract `TopBlock`, `BoardBar`, `Details` and the timer hooks from `PracticePane` for reuse, keeping its 560 cap and existing divider below desktop.
   Reuse `ChatPane`, `ChatFeed`, `Composer`, `WorkingControl`, `AssistantMessage`, `ToolRow`, `PuzzleSetCard` and `BoardSnapshot`.
   Give the dock its own surface including the composer fade.
   The first acceptance path is a message, streamed tools, a position, a legal move, a follow-up containing that exact board, Stop, Retry and reload.
2. Add `DesktopAppearanceProvider`, `AppearancePanel` and desktop-only `Board` presentation props, keyboard grid and optional knight arrow elbow.
   Reuse `geometry.ts`, `pieces.ts`, `pieceSvgs.ts`, `AppText`, `Button`, `IconButton`, `Icon`, `SegmentedControl`, `Notice`, `EmptyState` and `ErrorBanner`.
   Extend the existing web SVG icon vocabulary with original paths and keep iOS names intact.
3. Adapt `sets.tsx` for `SetList` and `SetRequest`, then add `SolveDock` using `PuzzleParts`, `setSummaries`, `setProgress`, `puzzleMachine` and `attemptQueue`.
   Exercise creation through chat, wrong answers, reveal, replay, resume and interrupted posting.
4. Add `GamesTable`, `AnalysisJob`, `ReviewDock`, `EvaluationBar`, `EvaluationGraph`, `MoveList` and `Moments` against real game data.
   Test initial, middle and final ply, black orientation, a missing clock, failed job recovery and handing the selected position to Coach.
5. Add `PlayDock` with isolated branch state and a backend Stockfish opponent.
   Verify take back during thinking, stale replies, terminal results and comparisons.
6. Add `ProgressReport` with shared sample definitions and check 0, 19, 20, 39 and 40 games.
   Recheck board alignment at the three target viewports, both themes, keyboard-only use, zoom, reduced motion and the existing 320 × 568 and 390 × 844 phone paths.

No new package or native module is needed for this design.
Use existing chess.js rules, React Native Web, SVG, gestures, animation, storage and the existing backend engine.
Keep any browser-only inputs behind a web boundary.
For external state keep the existing direct `useSyncExternalStore` return convention.

[The current contract](../../docs/api.md) supports profile clusters, suggestions, chat events, interruption, sets and attempts.
The profile gives aggregate counts and lacks per-window observations.
Games, analysis jobs with durable progress, replay positions, recorded clocks, a game-to-puzzle lookup, opponent replies, comparison scores and historical progress windows need backend support.
A display name and game links on coach events also need a verified source.
Use the free-board handoff until the contract provides richer game context.
Keep unavailable actions out of the working slice and never ship the mock's sample statistics, hard-coded replies, timed job or strength choices as live results.
Agree on payloads, error cases and job ownership with the backend and change the contract alongside implementation.
This design changes no endpoint.

## What was built differently

The working app follows this design, with these differences.

- Openings is a sixth destination: lessons built from the opening book and the player's games, each with drills on the board.
- Play has four Stockfish strengths: Beginner, Gentle (the default), Balanced and Full.
- Puzzles can be made directly by theme, rating and number, without asking the coach.
- Review was rebuilt around one move at a time, see below.
- Play and Review show the captured pieces.
- The desktop layout starts at 900 pixels instead of 1280, with the rail across the top below 1180.
- After an outside critique: a finished puzzle shows its result in place of the prompt, and the evaluation of a hovered move floats under the graph while the header keeps the move on the board.
- A lesson opens on the line with the move the player has left out in two or more games, and its first button steps to the next note.
- A step of the coach's that failed on the way shows only when the list of steps is opened.

### The review, move by move

The owner asked for the flow of a phone game review: one coach, one sentence about the move on the board, one large **Next**.
The colours, the marks and the pieces are this project's own.

- The review opens on a report: accuracy and the count of each kind of move for both sides.
- The board shows the position after the move, with the mark of the move on the corner of its square.
- The coach's bubble names the move, its mark and its score, then says one sentence worked out by fixed rules in `engine/src/chess_coach/commentary.py`.
- **Next** goes to the next move worth stopping at: the player's inaccuracies and worse, the opponent's mistakes and blunders, brilliant moves, a mate the player missed or allowed, and the last move.
- The arrows, the move list and the graph still reach every move, and only the moves worth a look have a mark in the list.
- **Show** plays out what Stockfish expects next, and **Best** plays out its better line from before the move.
  The line is written in the note with the move on the board underlined, and the arrow keys and buttons step through it.
- The bubble says what kind of move was better and never names it: the player sees it only by pressing **Best**.
- **Retry** puts the position from before the move on the board, and Stockfish judges the move the player tries there.
  The note then names the new move with its own grade, and the player can try again, see the best move or go back.
- **Play on** starts a game against Stockfish from the board.
- After the last move the main button opens the puzzles made from the game's mistakes, or goes back to the games when there are none.
- A game that is not analysed yet shows its players and the start position, with one button that starts the analysis.
- A brilliant move leaves at least two pawns' worth to be taken, costs less than 0.02 expected points, and is neither a capture nor played in a game already won.
