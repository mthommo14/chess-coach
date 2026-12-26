+++
goal = "The workspace follows the hand: nothing leaps, trembles, flickers, is cut off or moves by itself while the window or an edge is pulled, a sheet opens or closes, or the coach writes."
may = ["app/src/**", "app/public/**", "app/docs/desktop-ux.md", "!app/src/api/**"]
weight = 1.5
measure = "smooth"
most_lines = 400
+++

# smooth

## What better means

The owner's words: "reduce jitter and clunkiness when resizing".
Somebody pulls the window, an edge or a sheet, and everything goes along with the hand as if it were made of one piece.
While the coach writes, what is already there stays where it is.

## How it is measured

`loops/measures/smooth.py` opens the checkout before and the one after in Chrome, over the made-up player's data, and does the same with both.
A recorder in the page writes down where everything on the table was painted, in every frame.

- **The window**: from 1760 to 344 wide and back in steps of 7 and 11, at 900 and 640 high; from 900 to 460 high and back at 1280 and 1024 wide; each page of the library once; an iPad, a large iPad and a phone, turned twice.
- **Edges**: of the talk, the scoresheet and the list, and the one between the sheets, pulled out and in; the sheet of a phone, pulled up and down with a finger.
- **What opens and closes**: talk, scoresheet, list and engine, at two widths.
- **The moves of a game**, one after another, and **a long answer of the coach** in pieces, at a table and on a phone. The coach and Stockfish are stand-ins that say the same each time.

What is counted, less being better:

| Number | What it is |
|---|---|
| Leaps | px that an edge went further in one step than the step and a row of squares explain. One leap counts for 200 at most |
| Back and forth | px that an edge went for nothing between two leaps: 5 to the right and 5 to the left again is 10 |
| Moved though nothing asked for it | px that the table moved while a move was made or the coach wrote |
| Frames of something else | frames that showed neither what was there before a step nor what is there after it |
| Places that a fresh page has elsewhere | things that lie elsewhere after pulling than on a page that is opened at that size |
| Soft edges | things that lie on parts of a pixel, over all looks |
| Cut off or covered | buttons and words, over all looks |
| Layouts, how many of them were forced, elements styled, functions run | what the browser had to do, for a pull, for an answer and for going along the moves. A layout is forced when a script asks where something is after it has changed the page |
| Nodes thrown away in an answer | what was in the talk and was made anew |

What must not get worse: things on the table, words and buttons in sight, and errors.
How long nothing could move on a processor four times slower is written down too, and only says no when it is half as long again.

For looking at one checkout by yourself:

```
python -m loops.measures.smooth <checkout> <a folder of your own>
```

It writes `seen.md` with the worst steps in words, and `strip.png` with a picture of each before and after, where what moved has a red line round it.
A judged round has the same files in its work folder, under `smooth/`.

## What a round does

1. Run the line above on your checkout. Read `seen.md` and look at `strip.png`.
2. Take one fault: one thing at one width, or one kind of work that is done too often.
3. See it with your own eyes: pull the window to that width, slowly, there and back.
4. Read `app/docs/desktop-ux.md` for what is meant to happen there, then `geometry.ts`, which gives everything its place, and `shell/table/`, which brings it there.
5. Mend it where the place is worked out, and not with a movement that hides the leap. A test of `geometry.ts` over all widths is worth more than one for the width of the fault.
6. Run the line above again, and look at the strip once more.
7. When the design changes, change `app/docs/desktop-ux.md` in the same commit.

## What to try first

Seen on 26 December 2026 with the made-up player's data.
Sizes are of the window, there and back; the path in brackets is the name in `seen.md`.
The pictures from that day are in `.scratch_loops/shots/smooth/` on the laptop that runs the loops.

1. **The coach's answer is read again from its first letter for each piece that comes.** One answer of 4,000 letters runs about 40 million functions, most of them `_pieceKey`, `_castlingKey` and `_epKey` of chess.js. `coach/Markdown.tsx` gives the whole text to `lexer` and to `readMoves` each time, which plays the moves in it on a board again. A paragraph that is finished does not change any more. (See `answer` under "What it costs", and "a time that nothing moved": 1.1 to 3.3 s on a processor four times slower.)
2. **At one width the scoresheet goes from the left of the board to the top of the talk, and the board leaps with it**: 109 px at 900 high from 1445 to 1438 wide, 108 px at 640 high from 1144 to 1133, 102 px at 1280 wide from 774 to 767 high, 118 px at 1024 wide from 537 to 526 high. `geometry.ts` could change over where the board has the same place in both, or give the board its place first and the sheets what is left. (`strip.png`)
3. **Between 1760 and 1431 wide the scoresheet changes its side three times.** At 900 high it goes over the talk at 1725, back to the left of the board at 1697, where the list of the threads goes away, and over the talk again at 1438. The board leaps by 152 px at the first of them. At 640 high the list goes at 1694, and the board leaps 170 px. (`strip.png`)
4. **The table becomes that of a hand from 906 to 899 wide at 900 high, and from 704 to 693 at 640 high.** The talk goes under the board, the bar from its side to its front, and the board gets larger while the window gets smaller: 456 to 480, and 472 to 552 from 703 to 696. (`strip.png`)
5. **A pull asks for about three layouts in each step**, and nine of ten are forced: 645 in 185 steps of the window. Something is read after something was written, more than once. (`window` under "What it costs")
6. **When the talk is pulled until it goes, the board leaps 172 px at once**, and once more when it comes back, while everything travels when the same is done with the button. (edge of the talk, hand at 1225)
7. **Board and bar go back and forth while an edge is pulled**: the left edge of the board by 28 px in all while the edge of the talk goes one way, its right edge by 28 px for the edge of the scoresheet. The board has whole squares, and the middle of the room is worked out anew for each size of them. The same is seen in the window, by 2 to 4 px at each row of squares. (edge of the talk, 900 high)
8. **The pill lies on parts of a pixel at two of three sizes**, for example at x 651.406 with a width of 561.172, so its signs and its edge are soft. (Cut off, covered or soft)
9. **The pill becomes narrower in leaps** when a word drops out of it: 42 and 50 px from 1018 to 1011 wide, and again from 577 to 570 and from 528 to 521. At 640 high its left edge goes back and forth by 155 px in all.
10. **The text box grows and shrinks by 64 px for one move of the game** (moves 19 and 20 of the game that the measure opens), and pushes the words of the coach up and down. While an answer ends it grows once more by 35 px. (along the moves, answer)
11. **Where talk or scoresheet is put away, the other sheet has its new height at once**, while everything else travels. (the talk goes at 1180, the list goes at 1440)
12. **On a phone the text box is out of sight as soon as the sheet is touched and pulled**, and comes back when the hand lets go. (the sheet of a phone)
13. **From 745 to 878 wide the head of the talk lies on the lower edge of the switch of the engine**, so a finger that wants the switch may pull the sheet. On an iPad that stands up it is the same. At 704 by 640 the tongue of the scoresheet lies on its left edge, and at 1280 by 460 the pill covers the lower half of its word. (Cut off, covered or soft; `table-878x900.png`, `table-704x640.png`, `table-1280x460.png`)
14. **The start page breaks a long name in the middle of the word**: "sparring_partne r_24" at 1440 by 900 and at 1024 by 768. The measure begins on a thread and does not see this one. (`start-1440x900.png`)

## Out of bounds

- Nothing is hidden, made smaller or taken away to keep it still. The measure counts what is in sight.
- No movement is made longer or slower to hide a leap, and none is taken away that says where a thing went.
- The board stays square and has whole squares, and its edge stays under the hand.
- No answer of the API changes, and nothing in `app/src/api/`.
- No new package.
- The measure finds things by the marks in `THINGS` of `loops/measures/page.js` and by the names of the grips. A round leaves those as they are, or the drive stops and nothing is judged.
- Nothing in the code asks whether it is being measured, or how fast frames come.
