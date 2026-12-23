# ChessBrain on desktop

Keep the squares still while the question changes.
The same knight on c3 should stay under the pointer as Alex moves from a review to a conversation or a rematch.
The board is the largest and brightest thing on the screen, on a near-black or near-white ground with one dock beside it.
A move's colour and mark are the same on its square, in the note, in the move list and on the graph.
Keep the rest quiet: three greys, one blue, thin lines, and one main button on a screen.

This page describes what is built and the rules it follows.
[docs/api.md](../../docs/api.md) says where the data comes from, and [t3-port-notes.md](t3-port-notes.md) covers the chat.
[The offline study](desktop-mock.html) is an earlier drawing with an older look, and its names, results and evaluations are made up.

The app is called ChessBrain, and the coach is just “the coach”.
Its mark is a pawn with a round blue head, and the “ai” in the name has the same blue.
`Brand.tsx` draws both as paths, and `public/favicon.svg` is the pawn alone.

## Screens and addresses

The desktop shows from 900 wide, on the web only.
Below that the phone and tablet layout shows, with one line that says to widen the window or zoom out to see game reviews.
`src/app/index.tsx` chooses between them, and `src/features/desktop/route.ts` reads and writes the addresses.

| Screen | Address | Reached from |
| --- | --- | --- |
| Coach | `/` | The rail, and every “Ask” |
| Games | `/?view=games` | The rail |
| Game review | `/?view=review&game={id}&ply={n}` | A game, “Recent games” in the rail, a puzzle's source or the coach's opening moment |
| AI vs AI | `/?view=ai-games&ai={id}&ply={n}` | The rail |
| Play from here | `/?view=play&game={id}&ply={n}` or `/?view=play&fen={fen}` | A review, or the board in Coach |
| Puzzles | `/?view=puzzles` | The rail, and `/sets` opens it too |
| Solve | `/?view=solve&set={id}` | A set, or a review whose puzzles they are |
| Openings | `/?view=openings` | The rail |
| Lesson | `/?view=lesson&lesson={id}` | Openings, or the coach's start |
| Progress | `/?view=progress` | The rail |
| Appearance | `/?view=appearance` | The foot of the rail |

A change of screen adds to the browser's history, and a change of move replaces the entry.
A screen that belongs to another keeps that one marked in the rail, as Solve does with Puzzles.
For a game that is in “Recent games” the game itself is marked instead.
Coach stays mounted behind the other screens, out of reach of the keyboard and screen readers.
When the coach puts something on the board while another screen is open, the rail marks Coach with “New position”, and with “Working” while a reply is on its way.
The foot of the rail has the name, the rapid rating and the switch between the themes.
Above it is whose games these are, when the server has more than one player's: a plain list, which loads the page again for the player chosen.
It says “You” when there is no name, and shows no rating when there is none.

“Search”, or Ctrl K, opens a box with every screen, the games and what can be done on this screen, with the key for each.
`commands.ts` is the one list of what a screen can do: the keys, the tips and the search box all read it.

### Geometry

`geometry.ts` works out the sizes and hands them to `desktop.css` as CSS variables.
The media queries in `desktop.css` change type and spacing at the same widths.

| Web width | Rail | Dock | Dock side inset | Least gap beside the board |
| --- | ---: | ---: | ---: | ---: |
| 900 to 1179 | 56, icons alone | 352 | 16 | 12 |
| 1180 to 1359 | 200 | 384 | 16 | 16 |
| 1360 to 1659 | 232 | 408 | 20 | 20 |
| 1660 and up | 256 | 25% of the width, from 460 to 540 | 24 | 28 |

The rail can be folded to its icons at any width, and stays that way on this computer.
The rail and the dock run the full height, with a thin line between each and the stage.
The rows above and below the board are 52 high.
Below 560 high the page scrolls.
Keep 24 to the left of the board on every board screen for a 20-wide evaluation bar and a gap of 4, and draw the bar only in Review and AI vs AI.
For scale `s` from 0.70 through 1.00, use `cell = floor(min(stage - 2 * gap - 24, height - 104) * s / 8)` and `B = 8 * cell`.
Centre the board and its bar in the stage, on whole pixels.
The board, clocks and bar never shrink to fit an answer or a long move list.

| Viewport | Board x, y and side | Dock x and width |
| --- | --- | --- |
| 960 × 700 | 92, 98, 504 | 608, 352 |
| 1280 × 720 | 252, 52, 616 | 896, 384 |
| 1440 × 900 | 276, 82, 736 | 1032, 408 |
| 1920 × 1080 | 372, 52, 976 | 1440, 480 |

Use those bounds for Coach, Review, AI vs AI, Solve, Lesson, Play and Appearance at 100% board size.
The note and the graph in Review and AI vs AI have a fixed height at each size, so nothing under them moves from one move to the next.
Keep actions in a fixed footer and let the middle scroll.
Only the feed scrolls behind the composer.
Games is one full page, up to 1040 wide.
Puzzles, Openings and Progress are lists on the ground with a dock beside them, and each side scrolls by itself.
A list comes back to where it was left, and any other screen starts at its top.
When the board is narrow, the row above it shows only the lead in captured pieces, so the names have room.

## Colour and type

`palette.ts` holds the colours for both themes and gives each one to `desktop.css` as a CSS variable of the same name.
It also fills the `ThemeColors` of `src/theme/tokens.ts` from them, so the chat and other shared parts follow the desktop's colours.

| Name | Used for | Light | Dark |
| --- | --- | --- | --- |
| ground | Around the board and behind a page | #FDFDFD | #080808 |
| side | The rail and the dock | #F7F7F7 | #0E0E0E |
| surface | A field, a menu, a card, the message box | #FFFFFF | #181818 |
| ink | Titles, moves and names | #202020 | #F2F2F2 |
| second | Running text and the labels of controls | #535353 | #C6C6C6 |
| muted | Details | #696969 | #9B9B9B |
| accent | The main button, with a white label | #265ECB | #3268D4 |
| blue | Focus, the icon of the current place, progress | #245BC5 | #88B3FF |
| field | The edge of a text field | #888888 | #888888 |

Lines, fills and edges are black or white at a low opacity: 10% for a line, 16% for an edge, 5% under the pointer, and 7% in light or 8.5% in dark for what is selected.
Small text on a selected fill takes `second` instead of `muted`.
Blue is for what matters now, so there is one main button at a time and no blue decoration.

What is drawn on the board has the same colours in both themes, because the squares do.
The last move is tinted at 56% with #81BAFF when it has no grade, and with the grade's own light tint when it has one.
The selected square is #A7CAFA, and arrows are #224C90, #16724E for a good move and #BC3044 for a bad one.

### Measured contrast

These are WCAG contrast ratios.

| Pair | Light | Dark |
| --- | ---: | ---: |
| Ink on side | 15.21:1 | 17.24:1 |
| Second on side | 7.18:1 | 11.30:1 |
| Muted on side | 5.12:1 | 6.95:1 |
| Muted on surface | 5.49:1 | 6.39:1 |
| Blue on side | 5.80:1 | 9.14:1 |
| White on accent | 5.92:1 | 5.16:1 |
| Field on surface | 3.54:1 | 5.01:1 |
| Mistake on side | 5.37:1 | 9.94:1 |
| Blunder on side | 5.38:1 | 8.05:1 |

Use field for boundaries required to recognise a control, and a line only where nobody needs to see it.

### Board presets

| Name | Light | Dark | Square pair | #151515 on dark |
| --- | --- | --- | ---: | ---: |
| Harbour | #EBE7DA | #778698 | 3.01:1 | 4.91:1 |
| Clay | #F9E2CD | #AD745E | 3.09:1 | 4.73:1 |
| Heather | #EEE6F5 | #8E7CA7 | 3.09:1 | 4.86:1 |
| Forest | #E4EFDF | #658F84 | 3.05:1 | 5.06:1 |
| Coffee | #F5E7D6 | #A07E66 | 3.05:1 | 4.93:1 |
| Graphite | #E5E8EA | #7E8490 | 3.05:1 | 4.86:1 |

Use the same board in either app theme.
For custom colours the coordinates take whichever of near-black and white reads better on the square.
Warn below 3:1 between squares with “These squares look alike” and offer “Use Harbour”.
Allow the choice and keep the warning visible.

### Type and shapes

Inter is the typeface, with tabular figures everywhere.
Kanit Medium, the face the wordmark is drawn from, is for one thing: the main headline of a page, such as “Win against Alex” or “Recurring mistakes”.
Both are served from `public/fonts/`.

| Size | Weight | Used for |
| --- | ---: | --- |
| 26/32, Kanit | 500 | The main headline of a page |
| 24/30 | 600 | A large figure, such as “7 of 9” |
| 16/22 | 600 | The title in the header of a page or a dock |
| 18/24 | 500 | The title of a note |
| 16/24 | 400 | What the coach, Stockfish or a lesson says |
| 14/20 | 400, or 500 for names and labels | Controls, moves and lists |
| 12/16 | 400 | Details |

Text sits on a grid of 4.
Controls are 32 high with a radius of 8, cards have 12, and the board and the diagrams have square corners.
Only what floats over the page has a shadow: a menu, a tip, the search box, a message and the piece being dragged.

### Pieces, grades and icons

There are two sets of pieces: Classic, the set the phone uses and the default, and Flat, drawn for this app.
Appearance has the choice, and it applies to every board, the taken pieces and the snapshots in the chat.
`npm run pieces` turns the SVG files of both into modules.
`GradeMark.tsx` draws each grade as a disc with a symbol, so none depends on colour alone.

| Grade | Symbol | Expected points the move lost | Light | Dark |
| --- | --- | --- | --- | --- |
| Brilliant | !! | Under 0.02, and see “Game review” | #137288 | #68D6EF |
| Best | Two ticks | The engine's move, checked first | #16724E | #67CFA3 |
| Excellent | ! | Under 0.02 | #16724E | #67CFA3 |
| Good | ✓ | Under 0.05 | #535353 | #C6C6C6 |
| Book | An open book | An opening the book knows | #695491 | #BAA4E2 |
| Inaccuracy | ?! | Under 0.10 | #945601 | #ECB65F |
| Mistake | ? | Under 0.20 | #A54C1A | #FFA474 |
| Blunder | ?? | 0.20 or more | #BC3044 | #FF8189 |
| Missed mate | A king | See below | #BC3044 | #FF8189 |
| Allowed mate | A king on its side | See below | #BC3044 | #FF8189 |

A move that misses or allows a forced mate can still cost few expected points in a game that is already decided.
It then shows as “Missed mate” or “Allowed mate” instead of a good grade, and the report counts it under the grade of its points.

`icons.ts` holds the icons, which are paths copied from Lucide, 16 wide.
A button with an icon alone has a name for screen readers and a tip with its key.

## Board and motion

`DeskBoard.tsx` draws every board that can be played on, and `Diagram` in `Catalog.tsx` draws the small ones.
From back to front:

1. The 64 squares, with the player's colour at the bottom until the board is flipped.
2. The tint of the last move, with a dark edge where it went, then the coach's highlights and the selected square.
3. A red glow behind a king in check, with the word “Check” beside whose turn it is.
4. The coordinates, inside the outer squares.
5. The pieces, then the ring of a hint.
6. A dot on each legal empty square and a ring on each legal capture.
7. The arrows, which show only on the position they belong to, and in an L for a knight.
8. The keyboard's focus and the square under a dragged piece, then the piece being dragged, then the choice of piece for a promotion.

A right click marks a square and a right drag draws an arrow, and doing it again takes it away.
A move that starts from the keyboard puts the focus on the square the piece went to.
Puzzle answers are never drawn or named before the puzzle allows it, in hidden text either.

| Event | Motion |
| --- | --- |
| A move by tap or by stepping | The piece slides for 160 ms, both pieces together when castling |
| A piece dragged and dropped | No second slide, or straight back when the move is not legal |
| A jump of more than one move, or a flip | The new position at once |
| The evaluation bar | 160 ms |
| Hover fills | 100 ms |
| A menu, a tip or the search box | Fades in over 200 ms, and a second tip shows at once |
| A wrong answer | The board shakes once |

With reduced motion set, everything changes at once and nothing shakes.

Nothing that can be pressed moves when content arrives.
Every screen draws its board, headings and controls at their final size first, with grey bars where text will be.
Data that is out of date stays on screen until the new data is here.
A row of buttons that takes the place of another ignores presses for its first 300 ms, so a double click presses only one of them.

## Words

Times are in Perth time.
Stockfish and fixed rules in the engine work out every label, win chance and comment, and the app adds no chess claim of its own.
A failure says what happened and offers “Try again”, and an empty screen has one line and one button.
Three failures of a message to the coach say what to do as well: Claude is not signed in, ChessBrain is not answering, and another reply is still running.
`turnError.ts` has the words, and the phone uses them too.
A message that belongs to no place on the screen shows for 4.5 seconds at the foot of the dock, or of the page on Games.

“Ask” and “Ask the coach” work the same on every screen.
They open Coach with the position on its board and a question in the composer, to be sent or changed.
A button that is itself the question, such as “Why not O-O?”, sends it at once.
It waits in the composer only while the coach is still answering.
A question that a button wrote gives way to the next one.
Words the player typed are never replaced: the button says “Send or clear your draft in Coach first.” and stays where it is.

## Coach

Before the first message, Coach opens on a moment worth a second look, with that position on the board.

- It looks for the first blunder of the player's in the last three analysed games, newest first, and shows the position before it.
- With no blunder there, it takes the move that the newest game turned on.
- The dock says what was played and what that did to the win chance, asks what the player would play, ends with “Try your move on the board.” and never names the better move.
- “View game review” goes to that move in the review.
  It is an outline until the question is answered, because the answer belongs on the board, and the main button after that.
- A move on that board goes to Stockfish, and the dock says “Checking your move” and then what it found: the grade, the move, its score and one sentence.
- After the best move it also says what the move from the game had cost, in the review's own words.
- Under the verdict are “View game review”, “Try again” and “Show the best move”, and a move after that is free play.
- “Or carry on with” has the mistake that costs the most, with “Practise”, and the newest lesson with lines left to drill.
- “Or ask” has the suggestions from the profile, and pressing one sends it.

The rows above and below the board then name the two players of that game.
A conversation, a puzzle or a position the player put there is never replaced, and “Clear board” empties the board until the next new chat or visit.
When nothing is analysed yet, the dock says so and the main button is “Check for new games”.
When another screen brought a question along, it says “Ready to ask” and what the question is about, and leaves it to the player.

Above any other free board stands “Your board”, or “Position on your board” once it does not start from the first move.
For a position from the coach it is the event's caption, and for a line also where it starts from.
Beside them are “Play on”, which opens Play from the position shown, and “Clear board”.
“Play on” is left out while the coach is waiting for an answer.
A band above the conversation holds what the board has to say: a line's note, the verdict on an answer, or the way back to a puzzle set.

An answer is never read beside the wrong board.
A question with a new subject has a line over it, such as “About puzzle 3 of 10, Forks”.
When the board has moved on from what the last answer was about, the band says so, names it and offers “Put it back”.
`subject.ts` works out both.

The feed, the composer and the way a reply streams are the phone's own.
The desktop changes only their look, through the colours in `ThemeColors` and through rules on their test ids in `desktop.css`.
The coach's words are plain text on the dock, and the player's are in a rounded fill on the right.
The message box is one card: the words, a menu with what can be asked about, what goes along with the message, and “Send” or “Stop the coach”.
A line from the coach is a card with its moves, and pressing one shows it on the board.
A line plays by itself up to the move its answer is about, the event's `point`, and stops there with “3 more moves in this line” and “Step on”.

## Games

The newest analysed game leads the page: the position it turned on, the result as the headline, the sentence on its turning point, how it ended, the accuracy of both sides and “Review this game”.
Under it are the other games by day, each day with its count of the wins, losses and draws listed under it.
The day of the leading game reads “Other games yesterday”, so the count is not taken for the whole day's.
A row has the result, the opponent over the opening's family, up to two kinds of mistake over the story of the game, and both accuracies.
The story is left out where it only repeats the result, such as “Won after a real fight”, and takes the first line when the game has no kind of mistake.
The square beside the opponent is the colour they had.
The rail has the five newest games on every screen.
The story comes from the engine side, and the kinds of mistake are the ones that happened most in that game.
The whole row opens the review, and coming back puts the focus and the page where they were.

“All”, “Wins”, “Losses” and “Draws” filter the page, the leading game too.
A game that is not analysed reads “Not analysed yet” with “Analyse”.
Then the row shows “Queued” or the step the engine is on, with a bar once the number of moves is known, or the reason it failed and “Try again”.
A job goes on across screens and is found again after a reload.
“Check for new games” shows how far it has got in a band above the filters.
“Show more” adds 25 games.

## Game review

The review goes through a game one move at a time: one note about the move on the board and one large “Next”.

- It opens on a report: what decided the game, the accuracy, and the count of each kind of move for both sides.
- The board shows the position after the move, with the move's mark on the corner of its square.
- The note names the move, its grade and its score, then says one sentence that `engine/src/chess_coach/commentary.py` works out.
- “Next” goes to the next move worth stopping at: the player's inaccuracies and worse, the opponent's mistakes and blunders, brilliant moves, a mate the player missed or allowed, and the last move.
- The arrows, the move list and the graph reach every move, and only the moves worth a look have a mark in the list.
- “Show” plays out what Stockfish expects next, and “Best” plays out its better line from before the move.
- “Best” writes the line in the note with the move on the board underlined, and under it one sentence on what the best move does, when the engine has one.
- The note says what kind of move was better and names it only after “Best” is pressed.
- “Retry” is there on every stop of the player's own that is not Best, Book or Brilliant.
  It puts back the position from before the move, and Stockfish judges what the player tries.
  A try is searched on its own, so it can score a little above the best move.
  The note then says “As good as the best move.” and both show the best move's score.
- “Play on” starts a game against Stockfish from the board.
- “Ask” takes the move to the coach.
- After the last move the main button opens the puzzles made from the game's mistakes, or goes back to the games when there are none.
- A game that is not analysed yet shows its players and the start position, with one button that starts the analysis.

The note and the graph have a fixed height at each window size, so nothing under them moves from one move to the next.
The note is 144 high, which holds four lines of text, and a line with its comment under it.
Only the note of the report grows with its text.

A brilliant move leaves at least two pawns' worth to be taken, costs less than 0.02 expected points, and is neither a capture nor played in a game already won.

The graph and the bar are from White's side, with White light on dark.
Both show White's win chance by the formula the engine's sentences use, so “7%” in the text is 7% of the bar and of the graph.
The bar keeps 1% for the losing side until there is a mate, and the graph keeps its line 4% off the top and the bottom.
The graph is dark in both themes, so its dots have a dark ring in the dark theme and a white one in the light.
It has a dot at each of the player's own inaccuracies, mistakes and blunders, in the colours of the table, so the dots and the counts agree.
A missed or allowed mate counts and is coloured under the grade of its points.
A larger dot with an upright line is the move on the board.
Hovering the graph shows the move, its score and its grade there without changing the board, and each dot has the move and the grade as its name.
Both clocks are the recorded ones after the move on the board.

## AI vs AI

The name says that two models play each other, because “AI games” reads as a game against the computer.
One stored game between two models at a time, from `GET /api/ai-games`, opened at the move that decided it.
The player's own review tools are left out, because it is nobody's game here.

- The rows above and below the board name the models, with the accuracy of each.
- The dock has what the model said about the move, in quotation marks and under the model's name, then a line, then “Stockfish” with its grade, score and sentence.
  The two never share a paragraph, because one is a claim and the other a check.
- “Play” steps through the game, and the speed is 0.5, 1, 1.5 or 2 times.
  Any step by hand pauses it, and it starts over from the last move.
- The graph has a dot at both sides' mistakes, and “Turning point” goes back to the move that decided the game.
- Times are in whole seconds.
- The foot has the result, and says once that one game does not show which model is stronger.
- With more than one game stored, “Stored games” lists them by names, date, result and length.
- With none it says “No games yet” and what will show here.

## Puzzles

Title “Puzzle sets”, with the newest set large and the eight before it under it, then “Show all {n}”.
Each has a diagram of the position its first puzzle opens on, from `first_fen` and `orientation`, turned to the player's side.
A set without them gets an empty board of the same size.
The diagrams in the list are 16% of its width, from 104 to 136, so that four sets fit on a screen 1080 high, and the newest set's stays large.
Show the title, when it was made, how many puzzles it has and where they are from, and how far the player has got, so that two sets on the same mistake can be told apart.
The number of puzzles is left out when the numbers in the set's own words already add up to it.
The button says “Start”, “Resume” or “Play again”, and the whole row of an older set does the same.
While loading, empty boards and grey bars hold the places of the sets.
Use “No puzzle sets yet”, or “Couldn’t load your sets” with “Try again”.

“Make a set” in the dock has “Work on”, “From”, “Puzzles” and “Difficulty”.
“Work on” lists the player's own mistakes first, with how often each happened, then tactics and endings, then other mistakes.
Until the player chooses, it is on the mistake that costs the most.
“From” is “Both”, “My games” or “Library”, and there are 5, 10 or 15 puzzles.
“Difficulty” is off when the puzzles come from the player's games.
“Make the set” opens the new set, and says so when fewer puzzles fitted.
“Ask the coach to choose” writes the request into the composer and sends nothing.

Solve uses the same sized board, with the puzzle's source and rating above it.
The dock shows the set's title and “{current} of {total}”, with “All sets” or “Back to the review” over them.
Under them is one block that says what to do now, beside a king of the side to move: “Black to move” and “After 8.c3, find one of the 3 best moves.”
The same block says “Watch the last move” during the lead-in, then the hint, or “Try again” with the move that was wrong and the task once more.
It keeps its height, so the buttons under it stay in place.
“Hint”, “Solution” and “Ask the coach” are together under it, and “Skip” is in the footer with the count of mistakes and hints.
A puzzle played from the opponent's side says so before the first move, above the board and in the dock: “You are playing Black, your opponent in that game.”
“In this set” has a row for each puzzle, with where it is from and how it went, and a done puzzle can be opened again.
Below a height of 811 a numbered tile stands for each row, underlined once its puzzle is done and coloured by how it went.
“Hint” marks the source and announces its square, “Solution” plays the verified line and “Skip” records a skip.
“Ask the coach” takes the puzzle to the chat, and a wrong try can be asked about with “Why not {move}?”, which sends “Why is {move} not good here?”.
Asking is never help.
Only “Hint” counts as a hint, and “solution shown” counts when “Solution” is pressed or a line from the coach plays a move still to be found.
On completion use “Solved first try”, “Solved”, “Not solved” or “Skipped” with counts, explanation and “Next puzzle” or “See how you did”.
Keep “See what {move} runs into”, “Back to the position” and “Ask the coach” when applicable.
When the line stops, the move, its grade and the review's sentence on what it cost show under the button.
The summary splits first try, with help, failed, skipped and earlier attempts and offers “Tell the coach” and “Play it again”.
Hold the board while loading, then show “Couldn’t load this set” with “Try again”, or “This set is no longer available” with “All sets”.
A result that cannot be sent waits and goes later, even when the browser will not store it.
Two tabs on the same set keep each other's results.

## Openings and lessons

Title “Openings”, with one lesson large: the newest with a line still to drill, or else the newest.
Its diagram is the last position that all its lines share, with the move that reached it, and beside it are the title, two sentences of the introduction and “Start lesson” or “Continue lesson”.
The list of lessons has no position in its answer, so only this one is fetched whole and the others are rows without a diagram.
Under them are two rows of four diagrams, and pressing one fills in the name and the side.
“The openings you meet most” are counted by family and side from the last 100 rapid games, with “won 5 of 9” under each and the draws and losses in its tooltip.
An opening met once is no habit, and Chess.com's catch-all names, such as “King's Pawn Opening”, are left out.
“Or choose another” has four more that suit a club player, the ones without a lesson first.
When the games do not fill the first row, “Choose an opening” has eight of these.
Both rows fit without scrolling at 1440 by 900 and 1920 by 1080.
“Learn an opening” in the dock asks “Which opening do you want to learn?”, with “As White” or “As Black” under the name.
“Ask the coach” writes the question to the composer and sends nothing.

A lesson has the usual board, with its title and the line above it.
The dock shows the note for the move on the board, the line's moves in the columns of Review's list with a dot beside the ones that have a note, “About this opening” folded behind the app's own chevron, and the other lines with how each drill went.
A lesson opens on the line with the move the player has left out in two or more games.
“Next note” steps to the next move with something to say, and “Play from memory” starts the drill.
In a drill the dock counts the player's moves, says whose turn it is and has a quiet empty cell for every move of the line still to come, so the list keeps its height.
The note names a move the lesson does not play, and after a second wrong try an arrow shows the right one.
“Show the move” does the same at once and counts as a slip, and “Back to lesson” returns to where the player was.
“Ask the coach” in the lesson asks about the move on the board, and in a drill about the wrong move just tried.
At the end it lists each slip with the move the line plays, and the main button goes to the next line.

## Play from here

Keep the starting position fixed and store the new game separately.
Title “Play from here”, with “Back to review” or “Back to the coach”, then “Play as {colour}”.
From a review, name the move that was played in the game.
Offer “Stockfish strength” with “Beginner”, “Gentle”, “Balanced” and “Full”, start on “Gentle”, and say that these are steps and not ratings.
“Start playing” locks the choice and starts a game without a clock.
Show “Your move” or “Stockfish is thinking…”, the moves so far, “Take back” and “Finish here”.
Take back removes the player's move and any reply, and is off before the first move.
Every move and take back says how many moves the player's board has.
When the game has moved on in another tab, the board catches up and the dock says so.
After a lost reply the game is read again before anything else is played.
On failure leave the player's move on the board and show “Stockfish didn’t reply” with “Try again” and “Take back”.
Left and right look back through the moves without changing the game.
A game that cannot be read again after a reload shows “Couldn’t load your game” with “Try again”, and a new one starts only when the old one is gone.
Nothing is written to the original game.

Detect the end from the chess rules, including draws.
Use “Checkmate, you won”, “Checkmate, Stockfish won”, “Stalemate”, “Draw” or “Stopped here”.
Then show “Your win chance” as bars where the player started, where they finished and, from a review, in the real game by the same move.
When there is nothing to compare it says “No comparable evaluation.”
A different result against a weaker opponent is never evidence of improvement, and the note under the bars says so.
The main button is “Ask the coach”, with “Take back” or “Keep playing” and “Play it again” beside it.

## Progress

Title “Progress”, with the date of the last game counted.
“Recurring mistakes” gives each its share of the winning chances given away as a large figure, then its name, what it means, how often it happened in how many games, and “Practise”.
One line under the heading says what they rest on: “Early estimate from 9 games. Aim for 20.” below the number of games needed, and “From 24 games, the most costly first.” from there on.
“Practise” makes a set of ten on that mistake and opens it.
Order by share, show six and offer the rest.
On the same line are “Analyse {n} more” and about how long that takes, so it is in sight at 1280 by 720; at 960 they go under it.
It starts the shortest refresh that reaches the number needed, or adds as many again after that.
While a refresh runs a band under the line shows how far it has got, as on Games.
For no games show “No analysed games yet”, and for none with a mistake “No recurring mistakes”.
Hold the rows while loading, keep the last answer on failure and show “Couldn’t update your progress.” with “Try again”.

“Goals” in the dock has the clock goal as “{met} of {eligible}”, the goals set with the coach, the three questions before every move, what the coach will check next time and “Review a game”.
Count only 10 + 0 games with a recorded clock after the player's twentieth move, and say that shorter games are left out.
Under it, “How your games went” counts the stories of the games.
“Is it changing?” shows how many of the 20 games needed are analysed, with no claim below that.
From 20 on it shows the count in the last 20 and says it is waiting for a second group.
With two groups it shows both counts and “The difference could be chance.”

## Appearance

Use “Board preview” on the left with a fixed legal position that has nothing to do with the live board.
Show the preset's name or “Custom”, “Select a piece to preview its moves.” and “Flip the board”.
A tried move is never made, and the line under the board says so.
The dock has “Theme”, “Pieces”, “Board colours” as a three-column group of two-square samples, a field for each square colour, three switches and “Board size”.
A choice of a few is always a tray with the chosen one raised, the samples too, and what is on or filled is in the accent.
The sample of a square's colour opens the colour picker and stands inside the field with its code.
Keep custom colours as six-digit hex with visible values.
Invalid text keeps the last valid preview and shows “Enter six hex digits” under the field.

Use system theme until the first explicit choice, Harbour, all three marks on and 100% size by default.
The theme in the rail and in this panel is the same choice.
Scale from 70% to 100% in 5-point steps and show the percentage while moving.
A smaller board stays centred and leaves the dock fixed.
“Restore defaults” keeps the theme.
Apply changes at once to all desktop boards and snapshots, except the marks that puzzle rules hide.
Keep the settings on this computer under `chess-coach.desktop-appearance.v1`, and check every stored field.
Use “Changes apply until you close this tab.” if saving fails.

## Keyboard and screen readers

The first stops of the Tab key are “Skip to board” and “Skip to panel”, or “Skip to the content” on a list page.
A change of screen puts the focus on the new title, with the outline when a key did it, except where a question goes to the composer.
When the control that had the focus is replaced, the focus goes to what took its place, to the board for a new position, or back to the row that was opened.
A button that has nothing left to do, such as “Forward one move” at the last move, turns grey and keeps the focus.
A question sent from a button and “New chat” put the focus in the composer.
In the search the text box is the only stop, the arrow keys move through what was found and Escape closes it.
The outline is 2 pixels in blue, and near-black with a white edge on the board.
Lists of moves, the choices and the board's squares each take one stop, and the arrow keys move inside them.

| Where | Keys | What they do |
| --- | --- | --- |
| Everywhere | Ctrl K | Search the screens, the games and what this screen can do |
| Everywhere | T, Ctrl B | Change the theme, fold the rail |
| Every board | F | Flip the board |
| Composer | Enter, Shift+Enter | Send, or start a new line |
| Review | Left, Right, Home, End | Go through the moves, or through the line being shown |
| Review | N, S, B, R, A | Next, show, best, retry, ask |
| AI vs AI | Space, N | Play or pause, go to the turning point |
| AI vs AI | Left, Right, Home, End | Go through the moves |
| Review | Escape | Leave the line, or the other try |
| Move list in Review | Arrow keys, Home, End | Go to a move, up and down by one row |
| Graph | Left, Right, Home, End | Go to a move, with its score read out |
| Coach, Solve, Lesson and Play | Left, Right, Home, End | Look back and forward |
| Board | Arrow keys | Move from square to square |
| Board | Enter or Space | Pick up a piece, put it down or leave it |
| Board | Escape | Leave the piece |
| Promotion | Left, Right, Enter, Escape | Choose a piece, or take the move back |
| A group of choices | Arrow keys | Choose |

The letter keys do nothing while the player types.
Squares are named by what is on them, such as “c3, white knight”.
A new turn, a verdict and a finished analysis are announced once, and an error is announced as an alert.
The words of a reply are not announced one by one.
At 200% zoom the layout follows the narrower window, and a low window scrolls.
