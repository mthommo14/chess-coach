+++
goal = "Mend the worst bug on the list, so that a player no longer meets it and it cannot come back."
may = ["app/**", "engine/src/**", "engine/tests/**", "docs/api.md", "app/docs/**", "!engine/src/chess_coach/harness/7-mark.md", "!app/package.json", "!app/package-lock.json"]
measure = "bugs"
proof = true
listed = true
weight = 1.5
most_lines = 300
rest_after = 6
+++

# A bug less, and proof of it

A bug is what a player meets and should not: a move that is lost, a board that shows the wrong piece, a button that does nothing, a sentence that is false.
Agents that hunt bugs on websites report up to 85% false ones.
So nothing here is a bug until a script has met it three times in a row in a browser that was never here before.

## The list

- `loops/proofs/open/<name>.py`: a bug that is there now, found by the loop `walks`.
- `loops/proofs/mended/<name>.py`: a bug that is gone, kept so that it stays gone.

Each file says in words what the player meets, which kind it is, and shows it by what a person does: open, press, move, look.
The kind gives the weight, from 8 for lost work, a wrong board and false chess down to 1 for a button without a name (`loops/walking/kinds.py`).
Your round gets the worst one that is open.

## What better means

The script of your bug ends with "wrong" on the code as it was and with "right" on yours, three times each, and nothing else got worse.

- "Wrong" is only what the script itself looks at.
  A page that did not load, a button with another name or an error in the script is "lost", and proves nothing on either side.
- On your side it has to have looked at the very thing that was wrong before.
- On the way it may not meet a fault that was not there.
- Then the other mended bugs run once more, with the worst twelve open ones and a tour of every page at the desk, on a tablet and on phones.
  A bug that is back, a script that no longer finds its way, or something new on the tour stops the round.

## What a round does

1. Read the script of your bug and see the bug with your own eyes:
   `python -m loops.walking.ground loops.walking.proving <your checkout> <name of the bug> --port <your port>`, run from the checkout of `loops`.
   If it does not show, or if it is right as it is, drop the round and say so.
   Say in `--learned` that the script is wrong, and why.
2. Find where it comes from.
   `git log -S` and the tests beside the code say what was meant.
   A bug that shows in one place often sits in one function that five places use: mend it there.
3. Write a test in `app/` or `engine/tests/` when the fault can be shown there, and see it fail before you mend it.
   It has to fail because the code does the wrong thing, and not because a function has no such name yet.
4. Mend it, as small as it can be.
5. Look at the place at two other sizes, in the dark and by the keyboard.
6. Run the script again, then judge.
7. When it is kept, the script moves to `mended` by itself.
   You do not touch `loops/`.

When you see a worse bug on the way that is not on the list, you may mend that one in place of yours.
Write its script as `proof.py` in your work folder, in the same shape, and it is judged and kept like one from the list.

## What to try first

The list says it, the worst first.
What was seen about where they come from while the finders were built, on 26 December 2026:

1. **A number in pawns is read as White's, and in a puzzle it is the player's.**
   `scoresIn` in `app/src/features/desktop/coach/scores.ts` gives each number its colour and its tip.
   For a player with Black it calls a lost position good, in green, and the other way round.
   The words of a puzzle come from `engine/src/chess_coach/puzzles.py`, so one of the two has to say whose number it is, and older conversations keep theirs.
   (`score-of-a-black-puzzle-is-told-for-the-wrong-side`)
2. **What a puzzle says that a move wins.**
   `_borne_out` in `engine/src/chess_coach/puzzles.py` believes the line as long as the score is less than two pawns below what it wins, so "It wins a pawn" is said of castling in a position where the player is behind.
   A round that mends this should count how many puzzles of the made-up player say it wrongly before and after, not only the one of the script.
   (`castling-is-said-to-win-a-pawn`)
3. **The talk keeps what belongs to the step before.**
   The answer of a puzzle stands under it, and a puzzle that is solved after it was shown is explained twice.
   Both come from what the talk does with words that were there already.
   (`answer-of-a-puzzle-stands-under-it`, `solved-puzzle-is-explained-twice`)
4. **The notice that the coach is not signed in takes the room of the words on a small phone.**
   It lies on the hint of a new board, and it stands where a lesson should ask its question.
   Both have one cause, so mend the notice and not the two places.
   Players of the live site see it too, when its login has ended.
   (`hint-and-notice-lie-on-each-other`, `words-of-a-lesson-are-out-of-sight`)
5. **What gives way first when the room is small.**
   `pillFit.ts` lets the pencil go before the buttons to both ends, and a tablet has it nowhere else.
   The taken pieces have a fixed size and leave the scoresheet at the end of a long game.
   (`pencil-is-gone-where-something-is-drawn`, `taken-pieces-stick-out-of-the-scoresheet`)

The kinds that were mended most often before there was this loop, from `git log`: two places that say different numbers or words about the same move, a thing that has no room at one size, and a press or an Enter that goes to something else than what the player looks at.

## What is out of bounds

- The scripts, the checks and the tour: they judge you.
- Taking away what showed the bug: a button that is gone cannot be out of reach, and a player who needed it has lost it.
- Making a check blind to it, such as `aria-hidden` on something that a player presses.
- Names of buttons, when the bug is not the name: every script finds its way by them.
- Data of the made-up player in `.scratch_loops/world` and `.scratch_loops/players`: a wrong puzzle is mended where puzzles are made or chosen, and not in one row.
  What the app stores about puzzles, mistakes and games is written anew by the engine of each checkout (`player` in `stand.py`), so a mend of such words shows in the scripts at once.
- What is a matter of taste: that is an idea for `smooth` or `learn`.
- Signing in, accounts and what is kept of a player (`OWNERS` in `loops/book.py`).
  When the bug sits there, drop the round and write it as an idea with `--owner`.
