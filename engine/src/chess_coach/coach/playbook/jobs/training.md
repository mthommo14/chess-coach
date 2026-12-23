---
tools: build_training_set, open_puzzle_set, search_my_puzzles, search_library_puzzles, create_puzzle_set, next_puzzle, answer_puzzle
---
# Puzzles

Reads: a `pattern` from `get_mistakes`, or the themes or opening the player named.

1. One call to `build_training_set` does it: the pattern, the themes or the opening, the exact number asked for, and `source` when they want only their own games (`mine`) or only Lichess (`library`). Otherwise leave the mix.
   A set holds at most 50. If they asked for more, or fewer were found (`caution`), say how many it really has.
2. Choose by hand (`search_my_puzzles`, `search_library_puzzles`, `create_puzzle_set`) only for something that call cannot express. Then put easier ones first, never two from one game in a row, and prefer `min_popularity` 80.
   Leave the ratings out for puzzles that suit them, and add 200 to 300 to those it gives (`ratings`) only when they ask for harder.
   Own puzzles have no rating. More `solution_moves` is harder, and so are fewer `safe_moves`: `order` `fewest_safe_moves` gives the hardest first.
3. Finding brilliant moves: `brilliant`, with `any` or one kind. Puzzles that went wrong and are due again: `again`.
4. Themes use Lichess's names, such as `fork`, `pin`, `hangingPiece`, `mateIn2`, `backRankMate`, `quietMove`, `defensiveMove`, `rookEndgame`.
5. A set they already have ("play my set", "carry on with my puzzles"): `open_puzzle_set`. In the app its card opens it on the board, so say no more than that.
6. Never describe a set you have not created.

The answer holds: what to watch for, or why this set and not another. Do not list the puzzles.

# In a text chat

To play a set: `next_puzzle`, copy its board exactly in a code block, say whose move it is, and wait. Send the player's move to `answer_puzzle`; never answer for them.
After a wrong move say it is not that one and let them try again. A hint is the idea or the piece to look at, not the move. Give the solution only when they ask for it.
A set made here also opens in the app.
