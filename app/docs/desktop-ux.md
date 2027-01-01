# The web workspace

This is the design of what a browser shows, at every width.
The code is in `src/features/desktop/`, plain DOM with its own stylesheets under `.cc`.
Where the code and this page disagree, one of them has a mistake.

## Five decisions

1. **One table, with the board on it.** The scoresheet and the coach's sheet lie beside the board, where the player wants them, and the board makes the best of the room that is left.
2. **The board is the coloured thing.** Each thread has a wood, and its boards are made of it. Nothing around the board has a colour like it.
3. **The coach is a conversation with one text box**, and that box is on every screen, the library included.
4. **A move is a thing you can press**, wherever it is written, and it is written with little pieces as in a chess book.
5. **No lines round things**: a thing is told from what it lies on by its colour and its shadow.

## What lies on the table

| Thing | What it is | Code |
|---|---|---|
| The board | With its front edge, which has the letters | `board/Stage.tsx`, `board/Edge.tsx` |
| The chances | A bar beside the board, as high as its squares: how likely each side is to win, with the switch of the engine under it | `board/Chances.tsx` |
| The scoresheet | The yellow copy: the two sides, the moves between them, Stockfish, and how the game went | `coach/Scoresheet.tsx` |
| The coach's sheet | White paper: the talk and the text box | `coach/Coach.tsx` |
| The rail | The boards of the thread and the threads used last, hanging from the far edge | `shell/Rail.tsx`, `shell/boards/` |
| The pill | The one bar, under the board: the menu, the board's buttons with the move between them, and at its end the one thing to do next. The menu, the search and every page grow out of it | `shell/Pill.tsx`, `shell/fold/` |
| The list | Every thread and the places of the library | `shell/Side.tsx` |
| The leaf | A page of the library, over the two sheets | `shell/Leaf.tsx` |

- The scoresheet and the coach's sheet are carried by their heads, to the other side of the board or over and under each other.
  Everything else makes room while the sheet is still in the hand.
- Their edges are pulled, with the pointer or with the arrow keys, and a double press gives the best size for the window again.
  The edge stays under the hand and the board gives way by whole squares: whether the two sheets fit beside each other is said by the window, and never by a pull.
  The edge of the board across from the hand stands still for that, and the one at the hand goes a row of squares at a time.
  At the left of the board the sheet has a whole number of rows more or less when it is let go, so its edge goes up to 4 from the hand then, up to 8 with two boards, and up to a row less a pixel from the most or the least that it can have (`rowsNear` in `shell/table/moving.ts`).
  An edge that is pulled sends no other sheet away: it stops where a board would have less than 400, or where another sheet would have no place any more.
- Without the scoresheet the two sides stand at the board, with what they took and their clocks: in a column beside it where there is room, so that the board stays as large as it was, and over and under it elsewhere.
- One that is pushed over the edge of the window, pulled very narrow, or put away with its button leaves a tongue there, and a press on that brings it back, or a hand that pulls it in.
  As long as a hand has it, it comes back with a hand that turns round.
- Where one of two sheets that lie over each other goes or comes, the other one becomes higher or lower little by little while everything else finds its place, and the one that goes leaves as it lay there (`grows` in `geometry.ts`, `wayFrom` in `shell/table/way.ts`).
  A sheet has its new width at once, because its lines are wrapped anew for it.
  When a low scoresheet has moved the rows of moves to keep the one on the board in sight, they go back once there is room (`coach/MoveRows.tsx`).
- A sheet that gets no narrower goes on with the hand: it keeps that width and goes over the edge of the window, or under the list where that lies between, and everything else comes into its room by the same measure (`pushed` in `shell/table/moving.ts`).
  Let go before 62% of its least width it comes back, and after that it goes; the line under the hand is there only as long as it would come back.
  A hand that pulls it in by its tongue sees the same the other way round.
  On a page of the library the board goes along with the page there and has its new size when the hand lets go, because the words beside it are only laid out then.
  Where another sheet would come or go for that, or the scoresheet would cross the board, the edge waits for the hand to come to that point, and then everything goes at once: with the scoresheet over the talk, for example, as at 1280 by 800.
- For a set of puzzles the scoresheet has their list over the moves: the number, the rating, and a tick, a cross, a thumb up for one that ended with another good move, or "Skipped".
  A press opens one again, and those after the one where the player is now cannot be opened yet.
  Who has picked one of the set on the page of puzzles can open them all here too.
  The moves of the puzzle stand right under the list, which does not move while one is solved.
  A puzzle from the player's own game has that game before it, from its first move, so that they can see how the position came about (`store/soFar.ts`).
  To step back through it is no try and no mistake, and "Back to the puzzle" leads to the question again.
  What came after the question in the game is not there.
  Over and under the moves are the two sides with what they took, and beside the count "Queens are off" where that is so, because nobody has seen how it went (`board/sides.ts`).
  A phone has only the moves and those words, because the board would be smaller for the names.
  For a lesson it has the parts, with how far along each is.
  At its head is the name of the set or the lesson, on two lines where it is narrow, and for a game it says "Scoresheet".
- How everything lies is kept in the browser (`shell/table/kept.ts`), and is the same for every thread.
- What was put away stays away: nothing brings a sheet back but the player, or a press on "Ask".
- Where there is no room for the list and both sheets beside a board of 400, the one that was opened last has its place, and what has none is only out of sight until there is room.

`geometry.ts` works out one plan for everything, from the size of the window and what a hand has moved.
Every thing registers itself with `ref={thing('talk')}` and is brought to its place by `shell/table/`, which alone writes a `transform`.
Only a sheet that becomes higher or lower is laid out on its way.
Nothing else gives a thing on the table a place: another part asks for a change of the plan.
While a hand pulls, the same plan is worked out for each frame without React, which hears of it when the hand lets go.
The board is only stretched until then, and is drawn for its new size at the end (`data-pulls` in `stage.css`).
While the window itself is pulled, each step reads its size and nothing else, because every other question makes the browser lay the page out once more in between (`shell/viewport.ts`).
What the glass and the keyboard keep is asked two frames after the last step, and at once where they keep something already, where the window is turned and where the page scrolls.

## The boards that hang at the edge

Only the front edge of a hanging board is seen, 27 high, with its name and a dot when something is to be seen or done there: a move of the player's, a new answer, a live game, or words that were not sent.
The boards of the open thread hang first, and then the other threads, the one used last first, each with its other boards looking out from behind the one that comes forward.
The one board of a thread has the name of the thread on its edge, and names of their own come with the second one.
`shell/boards/edge.ts` works out where they hang, and `store/hanging.ts` what they are.

- As many threads hang there as have room.
  More boards of one thread than have room beside each other hang one over the other like tiles, and always leave room for two threads.
  A thread that nothing has happened in leaves nothing there.
- A board comes down 160 ms after a pointer rests on it, and from the second one on at once, with the position as it is now, the whole of a long name, what it is about and what waits.
  What hangs under the pointer after a press was not looked for, and stays up until the pointer moves.
- A press takes it to the table in 320 ms from where it is seen, and the board before it goes back to its own place under it (`shell/boards/forward.ts`).
- A hand moves them along the edge, and so does Shift with an arrow key.
  A thread stays where it was hung until it is used again (`Thread.hangs`).
- A right press, or a finger that stays, opens the menu of a board or a thread.
  A board of a page has no menu, so it comes down under a finger that stays and goes up again with it.
  A middle press closes a board of the thread, and puts another thread away from the edge without deleting it: it is still among all the boards, and hangs there again when it is used.
  Both can be undone.
- The "+" after the last one is for something new, and a dot on "All boards" says that something waits which has no room at the edge.
- On a phone two are in sight and a finger pulls the rest along, up to twelve threads.

### All the boards, one step back

B, "All boards" at the end of the edge, the menu, or two fingers that come together on the board: the board becomes smaller and goes to its place among all the boards of all threads.
Two fingers have it between them on the way, and let go before it is clearly smaller it goes back to the table, as it does with Escape (`shell/boards/usePinch.ts`).
Over all the boards, two that go apart bring forward the one between them.
Those that hang at the edge come down from there, and all of them go back the same way.
`shell/boards/all.ts` works out where each lies, and `shell/boards/AllBoards.tsx` draws them.

- The open thread is at the head with its boards large, as long as the threads used last are in sight beside them and under them.
  The others follow in the order they hang in, on the same columns, and the boards of a thread stay together.
  One that was put away from the edge is here too, after those.
- The name of a thread stands over its boards with what it is about under it, so that all names of a row are on one line.
  A long name over one board takes that second line too.
- The name of a board is on its lip.
  The one board of a thread has none, and its lip is empty until something waits there.
- A press brings a board forward from where it is seen, with its thread.
- The arrow keys go from one to the next as they lie, Enter opens, F2 names, and Delete closes one of several boards and deletes a thread that has only this one.
  A right press, and "..." on the lip, has all of that and "Put it beside".
- Whoever types looks for something, wherever the keyboard is: the field is in the pill.
  Threads are found by their name, by the names of their boards and by what they are about, the best first, and Enter opens the one with the ring.
- Escape takes the words away first and then sits down at the table again, as the light button in the pill and the browser's Back do.
- Only what is in sight is drawn, so 200 threads are as quick as eight.

### Two boards beside each other

- A board of the open thread that is pulled down off the edge lies beside the one on the table, at the side where it is let go.
  The table makes room while it is still in the hand, and Escape or the way back up puts everything where it was.
  What is let go after Escape opens nothing.
  "Put it beside" in its menu does the same, and so does the coach with a second board that belongs to the first.
- The two lie in the order in which they hang at the edge, the first at the left.
  One that a hand lays at the other side hangs on that side from then on, and hanging one of them before the other lays them the other way round.
- Both can be played on and gone through, and a move is answered on either.
  The one that was touched last is meant: the pill stands under it, its name is the brighter one, and the scoresheet and the coach speak of it.
  At the edge both have turned over what is left of them there, and the one that is meant is the lightest.
  What plays by itself only goes on there, and laying a second board ends what plays on the first.
  That one stays at the position that the words were about (`rest` in `store/layers.ts`), and a finished game goes to the move that a line beside it stands in place of (`facing` in `store/laid.ts`).
- The name of a board is true (`boardNames` in `store/names.ts`).
  One that speaks of a move is there only while the board shows that move; with another line on it the board has the name of that.
  Where two would have the same name, the later one says the first move that is only on it: "Stockfish's 12.Qe2, 13.d4".
- The coach lays no second board with what one of the thread has on it already.
  That one is used again, and goes through the line once more (`laidAlready` in `store/laid.ts`).
- The scoresheet lies under the two, as wide as they are together, and the coach's sheet has the full height at the side.
  Its moves have as many columns as there is room for, and at the right of them stand the two sides, Stockfish and the graph.
  At its head is the name of the board that is meant.
  Where fewer than three rows of moves have room over the pill, as in a window of 1366 by 650, it lies where it lies with one board (`seat` in `geometry.ts`).
  It takes nothing from the boards there, so it has no edge to pull, and pulled in by its tongue it keeps no width.
  Taken by its head it can only go over the edge of the window, and keeps the side that it has beside one board.
- From one board to two and back is one movement: the ground of the scoresheet is drawn from the one shape to the other, and what is written on it comes when that is nearly there (`isTurned` in `shell/table/way.ts`).
- A third one takes the place of the one on its side, and another board of the thread lies there alone.
  The two are there again when the player comes back to either (`pairOf` in `store/threads.ts`), also after the page was closed.
- "Put it back" under each hangs it up again, and the other one has the table for itself.
- A phone shows one board at a time and has no room for this.

## Threads and boards

A thread is a conversation and its boards.
A board is a base line and at most one layer over it.

- The base is what the board is about: a position or a game against Stockfish, one of the player's games, a set of puzzles, an opening lesson with lines to drill, a lesson that goes step by step, a game between AIs, or a board of the encyclopedia.
- The layer is a trial (moves tried out) or a show (a line that plays by itself).
  Leaving a layer puts the base back exactly as it was, so nothing tried or shown can change a game, a score or a puzzle.
- Nothing is ever locked: touching the board while the coach shows something stops the coach and gives the player the pieces.
- Something that is opened goes to the thread that has it already, or gets a new one.
- An untouched thread leaves nothing behind, and deleting one offers Undo.
  A delete or an Undo that the server could not do is taken back, with the server's words about it.
  A conversation that the server no longer had is deleted with nothing to undo, and an Undo ends when the same thread is deleted again.
- A page of the library is a leaf that lies over the two sheets, with its own board on it.
  In a wide window its words get no wider than they read well, and its board has the rest.
  A move made on that board starts a thread with it.
  Each page is a leaf of its own, and one that is left stays on the table, without doing anything, for as long as it folds.

`store/model.ts` has the shapes, and every change is a pure function in `store/`, with tests.

### What is kept, and where

- The server keeps the words of a conversation and what the player says about an answer, the place in a lesson, results and games.
- The browser keeps the threads with their boards, drafts and what the app said by itself, for each player apart.
  What is read back is checked first (`store/persist.ts`), and anything that does not fit is left out.
- The server keeps the threads as well, so that the player finds the same ones on every device (`drive/carry.ts`, `store/carry.ts`).
  The browser comes first and never waits for it.
  A change goes up two seconds after the last one, and at once when the page is left.
  What another device has changed comes in when the page opens, comes back into sight or is online again, and when somebody moves the mouse after a minute without any sign of them.
- Two devices that have both gone on with a thread are put together: each board, the order they hang in and each other thing is as on the device that changed it.
  What both changed is as on the one that a hand changed last, so a page that nobody is at never wins.
- Nothing changes under a hand: the thread on show takes the newer state when nobody has pressed anything for two seconds and nothing on it plays, runs down or is being written.
  Something that plays by itself gives way when a hand on another device came after the one that began it.
- A line that the coach is playing out is over in a moment, so the thread goes up after it, or in the middle of it when the page is left.
  Another device shows it at its step and does not play it on.
- What is being typed, a question that has not arrived and an answer that is on its way stay in the browser.
- A deleted thread goes from every device, and Undo brings it back everywhere, with its conversation.
  A device that has it on show says that it was deleted on another device, and offers Undo too.
- A browser signs what it sends with a name that it made up for itself.
  An answer of the server can be lost, and by that name it knows its own older state again when that comes back, and goes on from it.
- What a thread can hold has a number, `FORMAT` in `store/persist.ts`, which goes up with every new thing.
  A page that is still of an older version leaves a thread alone that a newer one has written, because it would send it back without what it does not know.
- A thread in which nothing has happened is not sent, and neither is anything from a first visit before it has a player.
- The list of threads has every conversation that the server keeps, up to 1,000.
- All windows share the threads, and a board that another window changed never plays by itself.
  Each board, the order they hang in, and each other thing of a thread such as its name or its draft, is as in the window that changed it; what two windows both changed is as in the one that saved last (`withOwn` in `store/persist.ts`).
  A set of puzzles goes on from where the player got to in the other window, and each window looks back through the moves by itself (`elsewhere` in `store/subjects.ts`).
- Every thread, every page of the library and what it has open is an entry in the browser's history with an address of its own, and so is each menu and window over the page.
  Back closes what lies over the page first, then goes to the place before, and leaves the app only from its first screen.
  An address holds a page's name or a thread's id, and nothing the player typed (`store/address.ts`, `shell/history.ts`).
  One that names nothing here leads to the start page.
- Two windows that ask in the same thread take turns: the second question waits for the first answer, and both go into one conversation (`coach/oneAtATime.ts`).
  A page that was opened over plain http from another device cannot see the other windows, so there nobody waits.
- When the browser's room is full, words that the server has as well go first, from the threads used longest ago.

### Colours of threads

There are eight, in an order that keeps each as far as possible from those before it, also for colour-blind eyes.
A new thread takes the first one that is free.
A colour never says anything by itself: a thread always shows its title or a small picture of its position too.

## Whose move it is

Shape says it, and the pill says it in words, or at the head of its sheet a phone does (`shell/useSays.ts`).
Where that head has no room for "White to move" it says "White" (`wholesOf` in `shell/pillWords.ts`).

| Who has the pieces | Around the board |
|---|---|
| The player | Nothing |
| Both: a move the coach asked for, a try in a lesson | Four corners |
| The coach moves the pieces at this moment | A whole frame |

The whole frame goes as soon as the coach has stopped or is done, and a board beside the one that is meant never has it.

## How a move moves

The times are in `styles/tokens.css`, and `board/track.ts` says whose move it was.

| Who | How long the piece slides | Why |
|---|---|---|
| A hand that drags | 0, and 90 ms from where it was let go to the middle of the square | The piece is there already |
| A hand that presses twice | 140 ms | It knows where the piece goes |
| The player, along the moves | 120 ms, and 0 when steps follow within 150 ms | Enough to see which piece it was, and nothing while leafing |
| Stockfish, the coach, a puzzle | 240 ms, starting gently | Where the piece came from has to be seen |

- A change of more than two pieces, another position and a board that is turned are shown at once.
- The knock sounds 40 ms before the piece stands, and no two are quite alike.
  A phone that can shake answers the player's own moves, and the switch for sounds is the one for that too.
- A mark comes when the piece stands, 120 ms after the move at the earliest, and the arrow of what punishes it 200 ms later.
- A move in a puzzle that was looked at and is bad stands for 1.1 seconds with its mark and the arrow of the reply to it, and then comes back.
  One that nobody could look at has a red cross for a mark.
  The arrow is the one that the words speak of, so the server is asked for it while the move is weighed, and there is none until it answers.
  After four seconds the arrow is the answer of the Stockfish in the browser (`useAnswer` in `board/Stage.tsx`).
- A puzzle that is solved has one moment of about half a second: an edge runs once round the square, a green mark appears, and two notes rise.
  Nothing waits for it.
- One move can be lined up while the other side thinks.
  Its two squares are blue, and its piece stays where it is until the move is played.
- The last move has the same yellow on every board.
- The colour of an arrow says what it means on every board: green is a better move, red and dashed is a threat, blue says look here.
- The board and its squares are whole pixels at every width, so nothing on it is soft at its edges.
- The graph of a game stands the way the board does.
  Pulling along it runs the game under the finger, with a tick at each mistake.

## Drawing on the board

What the player draws is a question to the coach, so it is drawn as one would on paper and the page shows that the coach has it.

- A pen draws as soon as it touches the board, and a finger moves the pieces.
  A tap of the pen picks a piece up and puts it down like any other tap.
  Where there is neither a pen nor a right button, the pencil in the bar lets a finger draw (`board/pen.ts`).
  The bar of a phone has no room for it in a puzzle, so "Draw on the board" is in the menu of the sheet as well.
- With the right button the arrows and squares are pulled as on other boards: Shift is green, Ctrl or Alt is red.
- The side of the hand comes down with the pen, so a touch in the half second after the pen was over the board is not a finger, and one that is there already lets go of its piece.
- The line is seen as it is drawn, and becomes the shape that was meant (`board/ink.ts` reads it, `board/inkHand.ts` draws it):
  from square to square is an arrow, also with a point drawn at its end; a loop marks the squares inside it, or the one that it is drawn on; two lines across each other on a square cross it out in red.
  An end that lies a little beside a square means that square when this makes a move of it.
  A line that nobody could read goes away and leaves nothing.
- The same shape once more takes itself away.
  The eraser in the bar and Ctrl or Cmd Z take back what was drawn last, a loop with all its squares.
  A press on the board beside the pieces wipes all of it.
- A drawing belongs to its position, and is there again when the player comes back to that.
  After a question about it the next line begins a new drawing, unless it is an arrow that goes on from where one of the old ends.
- The small board beside the send button has the drawing on it, and so has the question in the talk.
  With something drawn the first answer to press asks about it, in words that fit what it is: "What do you think of this plan?" for arrows that follow each other, "What about getting rid of this knight?" for a cross (`coach/aboutDrawing.ts`).
- The coach plays a plan out with Stockfish's best replies and says where it goes wrong, and says of a square who looks at it and what is weak there.
  It shows both on the board while it speaks.
  Its arrows and frames take the place of the player's where both are the same, so a plan turns green up to the move that spoils it, which is red.
- Where there is a move to find it says nothing about the drawing but "try it".
  The press plays the first move that was drawn there, and there is none for a mark.

## Stockfish

Stockfish runs in the browser, in a worker of its own (`engine/`), from `public/engine/<version>/`.
It is the same build that analyses the games on the server.

- One place owns it, with a row of askers: the opponent's move goes before the look at the position on the board.
- A new position stops the search for the old one, and a result is only shown for the position it belongs to.
- While a move in a puzzle is weighed, what settles that goes before everything else, also when the player steps back meanwhile (`wantedOn` in `drive/evaluation.ts`).
- It rests while the page is hidden, and when it has been through all that the boards on the table ask for.
  Two boards share what it remembers: the position on each has its place first, and what a short game does not need is for the long one (`looksFor` in `drive/evaluation.ts`).
  A graph without room for its end leaves that empty until the server has gone through the game.
- When it did not start, its place on the scoresheet says "Stockfish did not start" with "Try again" under it, and in a game against it the words of the pill say it too.
  On a phone the talk says it at its head, and has the same button over the text box while a move of Stockfish is waited for.
  "Hint" is pale then, because in a game it is Stockfish that gives the hints.
  It is started again by itself when the tab is looked at again, the browser is online again or the server is back.
- A game that was analysed on the server shows those numbers, so the review, the scoresheet and the bar beside the board agree.
  In a try from it a position that the game had keeps its number.
- With each depth a score goes up and down a little, and nobody can read a number that does.
  So the first one that is told, from depth 10 on, stands until it is 3 percent off or a mate, and once more when Stockfish has finished (`steady` in `engine/engine.ts`).
  Everything that shows the score of a position shows that one.
- As the opponent it plays at one of the server's ten steps, or at the one nearest the player.
  The steps are read when the page opens, so a game goes on without the server.

### The chance to win

Nobody has to know what a pawn is worth: a score is said as how likely each side is to win, and in no other way.

- It is `100 / (1 + exp(-0.00368208 * cp))` (`winChance` in `format.ts`), as on the server, so the coach, the app and the graphs all say the same.
  That is how often each side wins from such positions in games of strong players on Lichess, with half of the draws counted for each, and the tip of the bar says so, to a finger and a pen as well.
  A press on the bar or its switch leaves the keyboard where it was, so Enter still goes on.
- White's is rounded and Black's is what is left of 100.
  A mate is 100 and 0, and nothing else is: everything else ends at 99 and 1.
  Those two have no percent sign, on the bar, in its words and in those of a graph (`chanceText`), and every other number has one.
  A game begins at 50 and 50, whatever the first move is worth.
- White has White's part of the bar and Black has Black's, each with its number at its own end, and the side at the bottom of the board is at the bottom of the bar.
  It turns with the board.
- Where a phone is held upright, or on its side with the keyboard up, and where two boards lie beside each other, nothing has room at the left of a board, so the bar lies in its front edge, which is 20 high then, and the letters stand in the squares (`bar` in `geometry.ts`).
- While Stockfish looks at a new position there is no number: the bar stays where it was, pales, and has the three dots of something that is on its way.
- It is there wherever the player has a board, in a puzzle that is not solved, in a question of a lesson and in a game against Stockfish as well.
  The best line and the arrows are kept back there, and the scoresheet says so (`conceals` in `store/status.ts`).
- One switch, "Engine", turns it off and on: under the bar, with `V`, at the foot of the menu, in the search and under You.
  Off takes the bar, the lines and the arrows away, and nothing else moves: the switch stays where it is and the board as large as it was.
  Stockfish then only looks at what something else needs: a game against it, in which it warns when a piece was lost, a try in a puzzle, and the graph of a game that is over or that AIs still play.

### A good move is good enough

In a puzzle a move that is not the answer is no mistake as long as it keeps what the player had, which is what counts in a game as well.

| | When | What happens |
|---|---|---|
| Right | It is the answer, or its chance is within 5 points of the best move's | The puzzle is solved, or goes on |
| Good | Its chance is no more than 5 points under what the player had before the other side's last move, and it leaves them level (45% or more) or with more than half of the best move's chance | It stays on the board, and the player is asked how to go on |
| Bad | Everything else | It goes back, with what it did to the chance |

- The rule is one pure function (`worthOf` in `features/puzzle/worth.ts`), and `puzzleMachine.ts` has a phase for each part of it: `weighing`, then `choosing` or `refuted`.
  Where nobody says what a move does, as on the phone app, only the answer counts.
- Where there is a mate in one move only that is right, and any other mate that cannot be stopped is good.
  Being mated is never good, whatever the player had before.
- Of an answer with several moves, what the player had stays the chance from the beginning.
- Stockfish looks at the puzzle and at the position before it while the player thinks, first a short look at both and then a long one (`drive/weigh.ts`).
  So a move is settled half a second after it stands, and within two and a half where a longer look could still change what comes of it.
  Of a good move that settles only what it is worth and what it is called.
  Until the long look at all three positions is done the talk says "Good move. There is a better one." without a number, and the bar beside the board goes with Stockfish (`giveNumbers` in `drive/weigh.ts`).
  Then the numbers are told, and "Good move" stays "Good move" whatever they are.
  When Stockfish did not start, only the answer counts.
- After a good move the talk says "Good move: you keep 71%. The best one keeps 80%.", and the bar has "Find the better one" and "Keep playing".
  The second number is the one that stood in the bar, and what the player had before is not named beside it (`coach/chanceWords.ts`).
  Where the best one is a mate the words are "There is a mate.", and never which move it is.
  A move that is a little under what the player had is "Good enough" instead.
  Both buttons keep their words where there is little room, and everything else goes first (`CHOOSES` in `shell/pillFit.ts`).
- A good move wears a thumb up: on the board, in the list of moves and in the list of the set, where it is also said.
  The tick is of the answer alone, so the two are told apart by their shape as well (`goodMoveAt` in `store/subjects.ts`).
- "Find the better one" takes the move back, and that is no mistake.
- "Keep playing" ends the puzzle with the good move and goes on from there against Stockfish near the player's strength, on the same board and in the same thread.
  The set waits under the game (`after` in `store/model.ts`), so the thread keeps its name and "Next puzzle" is in the bar all the time.
  To leave the game for that can be undone.
  The good move is the first of the game, so one can step back to it, and "Take back" and "Again" leave it where it is (`leadOf` in `store/play.ts`).
  It has been judged already, so "Go through it" begins after it (`lookedThrough` in `board/play/kept.ts`).
  What each side has taken is counted from the beginning of a game, as it was beside the puzzle.
  "Play on from here" is offered over the text box after a solved puzzle too.
- A puzzle that ended with a good move is neither solved nor missed: it is not right the first time, it does not come back as one that went wrong, and the numbers of a set and of the player's progress say it by itself.
  That stays so when it is solved in a later try, and only the words beside the board are then those of the later one: "Yes.", and why the answer works (`wentOf` in `coach/told.ts`).
- A bad move says "That takes you from 52% to 24%.", from what the bar said before it, and why.
  Why is the reason for the fall, counted from before the other side's last move: "12...Kh8 leaves you a knight down." where a knight has just been taken.
  Where the server has no reason to give (`why` of `POST /api/wrong-move`), the two numbers stand alone.
  Somebody who is new to chess reads no numbers in these sentences, as in those of the server.
  The reply that punishes it is an arrow, which stays with the player's own move until they try another, and "Show me why" plays it out.
  It is the first button also where the coach has offered a clue, with three at most (`withWhy` in `coach/offers.ts`).
- Whether a clue is wanted is asked once in a puzzle, and not after a clue was given in it.
  The question goes with the next move, and its buttons with it (`withoutQuestion` in `coach/watching.ts`).
- The bar tells the number that the words told, whatever a longer look or another device comes to (`toldOf` in `drive/weigh.ts`).

## What goes on by itself

At most one thing at a time, and only on the board on show, or on the one of two that is meant: a demonstration, the moves up to a question, a step of a lesson, or a game that is played through (`store/going.ts`).

- What the coach shows stands on the scoresheet under the move that it leaves from.
  Moves that the board has itself, as one that was laid for a line, are not there twice: the place in them goes on (`placeInOwn` in `coach/branch.ts`).
- A line of the coach that has a point stops there, with a dot under that move on the scoresheet, and the words are "Here is the point. Play on?".
  One without a point is played whole.
- While the answer of a puzzle plays there are Pause and the way on to the next puzzle, and no button that does nothing.
  Pause leaves the board where it is, with the rest of the answer to step through.
- There is always a Pause, and any step along the moves, a move on the board and typing pause it as well.
- The player chooses the pace.
- It pauses when the page is hidden or another thread is opened.
- With reduced motion it starts paused, and changes at once.
- In a lesson that is only watched the next step comes after the time its words need, except where there is something to choose.

## The coach

- A question belongs to the position it was asked about, whatever the player does next.
  One that has to be sent again is about the same board of the thread, as long as that is there.
- What is sent while the coach still answers stays in the text box, says that it waits, and goes out by itself after the answer.
- What can be pressed to answer the coach sits on top of the text box, one to five answers with number keys.
  What the app offers by itself is three at most, in one quiet row with the same keys (`coach/offers.ts`).
  What the coach offers for a puzzle or a step of a lesson waits while another board of the thread is on show, and that one has its own (`choicesHere` in `store/walk.ts`).
- Beside the send button a small board shows the position that the question goes with (`coach/TextBox.tsx`).
- A move that is typed goes on the board and not to the coach.
  Before it is sent the button says "Play Nf3" and the small board shows where it leads.
  On an earlier position of a puzzle nothing is offered to play, and a move typed there stays in the box with "This is an earlier move. Go back to the puzzle to play." (`coach/typed.ts`).
- Under an answer stands "Did this help?", and a no can have one line of the player's own words (`coach/Judge.tsx`).
  Its line is there from the first word on, so nothing moves, and under older answers it shows only under the pointer or the focus.
- A message that could not be sent stays, and is sent by itself when the server is back.
- What the app can say without a model it says itself, worked out from the board (`coach/told.ts`, `coach/offers.ts`).
- From the first second it says what the coach is doing, and only what is so: what it reads first, then the name of each tool that runs and what that found.
  After five seconds it says how long it has been.
- Against Stockfish without a clock, a piece that was just lost is said once (`board/play/loss.ts`): beside a board in the bar, with "Take it back", and on a phone in the talk.
  The coach beside a board says nothing about it until somebody asks, and offers only "Why did I lose my queen?" and "Stop telling me".
  The rules say what was taken, and Stockfish has to agree that it cost something, so a sacrifice is never called a loss.
  It goes with the next move, "Speaks up" under You turns it off, and who was warned before the piece was taken is not told again.
  A warning goes with its move: after taking back, the next move is looked at like any other.
- A message in the pill that is about one thread, such as "You gave up" with its Undo, is only seen in that thread, and Ctrl Z does nothing for it elsewhere (`toast.ts`).
- A result that the hosted copy does not keep, because the player's room there is full, is sent once and not again (`onFull` in `features/puzzle/attemptQueue.ts`).
  The pill says so the first time, and again only after there was room; a question to the coach is answered with the server's own sentence.
- When Stockfish on the server has searched long enough for the day, the words under a wrong try say so and until when, in the place of the reason.
  The arrow and the chances still come from Stockfish in the browser.
- How strong Stockfish plays is said by how often it blunders, as measured in `engine/README.md`, and never by the number of a step alone.

The talk is set like a page of a chess book (`styles/talk.css`).

- The words run over the whole column and there is no picture of the coach beside them.
  On a sheet that is pulled wide the column stops at 560, where a line holds 62 to 72 letters.
- What the player asked stands at the right on a quiet ground, and that is the only sign of who speaks.
- Where the coach shows a position, a printed diagram stands in the words: dark squares hatched, as books have them, with the squares of the last move in yellow (`coach/Diagram.tsx`, `coach/printed.ts`).
  It has everything from what the message holds already, and the model is asked for nothing more.
  Beside it are its caption, its moves and "Play it".
  What the app says about a moment of a game has a smaller one at its side.
- A diagram that is pressed flies to the board and turns into it on the way (`coach/fly.ts`).
  The board has the position from the first moment, so nothing waits for the flight, and any key or press ends it.
- Moves in the words are ballpoint blue, and the one on the board is filled.
  While somebody points at one the board shows it, without a sound and without changing anything, and goes back when they leave it (`board/glimpse.ts`).
  A press keeps it there.
- A chance to win ("you have 62%", "38% for Black") has the colour of good or bad news for the player, and says in words what it means when one points at it or touches it (`coach/scores.ts`).
  In "from 78% to 57%" the second number has no colour where it is still a good chance, because a fall is no good news.
  A percentage of which it is not sure that it is a chance, and whose, stays a word.
  Older conversations have scores in pawns, such as +1.3: they have the colour too, and say the chance that they are.
- What the coach looked at stands under its answer, beside "Did this help?", so that an answer begins with its words.
- Where a talk goes on after a night the day stands over the question (`coach/days.ts`).

The talk follows what is new, or the reader has released it (`coach/follow.ts` has the rules, `coach/following.ts` the page).

- What was sent stands near the top, and its answer grows under it.
  A long answer stops there, so that it is read from its beginning.
- On a phone a clue comes under the sentence that says what a try did, and leaves that in sight.
- Only the reader releases it: the wheel, a finger or a key that goes back up, the scroll bar, or marking words.
  It follows again once they come to the end, press "To the newest words", or go on with a lesson.
- The place in each thread is kept until the page is closed.
- In a window of another width the line that is being read stays where it is.
- New words fade in, a move comes whole, and nothing is drawn more than once a frame.
- A long talk opens with its end and with the place the reader left, and what was said before is put over it a little at a time (`coach/drawn.ts`).
  From 60 messages on only those near the window are laid out and painted.
  A message that is whole is read once and never again, so a key costs the same in a talk of 4 messages and of 600.

## Beginning

- A new thread says where the player stopped, in one sentence that is worked out from their threads (`coach/stopped.ts`), with that board and one button to go on.
  Under it stands what else is open, and then what is worth doing today, each for a fact that is known of the player (`coach/ways.ts`).
- When nothing is open it leads with the most pressing thing to do.
  For somebody who has no games, no lesson and nothing to repeat it says that the board is theirs, and the first step of the path stands under that.
  The pieces can be moved from the first moment, whatever is still on its way beside them.
- A new game is two presses away from everywhere: Play, and a king (`library/Play.tsx`).
  One sentence says what the game is like, which is as it was last time (`board/play/wishes.ts`), and everything that changes it stands under the kings.
  A piece that is moved on the board beside the page begins it as well.
- An opponent is chosen by how it plays and never by the number of a step.
- A position is set up on the big board itself, on the same page (`board/play/SetBoard.tsx`), and the pieces to take lie under it.
  They are dragged, or pressed and put down as often as wanted; the right button takes one away, and every key of the board works.
  A phone has the board at its full width meanwhile, and the pieces stay under it while the rest of the page is scrolled.
  What is missing on the board and the buttons that begin from it are in sight under them, and the title is only read out there.

### The first visit and signing in

- There is a board, one line under it and one sheet with one question at a time (`shell/First.tsx`, `features/signin/`), on the same table as later, so the app comes up around a board that stays.
- The board can be played on before any question is answered, with a pawn in the hand already to show how.
- Each answer to the first question has a small board of what it leads to.
  A phone has a piece there instead, so that all four answers are in sight without scrolling.
  On a low one the board is smaller for it, and up to 640 high what is said is set smaller too.
- The name of the app stands at the head of the sheet, where a thread will have its own, and on a phone over the board.
- No step is a dead end: each has a way back that keeps what was typed, and every trouble has words and a way on (`shell/first/visit.ts`).
- Most people come by a link in a chat, on a phone, in the browser of that chat app.
  So signing in needs one tab and nothing else: the step with the code is still there after a reload or a look at the email (`signin/pending.ts`), the keyboard can offer the code, and the eighth digit sends it.
  Such a browser is named, with a way to take the address along, and nobody is kept out by it (`signin/inApp.ts`).
- What the server refuses is said with the time from which it is worth another try, and the field keeps what was typed.
- Whoever was here before is greeted, and their address is in the field.
- When another account signs in than the last time, what the browser kept of the last one goes before anything is shown (`signin/forget.ts`).
  A page that was about somebody else is loaded once more for them, so that nothing of the last one is in its memory either (`signin/SignInGate.web.tsx`).

The account on Chess.com or Lichess is asked for in a window with two steps (`shell/first/LinkUp.tsx`): the name, and then whether that is them and from which day their games are brought in.

- The hosted copy opens it once, after the first code; closing it is an answer, and the page about the player has the same way in.
  On a computer of the player's own the answer "I play on Chess.com or Lichess" opens it.
- The page counts the games since that day itself, month by month and the newest first, because the server has no reason to fetch them before they are wanted (`first/count.ts`).
  Where Chess.com does not answer, the sentence goes without a number.
- What went wrong stands under the field with its ways on: the other site, another try, or on without an account.
  Without it the coach asks again by itself once the site answers (`first/sought.ts`).

While the games are on their way there is something to do: five puzzles stand on the board, and one message of the coach says how far it is (`first/Reading.tsx`, `first/told.ts`).

- That message changes in its place, and "I have looked at your last game" comes after it as soon as the first game is ready, with the move it turned on.
- With fewer than 20 games it says that this is too few to see what somebody does often, and offers the last 12 months.
- It is asked how far it is every 1.5 seconds until the first game is ready, then every 10, every 6 in a queue and every 30 while the computer that does it is off (`jobs.ts`).
  Nothing is asked while the page is hidden, and at once when it is looked at again.

### The end of a game

- One sentence says what happened: who won, how and at which move, or why it is a draw (`coach/ended.ts`).
  After a checkmate of the player's own the next one says why it is one.
- The graph of how it went comes under the moves and is drawn once from the first move to the last, while this browser's Stockfish looks at the positions from the start on (`drive/evaluation.ts`).
  They are looked at quickly, so the graph has one mark, where the game turned, and no grades.
  Where the scoresheet is low, what could be played next makes way for it, and on a phone it stands under the last moves.
- The pill has "Again" as its light button, "Go through it", and against Stockfish "Other colour".

## The pages of learning

Every page of the library is made of the parts in `library/Page.tsx`, with its styles in `styles/library.css`.

- A page has its name, which is there in the frame of the press, and under it one sentence that is true about this player today.
  In a place inside a page that sentence is the title itself.
  The names of all pages stand on one line, whatever stands beside them: a button there is higher than the name, and reaches over its line as far as under it.
- What is pointed at, or has the focus, for 60 ms lies on the board beside the page.
  Its name, one or two lines about it and what begins it stand under the board, between the board and the pill (`UnderBoard`).
  What that button opens is what the board shows, always: when a row comes to have something else, because another level was picked or a puzzle was solved, the board follows, and until it does the words and the button stay with what lies there.
  A phone has no room there and has the main button in the page.
- On a phone a page has a board only when it is about one thing: a lesson, a note, or how the board looks (`showsOne` in `shell/places.ts`).
  It lies in the corner at the top and stays there, with the way back and the title beside it (`BandPlace`), and the rest of the page is scrolled under them.
  It is a picture there, too small for a finger: a press on it brings it to the table, and so does "Try it" in a note, and the browser's Back leads back to the page.
- The bar has only the steps through the moves for that board, and the same length on every page (`onlyLooks` in `board/controlTable.ts`).
  "Hint", "Skip" and "Try it again" are for something that was begun, and a page begins it with the button under the board.
  Only a note with a move to find has "Hint" and "Show me", because its page asks for the move itself.
- "Learn something else" has things to press and no field of its own: what is not among them is typed into the text box, which asks "What do you want to learn?" on that page (`library/lessons/AnyLesson.tsx`).
- "Teach me this" asks on the page how the lesson should go, in a small menu at the button (`library/teach.tsx`), and the page stays until one of the ways is chosen.
  An opening found with the search asks at its row, and what the coach offers asks at its button: whoever leaves the small menu is where they were, and nothing has begun.
  The thread then begins with the lesson: what the page had on its board waits there for the first step, without a word of Stockfish beside it (`walkToCome` in `store/walk.ts`).
- The browser's Back from a board to the page it was opened on ends where one was: as far down, with the focus on what was pressed there, and that is on the board again (`library/arrive.ts`).
  Any other way to a page begins at its top, and only Games keeps its row and its list then too.
- From one place of the pages to another the board stays where it lies and only shows something else: what the page before had on it until the next one has something of its own, or says that it has nothing.
  It comes out of its tab only when that tab was pressed (`shell/boards/forward.ts`).
- All boards of a page, the small ones and the one beside them, lie in one wood: that of the thread which begins there (`colorToCome` in `store/threads.ts`).
  What has a thread already has that thread's wood once it is opened, and a list that is gone through does not change its colour on the way.
- What is loading has the shape of what comes, so that nothing moves when it is here.
- How many things stand beside one another is decided by the width of the page and not by that of the window.

### Games

- All games are one table: the result, against whom, the opening, how it went, the accuracy and the day.
  Below 600 px of page a game has two lines, and a button for the order takes the place of the heads.
  Where the name of an opening has no room it stands without its variation, and its tip says the whole (`library/OpeningName.tsx`).
- The table is as high as all its games, and only the rows in sight are drawn and asked for, fifty at a time (`library/games/GameTable.tsx`).
  Rows that fly past are not asked for until the page has stood still for 90 ms, and until then they are grey lines in the places of the words.
- The arrow keys, Page Up, Page Down, Home and End go down the table from wherever nothing else has the focus, and out of the field for searching.
  The board beside the page follows at most every 120 ms and shows where the game turned, and under the board stands how it ended, what turned it and what goes through it.
- How it went is a small picture in the colours of the two sides, with the player's own rising from the foot and a red line where it turned (`library/games/Went.tsx`).
  A game nobody has looked at has a thin line there and no accuracy, and under the board "Look at it now".
  Once it was looked at, the board of the page shows where it turned, also on the way back to the page.
- What narrows the table stays at the top, and the sentence under the name says in words what is in the table now.
  It is kept for the window (`library/games/asked.ts`): a page that is loaded again has the same list in the same order, with its first game on the board.
  Of games of others it never says that the player won: it says what "our side" won, which is the side that was taken when they were pasted.
- A press on a head sorts by it, and a second press turns the order round.
  Games without an accuracy come last either way.
- The way back leads to the same row of the same list.

### Progress

- The page begins with one sentence about what costs the player most, with the counts it rests on and whether they can still be luck.
  The board stands where it last happened, before the move, and "Work on it" makes puzzles against it.
- Accuracy is a chart with a dot for each game, one after another, so a week without a game is no gap (`library/progress/chart.ts`, `AccuracyChart.tsx`).
  Won is a full dot, lost a ring and drawn a square, in blue, red and grey, which colour-blind people can tell apart.
- The chart goes from 100 down to the ten under the worst game, but one very bad game does not press the others together at the top.
  A game under 40 may be left below the lowest line: one game in twenty, and none where there are fewer than five.
  Such a game is an arrow at the lowest line, in the colour of its result, and it says its number like any other.
- The line is the average of the last twenty games, and the band around it the range the true average lies in, nineteen times in twenty.
  It begins at the twentieth game, and before that the page says how many are here.
- The chart is one stop of the Tab key, and the arrow keys go from game to game in it.
  A mouse opens the game that it points at; a finger chooses one, and what opens it stands under the chart.
- Below it are what costs most, the first moves the player meets most, as bars of won, drawn and lost with White and with Black, and the part of the game in which lost games turned.
- What rests on fewer than twenty games says so.
- Above the chart it says that accuracy is now counted more strictly and that nobody got worse, until the player puts that away (`library/progress/told.ts`).
  Whoever comes for the first time is not told, because they have seen no other number.
  Nobody is told any more after the last day that is set in that file.
- The hosted copy cannot fetch or look at a game, so without any that were looked at the page speaks of the puzzles, which count there, and leads to them.

### AI games

- While a game is played, the page begins with it: a sentence about who is winning, and both sides with their last move, why it was played and how long it took (`library/ai/Live.tsx`).
  The side that thinks counts its seconds, and between the two lies the bar with their chances, unless the player has turned the engine off.
- What a side says has the same lines however long it is, so nothing on the page moves when a move comes.
- Whoever starts a game chooses both sides and how long a model thinks, and reads what it takes before the button (`planOf` in `library/ai/words.ts`).
  The minutes are those of the last games like it, once there are three.
- "Who leads" is the table of a tournament over all finished games: a point for a win and a half for a draw.
  A game of a player against itself does not count, and with fewer than twenty games each the page says that they do not show who is stronger.
- Each finished game has its graph, and lies on the board at the move it turned on.

### Puzzles

- The page begins with the set at hand, puzzle by puzzle, each with a mark for how it went.
  That is the set that was begun, or else one with positions from the player's own games, or else the newest.
  Without one it begins with the brilliant move of the day.
- Any puzzle of the set can be opened from there.
  Those that were passed over stay open, and the set comes back to them after the last one.
  The button on the last one is "Next puzzle" until then, and "See how it went" when none is left.
- After that come what the player's own games are good for, the motifs, the brilliant moves and the other sets.
- A motif is shown by the position that explains it in the encyclopedia, and says how many of its puzzles were right the first time.
- "Make a set" has the puzzle on the board that the set begins with, or the pieces at rest where only the server can say which it is.
- Nothing on the page tells the answer of a puzzle that is not solved: a missed move is named by its game, never by the move.
- Without the puzzle library and without a game there is nothing to choose, so the page says that and leads to the games.

### Lessons

- The whole path is there at one look: every step a small board, joined to the next by a line.
  Under it stand its name and "Known", "Next, 10 min" or how long it takes, and a step that is known has a mark on its corner.
- The page begins with one thing to do.
  That is the lesson that was left half way, or else the next step of the path, or else a line that is due.
- A step has a place of its own that says what one can do after it, why it is on the path, its parts and what to read about it.
- For somebody who has never played, the six pieces are the beginning of the path and stand in a row above it.
- After the path come openings, endings and ideas: first what was begun, then what the player meets in their games.

### Encyclopedia

- The topics stand at the left on every page of it, and what is open of them at the right.
  Where there is no room beside the page they are a strip over it, and a note has the page for itself.
- It begins with what is about this player: the openings they meet, what their path is at, and games to play through, which are others every day.
  A note that stands further up is not offered again for the path.
- The search goes across all notes from wherever one is, and understands everyday words.
  What was found stands in the place of the page, and the way back from a note leads to it again.
- A topic is grouped by who its notes are for, from what one begins with to what is hardest.
- A note is read as a page of a book: its first sentence is large, a line is about 70 characters wide, and its positions are printed diagrams with their moves beside them (`library/encyclopedia/Figure.tsx`).
  A diagram flies to the board when it is pressed, and a move lies there for as long as one points at it.
  The diagram of an opening or of a whole game shows where its moves lead, and any other where they begin.
- A diagram with a move to find says neither the move nor what comes of it until it is found on the board.
  Whoever plays there stays on the page (`asksOnPage` in `drive/actions.ts`), because that is where it says what the move does; any other move on the board of a page goes on in a thread.
- "Seen in your games" stands there only when there is a number for it: an opening by its name, and all else by the reason the path gives for it (`library/encyclopedia/mine.ts`).
- At the end come how to practise it, what goes with it, and the notes before and after it in its topic.
  Where the moves of a game are from is said last and quietly.

### You

- The page has four parts beside its contents: the player, what the coach keeps in mind, looks and settings, and who plays here.
  On a narrow page the contents are a strip with shorter names, so that all four are in sight from 320 on.
  On the hosted copy the fourth part is the account (`library/you/Mine.tsx`): who is signed in and where, the account on Chess.com or Lichess with its games, and the way to delete everything.
  Whoever has more than one player goes from one to another there.
- Unlinking and deleting ask first, say what goes with it in numbers, and give the focus to the button that keeps it.
- What is known about the player can be put right in the place where it is said.
- What the coach keeps in mind is there in full, with a plan as a list of days in which today stands out.
  It is changed by telling the coach in the box at the foot of the page.
  It is deleted for good after a question, and the button that has the focus then is the one that keeps it.
- Removing a player stands apart at the end of its part, says what goes with them, and can be undone in the same place.

## The menu, the search and the pages are one shape

The bar grows into the menu, the menu into a page, and both fold back the same way (`shell/fold/`).

- The menu stands on the foot of the bar and is as wide as that, so nothing under the hand goes to a side.
  Its field is where the bar was, with the same words in the same place.
- Its ground is an empty box, and the words over it lie there in their full size from the first frame and are only cut to it.
  Nothing in it moves, and nothing is laid out again on the way.
- On the way from the menu to a page both have the same edge and the ebony goes, so there is one shape in every frame.
- React says what is open, and `fold.ts` takes the shape there from wherever it is seen.
  So it can be turned round at any moment, and the browser's Back does the same as the button.
- Where the bar has another place on the page, it goes there by its middle, as long as the shape and the board take, so it is inside the shape in every frame.
- By key everything is in its place at once.
- A page has its head in the first frame, and beside it still the board of before.
  Its own board and what hangs at the edge come after that, and then its parts one after another, each in a frame of its own, so the shape goes on growing meanwhile (`Opening` in `library/Page.tsx`).
  A part that is there stays, wherever an answer brings another one in, and once all of them are there a later one comes at once.
  Whoever comes back with the browser's Back finds all of it at once, down to where they were in it.
- The board of the thread goes back to the edge from under that of the page.
  The scoresheet keeps the moves that were seen on it until it is over the edge.
- A page brings its own colours, and the colour of the thread stays under it: a new one on the whole page would style everything on the table again in the frame in which the page begins to grow.
- The board on the table is that of the thread again as soon as a page begins to fold, so the page folds with a picture of its own board on it.
- On a phone a page without a board grows over the sheet, and the board of the thread goes back to the edge as it comes.
- A finger pulls the menu out of the bar and pushes it back in (`shell/fold/pull.ts`).
  It is as far open as it was pulled, and past its full height it follows with a quarter of the way.
  Let go, it goes on where it was pulled or thrown, and back after a pull too short to be meant.
- The menu has the places with their letters, and beside them a picture of where the one that is meant leads, with one sentence that is true (`shell/glances.ts`): the last game where it turned, the puzzle that comes next, the next lesson.
  All of it is read as soon as somebody points at the button that opens the menu.
- What was found lies on the large board as long as it is meant: at once by key, and after 120 ms of rest under the pointer, so that it stands still while the pointer crosses the list (`inList` in `board/glimpse.ts`).
- Where the keyboard of a phone leaves no room for all of that, only the names are there, and they scroll.
- With the high contrast of the system the bar, the menu and the hanging boards have an edge, because their own ground is taken away.
  Of two boards the one that is meant has its name in the system's colour for what is chosen.
- A mouse opens it when it goes down, and can go on to a place and be let go there.
- A press beside it closes it and is not lost: it does what it was made on.

### What the bar says

One thing at a time, and what matters most first (`shell/sayings.ts`): why a piece went back, then what was just done with its "Undo", then a piece that was just lost with "Take it back", and otherwise how the board stands.

- There is no other message over the board.
  Only over the text box of a phone, whose keyboard hides the bar, and on the pages of a first visit a message has a place of its own (`shell/Toaster.tsx`).
- The time of a message begins when it can be read: not while the menu lies over it or something else is said, and not while the pointer or the focus is on it.
- The bar grows to the length of the words from its middle and shrinks back, in 180 ms (`shell/fold/grow.ts`).
  What stands on it goes along, the further the nearer it is to an end, so that nothing in it lies over anything else on the way.
- How wide everything in it is, is known before it is drawn, so what has no room is left out in one order (`shell/pillFit.ts`).
  How the board stands never takes the place of a button, and a message that goes away again does.
  "You left your game" is about what the board had before, so it says less and leaves the next puzzle its buttons.
  The light button and the round one always stay, because Enter and Space press them.
  The steps beside the round one go only where the buttons alone are too many.
  Under one of two boards "Back to the game" becomes "Back" and "The coach is showing you" becomes "Showing you", before a sentence would stand in two lines.
- "Ask" is there while no text box is in sight.
  It goes when the sheet of a phone is raised, and the other buttons glide into its room in 180 ms (`useMakesRoom` in `shell/fold/grow.ts`).
- After a lesson the light button is what the coach offers first (`followsOf` in `store/walk.ts`), and there is no "Go on".
- After a set the light button is the one thing to do next, and the first answer in the talk is the same (`afterSet` in `coach/offers.ts`).
  Neither is there from the last answer until the server has counted it and said what is next, because what was next before can be the step that was just finished (`drive/results.ts`).
  That takes 5 seconds at most, whatever does not answer.
  After that, and at once where the server cannot be reached, what was known before stands, and the button keeps its words until the new answer is here.
  It keeps them as well when what is next is only read again, for example because another game has been read.
  Puzzles that come back begin in a thread of their own, because in this one the coach can have said how they go (`puzzlesAgain` in `coach/doing.ts`).
- What is pressed many times in a row stays under the mouse.
  In a game with a mistake of the player's, "Try it again" stands in the bar on every move and is pale where there is nothing to try again.
  It once came only with the mistake: the bar grew, "To the end" came to lie under the mouse, and the next step was the end of the game.
  Before the first move the bar says "Start", which has the place of a move, because a long name there would do the same.
- That a piece can be taken is asked over the text box, with its answers.
  The bar, and the head of a phone's sheet, only say "Stockfish waits" then, and the bar says it itself where the coach's sheet is put away.
- In a game the bar has room for "Your move" and for "Stockfish is thinking" all the time (`among` in `shell/pillWords.ts`), so it does not grow and shrink with every move.
  In a puzzle it has room for all that is said from try to try, and its buttons are pale and in their places while a move is looked at.
- On a phone the words about the board stand at the head of the sheet, and the bar has the move, the messages and the refusals.
  That a piece was lost is said by the talk right over the bar, with "Take it back", and the bar keeps "Hint" and "Ask"; it says it itself while the moves stand in place of the talk.
  A page of a phone has no board in sight, so the board's buttons are not there either.
- It is read out once: the bar reads its messages, the board says why a piece went back, and that a piece was lost is read by the one that says it, the bar or the talk of a phone.

### Looking for something

What is typed in the menu takes the place of the places, and looks through everything: things to do, places, threads, lessons, the encyclopedia, openings, puzzles and games.

- What has a position shows it as a small board, and the board on the table shows the one that is meant for as long as it is.
- Something called exactly what was typed comes first, then a name that begins so, then a whole word inside a name, then the start of a word, and last what is only written about a thing (`shell/match.ts`).
  A slip in a long word is forgiven, and counts as the last of these.
- The kind with the best row stands first, and within a kind the best row does (`shell/find.ts`).
  Where two fit equally well, something to do comes before a place, and a place before what is in it.
- Two of each kind are listed, and "3 more" shows the rest in the same place.
- What the browser knows is there at once, so three letters and Enter are enough.
  That includes the name of every note in the encyclopedia.
- What the server finds comes after it and never pushes the best row away for something worse.
  Enter waits for the server only when nothing else fits.
- Asking the coach is the last row, and the first one for a question.

## Taking something along

The menu of a thread and the search copy the game as a PGN and the position as a FEN, and save the board as a picture (`take/`).
That menu is at the head of the coach's sheet, on a phone too.

- All three are about what is on the board now, but the game is always the whole game.
  Its date is the day in the player's time zone.
- The picture is drawn from what the board is, not from the page: its colours and pieces, the last move with its badge, the arrows and what the player drew, with the last move and who is to move under it.
  Stockfish's arrows are on it for who has them on the board, and what the board keeps from the player is not on it either.
- A computer puts it with the downloads, and a phone opens its share sheet.

## Nobody waits for the server

- A browser begins at `index.web.tsx`, with the workspace and nothing of the phone app: no router, no React Native.
  The build holds it to that (`dev/check-script.js`).
- `public/index.html` asks for the first four answers itself while the app is still on its way, and never for more, because everything waits for the script.
  `api/early.web.ts` hands each of them over once.
- The last good answers to the light questions are kept in the browser, for each player apart (`answers.ts`).
  The next visit begins with them and asks again behind them.
  Another version of the app does not read them, and what goes on by itself, such as a game between two AIs, is not among them.
  What changed them during the last visit marks them as old: a page still shows them until the new ones are here, but the ways to begin wait for the new ones.
- The ways to begin that stand on a new thread stay as they are, so that nothing changes under a finger.
  What is new comes with the next new thread.
- The hosted copy opens at once for somebody who was here before, as long as their session holds by its own date (`signin/session.ts`).
  If it was ended somewhere else, the sign-in takes the place of the app as soon as the server says so, and the first screen goes with it.
- There the app looks for new games by itself when it is opened and the last look is over an hour ago, and says nothing of it.
- Signing out sends what only this browser has, of every player who has used it and each as theirs, and clears all of this after it, also what is kept for the window alone (`signin/signOut.ts`).
  How the app looks stays, and so does that a player needs no telling that accuracy is counted more strictly.
  Deleting the account clears that too, and leaves only how the app looks.
  When something does not go for a reason that may pass, such as no network, nobody is signed out.
  What the server does not take is named before it goes, and so is what is here of a player who was removed.
  When the session has ended already, what was not sent stays in the browser until somebody is in again.
  The answers about a player who was removed go at the next start.
- What somebody is about to open is read before they do: after 60 ms under the pointer or with the focus, and at once when the pointer goes down.
  A row or a button gets this with `data-ahead` and the name of what it opens (`ahead.ts`, and `readAhead` in `drive/data.ts`).
  Only for what is plainly read, never for what makes something.
- What still takes time shows nothing for 200 ms, and then its shape comes in over half a second (`.skeleton` in `styles/parts.css`).
  An answer goes on the page the moment it is there, also when the shape has only just begun to come in.
  It is still so pale by then that nothing flashes.
  With less motion the shape is there at once, after half a second.
- Nothing on a page moves when its answer comes.
  Small boards that are on their way have the size and the place of those that come, on a phone too, where the button of the page stands over them.
  A line that gets its words later is as high before, and what stands at the end of a page comes with what is over it.

### The first screen

The page itself draws what the app will show, so a visit does not begin with an empty table while 1.3 MB of script are read.
The app then stands up under it and takes its place, and nothing moves, blinks or changes its colour.

- Nothing of it is drawn by hand.
  After every export `dev/first-screen.js` draws our own components once, as `early/frames.tsx` names them, and puts them into `index.html` with all the styles and one script (`early/draw.ts`).
  That script lays them with `geometry.ts` for the window that is there.
- Whoever was here before sees their page as they left it.
  When the page goes, `early/keep.ts` writes down what is seen, element by element (`early/picture.ts`), and the next one draws it again.
  It does so only for the same version of the app, the same window, the same thread and the same settings, and on another day the talk and the page of the library stay empty.
- Where that picture does not fit, there is the table with its sheets, still without words, and the board as it was left.
  Where not even that is known, there is the bare table: a frame that jumps is worse than none.
- A first visit and somebody who is signed out have their own first screen, with nothing of anybody in it.
- The picture lies over the app until the app shows the same, because a page begins with less than it had.
  Any press, key, turn of the wheel or of the phone takes it away at once, and so does something that is otherwise than it was.
- What is pressed before the app stands is pressed in the app when that has the same thing at the same place.
- When the script of the app cannot be fetched, or stops before the app has drawn itself, one sentence and **Load it again** stand there in place of all this (`early/draw.ts`).
  That happens without a connection, and to a page from before a new version, whose script is gone.
- What the browser kept is read as text that anybody may have written.
  Only the elements and attributes that `early/picture.ts` lists are made of it, one by one, and one thing else in it means no picture.

What this asks of somebody who changes a component:

- Nothing, as a rule: the next build draws the new one.
- A new element or attribute that the look depends on has to be in the lists at the head of `early/picture.ts`.
  Without that, the attribute is missing in the picture, and with a new element there is no picture at all.
- What begins otherwise than it was left, such as something that is open only for a moment, belongs into `PASSES` in `early/keep.ts`.
- `early/draw.ts` is on its way to everybody before anything else, so it imports nothing that is large, and the build stops when it imports a package.
- Whatever has no words of its own yet shows a `.skeleton`: that is how the first screen knows that more is coming.

## When something is missing

- A request that takes too long is given up.
  While the server is away one place asks for it every five seconds, one line over the text box says so, and what had failed is read again when it is back.
- A board whose game, puzzles or lesson could not be read says the server's words in the pill, with "Try again" beside them, and a phone says them at the head of its sheet.
  It is read again by itself when the tab is looked at again, the browser is online again or the server is back.
- An answer whose connection brings nothing for 30 seconds is given up and read back from the server.
- The board, Stockfish and a game that has begun go on without it.
- When the server is newer than the page, the same line offers to load it again.
- A part that breaks says so and leaves the others alone.
  When the whole page cannot be drawn, also the first visit or the way in, it offers **Load it again** and **Start fresh** (`shell/ErrorBoundary.tsx`, around everything in `index.web.tsx`).

## Measures

The board is worked out first, and its side is always a multiple of 8, with 18 for its front edge, or 20 with the chances in it.
At its left the numbers of the ranks and the chances take 44, whether the engine is on or off.
They stand 4 further out than that, in the room between two things, which leaves the frame around a board that the coach shows something on its place beside the numbers.
On a table it is as high as the window less 44 for the rail, 78 for the pill and its edge.
Where the width allows less than that, it still begins at 44: what lies beside each other begins on one line, on the first visit as well.
In a low window the pill is wider than the board, and goes aside for the talk and the list, which reach down to it.
`geometry.ts` works all of this out, with tests, and no stylesheet has a width or a height for a thing on the table.

| Window | How it is laid | Beside the board |
|---|---|---|
| 1700 wide and over | A table, with the list lying there from the beginning | The talk 27.8% of the width, from 340 to 520, the scoresheet from 176 to 280, the list 272, or less where the scoresheet needs the room |
| Under that | A table | The same without the list, which comes when it is asked for |
| The same, where the board and both sheets do not fit beside each other | A table | The scoresheet over the talk, with 42% of the height |
| A table, with two boards and at least 140 between their names and the pill | A table | The scoresheet under the two boards, the talk beside them |
| Higher than wide, from 700 to 1100 | As a phone | The scoresheet beside the board, the talk under both |
| Under 700 | As a phone | Nothing; the talk under the board, with the moves in it |
| 480 high and less, and up to 960 wide | A phone on its side | The board at the left, the talk and the pill at the right; under 374 high the pill is under the board |
| The same, with less than 240 left beside the board, as at 400 % | As a phone, 568 high, and the page scrolls | Nothing; the talk under the board |

- The board is 20 from what lies at its left, with its chances between them, and what its whole squares leave over is at its right: up to 7 more than 20, and up to 15 with two boards.
  So while the window is pulled the left edge of the board stands still where the width decides how large it is, and its right edge only ever goes one way.
  Where more than that is free it closes by a pixel for each 12 that are free, and then the board is 20 from both sheets.
  Where the names stand at the board and the height decides how large it is, it is at most 24 from what lies at its right, so that its edge at the talk goes no further than 4 when the scoresheet is put away.
- What is free besides that is half at each side of the window, so what lies on the table stands in the middle of it, except around the size where the scoresheet goes over the talk.
  When the window is pulled over that size, either way, the board and the talk stay where they are.
  The 196 that the scoresheet had beside the board are left free, and they close as the window gets smaller.
  At that size the talk is no wider than 380, and it has its best width back by the time that they are closed.
  They are left free as well where the scoresheet is put away or lies over the talk by a hand, so that neither moves the talk.
  In a wider window the table is back in the middle once twice as much is free.
  With the list on the table everything stands in the middle at every width, because the free place would be a hole beside it.
  So does everything with two boards, which have the scoresheet under them.
- Before the scoresheet has to go over the talk for the list, the list gives way, down to 220, and then the talk, down to 340.
  Narrower than 254, its head has the name without the sign.
  So in a window up to 960 high the scoresheet stays at its side of the board when the list comes or goes by itself, and it changes its side only once while the window is pulled from its largest width down to 1100.
  They give way in at most 92 widths, just under the one at which all of it fits: at 900 high from 1640 to 1731 with a list that a hand has opened, and from 1700 with one that lies there by itself.
  What a hand has made wider, the talk, the scoresheet or the list, takes that from the board there, as it does in every wider window.
  At 1700 by 900 the board is 760 wide by itself, 616 beside a talk of 520, 600 beside a list of 400 and 512 beside a scoresheet of 420.
  A list or a talk that a hand has pulled does not give way, so the board gives that as well: with a list that was opened and a talk of 520 it is 576 at 1640 by 900.
  Only where the board would have less than 400 do they give way too, and from 608 high none of the three has to go.
  In a lower window the talk goes when a wide list is opened, because the names of the two sides would then stand over and under the board.
  When the list is opened or put away there, the scoresheet stays at its side of the board, and the board moves by up to 180 with it.
- What a hand has pulled stays between 300 and 760 for the talk, 168 and 420 for the scoresheet and 220 and 400 for the list, and each board keeps 400, also where two lie there.
- The scoresheet goes by the room it has itself: from 320 it has two moves of each side in a row, and a low one keeps the moves before everything else.
  Where moves are out of sight, the last row that is seen fades, at the top and at the foot, and where none are no row does.
  With room for only one row or two the move on the board stands in one of them, and that one is always whole.
  A game that Stockfish has not looked at keeps no place for a graph, and its moves have that (`hasCourse` in `board/slots.ts`).
  They make room for it when it comes, and the move on the board stays in sight.
- The sheet under a phone's board follows the finger that pulls it up, and the board becomes smaller by the same measure, with the scoresheet beside it at the top.
  A finger has it by its head, or anywhere else in it where there is nothing to scroll that way: a pull up on a talk that is at its end raises it, and a pull down on one that is at its top lowers it (`coach/pulled.ts`).
  The words stay under the finger meanwhile, and go to their new place with the sheet when it is let go (`coach/following.ts`).
  The answers to press and the text box stay at the foot of the window, and the words go under them (`shell/table/foot.ts`).
  Only the head of the sheet pushes them out, where a low phone has no room for both.
  Where they are higher or lower once the sheet is up or down, or a keyboard comes or goes, their upper edge goes there from where it was seen.
  It comes down by the handle, by a press on the small board, by Escape, by the browser's Back, and by itself when something is put on the board.
- Where the page scrolls, "All boards" stands at the end of the row of boards, and a row that goes along with the board never moves the page (`showInArea.ts`).
- While it is low, and up to 700 high also while it is up, the answers to press are one row that is pushed sideways.
  Over 700 high the question over them may have two lines, because what is asked stands at its end.
  Where they do not fit, the words of each go in two lines before the row has to be pushed (`--half` in `coach/Choices.tsx`).
  Under 700 high the small diagram beside them waits until the sheet is up, and so it does wherever there is room for four lines and no more.
- On a phone the board gives way to the coach's words, and never they to the board: four lines of them have room over a row of answers, over the text box, and over a keyboard (`SHEET` in `geometry.ts`).
  It is one rule for a review, a puzzle, a lesson and a game, so the board does not change its size when answers come or go.
  A board that is smaller for it than the phone is wide has the two names beside it, where over and under it they would make it smaller still.
  At 390 by 844 nothing gives way, at 390 by 664 the board is 264, and at 320 by 568 it is 192.
- On its side a phone has its answers in one row as well, and up to 700 wide they share its width, so that three of them fit.
  Where the words have a column of 340 or less, and while somebody types, the small diagram beside them is not there.
  Where the sheet would be too low over the pill, which is under 374 high, the pill goes under the board and the sheet has all of the height.
  Where the sheet has less than 170 between its head and its foot, a new thread has its main button beside its words, and the small board there waits as well, so that the button is always in sight.
  That goes by the sheet and not by the window (`hand` in `styles/pull.css`), because a notch and a wide board take room from it as a low window does.
- A comma or a full stop after a move is never the first sign of a line (`tied` in `coach/moves.ts`).
- While a phone's keyboard is up, only the board, the last words and the text box are there.
  The boards that hang over the thread and, on its side, the tabs give their room to those.
  They stay while a name is changed, because the field for it is in one of them (`shell/naming.ts`).
  Where a board of 96 and four lines do not both fit, the board goes.
  A phone on its side that has less than about 190 over its keyboard has room for three lines.
- What the glass keeps for itself, a notch or the bar at the foot, counts for the margins: nothing to press lies there, and the sheets go on under it (`Frame.safe` in `geometry.ts`).
- Everything to press is 44 high on a phone.

## The look

[docs/DESIGN.md](../../docs/DESIGN.md) says what each material and colour is for.
`styles/tokens.css` has the colours, the type, the space, the corners and the times, and no other file has one of its own.

- The player chooses one of four tables in You: green to begin with, slate, oak or paper.
  Each is there in light and in dark, and the browser's own bar takes its colour.
- What words stand on is named with `data-ground`: white paper needs no name, `copy` is the yellow scoresheet, `table` is the table itself, and `ebony` is the pill and every menu.
  The parts in `styles/parts.css` then have the right colours by themselves.
- `tokens.test.ts` holds every pair to its contrast, on each ground of each table, by day and by night: 4.5 for words, 3 for the ring of the focus.
  It also holds the eight woods apart for eyes without one of the three cones.
- `dev/check-styles.js` holds every sheet to the names that are there and to their one place, in the lint step and in the build.
- A sheet has one main button at most.
- A button is 40 high and an icon's 36, and both are 44 on a phone and for a finger.
- From 40 pixels on, a small board shows which piece is which.
  Up to 95 it has shapes drawn for that size, and from 96 the player's own set.
  One step back the pieces of each are one picture (`board/stamps.ts`) and not an element each, because there are hundreds of them in sight.
- A rule for what stands after something else, or that counts, names a class, an attribute or an id there (not `* + *`, and not a bare `:nth-child`).
  Without one the browser styles everything behind any element that comes or goes, down to each piece of each board.
- The typeface is Commissioner, in two files that `dev/build-font.py` makes: the letters of western Europe, and those of the rest of Europe and of Vietnamese, which are only fetched for a name that needs them.

## Keys

| Key | What it does |
|---|---|
| Left, Right, Home, End | Along the moves, also from an empty text box |
| Space | Pauses what plays, and goes on |
| Enter | The light button at the end of the pill, when the focus is on nothing, and on a new thread the button that goes on |
| 1 to 5 | Chooses an answer; with Alt while typing |
| `/`, Ctrl or Cmd K | The menu, with the cursor in the field that searches |
| P, G, U, L, E, R, I, Y | Play, Games, Puzzles, Lessons, the Encyclopedia, Progress, AI games and You, when nobody types |
| S, B | Where a new thread begins, and all the boards from one step back |
| A | To the text box |
| Any other letter, and any with Shift | To the text box, and it stands there: "What about f5?" can be written while the cursor is nowhere |
| `?` | A sheet with all of these (`shell/allKeys.ts`, which a test holds to `shell/keymap.ts`) |
| Alt Up, Alt Down | The thread before, the thread after, but not from a field with something in it |
| Alt N | A new thread, but not from a field with something in it |
| F | Turns the board round |
| V | Turns the engine off and on, and with it the chances beside the board |
| Arrow keys, Enter, P | With the focus on a square: from square to square, picks a piece up and puts it down, and says where the pieces are |
| Ctrl or Cmd B | The list, and away with it |
| T | The coach's sheet, and away with it |
| M | The scoresheet, and away with it |
| Ctrl or Cmd Z | Undoes what was just done, as long as the bar offers it, and otherwise the last thing drawn |
| Ctrl or Cmd J | The board alone, and everything as it was |
| Shift Enter | On a page, from the row that is on the board to the buttons under it, and back (`shell/Leaf.tsx`); any other row opens |
| F2, Delete | On a thread or a hanging board: a new name, and delete or close, once for each press |
| Shift Left, Shift Right | On a hanging board: hangs it one place on |
| Escape | One step out of what was entered last: a menu, the search, what is laid over the board, a place inside a page to where it was entered from, and the page (`library/out.ts`) |

What a key does to the table is there at once, and what a pointer does travels.
A press with the mouse on a button of the bar leaves the keyboard where it was, so a move can be typed right after "Take back".
Back from a page, the menu, all the boards or the list of a phone the keyboard is where it was before, and whoever was nowhere is at the whole board without a ring, where the arrow keys go along the moves (`backTo` in `shell/Skips.tsx`).
Only for somebody who goes with Tab does it go on at a square, when what had it is gone.
Whoever was in a sheet is at the board while that is alone, and in the sheet again after it (`toggleBoth` in `shell/table/sheets.ts`).
A button that is busy is `aria-disabled` and keeps the focus, and after one that goes with its press, such as "Show all", a key goes on at the first row that is new (`showing` in `ui.tsx`).
The list of threads, the boards on the rail, the moves on the scoresheet, the talk and each tray of pieces are one stop each, with arrow keys inside.
A small menu that was opened with a key has its first line lit, and one that was opened with a press has none until something points at it.
The edge of a sheet is a stop too: the arrow keys move it by 16, and Enter gives the best size.
Every page and every thread has one title of the first rank, also while the coach's sheet with it is put away, and among all boards each thread has one of the second.
The first two stops lead to the text box and to the board, and are not there among all boards, where neither is.
The one to the board is there only where its squares can be reached: not while the list or the sheet of a phone is up, and not on a page that has no board, or only a picture of it to press.
What the coach says is read out once it is whole.
Of work that counts on, only the step is read out, and not each number (`aloud` of `Notice`).
A board that is turned says which side is at the bottom now (`board/Turned.tsx`).
The board says its moves by itself, but not while somebody goes along the scoresheet or a page: what has the focus there has said what it is.
With a move of a game it says the mark that the move has on the board, and with a hint which piece is meant, and where it goes once that is shown too (`board/said.ts`).
It says once that a player has less than 20 seconds on the clock, and of Stockfish's time it says nothing (`ShortOfTime` in `board/play/Clocks.tsx`).
Where a position is set up, an undo says what is on the one or two squares that it changed (`board/play/setting.ts`).
A square of a side's colour says which side it is where no word beside it does (`SideSquare` in `ui.tsx`).

## Where things are

| Folder | What it holds |
|---|---|
| `store/` | The threads, their boards and every rule about them. Pure, but for `workspace.ts`, which holds and keeps them. |
| `drive/` | What connects the store with the server and Stockfish: `actions.ts` is all that a view can do, `data.ts` all that it reads, `Drivers.tsx` what goes on by itself. |
| `engine/` | Stockfish in the browser. |
| `board/` | The board with its front edge, the table of the buttons that belong to it, and in `play/` what a game has besides its moves: what is wanted of the next one, the clocks, and the board a position is set up on. |
| `coach/` | The talk, the text box, the answers to press and the scoresheet. |
| `library/` | Play, Games, Puzzles, Lessons, AI games, Encyclopedia, Progress and You. |
| `shell/` | The table with the rail, the pill, the list and the leaf, the search, the keys and the first visit. `shell/table/` moves what lies on the table, and `shell/fold/` the one shape of the pill. |
| `early/` | The first screen: what is seen before the app stands. |
| `take/` | Copying the game and the position, and the picture of the board. |
| `styles/` | The stylesheets. `index.ts` imports them all, in the order that counts, and no other file imports one. |

## How to check it

Serve it and drive it with the `verify` skill (`.claude/skills/verify/` at the top of the repository).
Its `serve.py` builds the site and serves it over a copy of the data, its `look.py` opens the pages you name in the installed Chrome through Playwright, and a script of your own drives it there with real clicks, keys and touches.
Look at 1440 by 900, 1280 by 720, 1920 by 1080, 1100 by 800, 390 by 844, 320 by 568 and 844 by 390, in light and dark.
`look.py` opens 960 by 800 and not 1100 by 800, and no phone on its side, unless `--sizes` names them.
`dev/fake-browser.ts` gives a test a browser with several windows that share what is kept, and `dev/fake-page.ts` a real document to draw a part of the page in.
