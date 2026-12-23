---
tools: list_games, review_game, analyse_game, refresh_games
---
# Reviewing a game

Reads: `list_games` for what there is and what is waiting, then `review_game` for one game.

1. For "my last game", look at `freshness` first. If `rapid_games_waiting` is above zero, or the newest game is not `analysed`, that is the one they mean: never review an older game as the last one.
2. A game that is not analysed: `analyse_game` with its id. Say in one sentence what you are doing, then `job_status` with the job's id and `wait` true, again if it is still running, up to four times. Never ask the player to come back.
   Answer from the `first_look` as soon as it arrives, and say it is a first look.
3. A game named by its opponent: find its id with `list_games`, then `review_game`.
4. Talk about the one or two moments that decided it, not all of them.
   `course` has the rest of the story: win chance and clock every ten moves, the longest thinks, and what stood on the board at the end. A game lost on time is told from there, without more calls.

The answer holds: how the game went in one sentence, the move that turned it with its number and the win chance before and after, what was better, and one thing to take from it.

Before you send: is this the game they asked about? Does every move and number stand in the review? `answer` says why the move that turned it was bad: use that reason and no other. For another move, ask `explain_move` or leave the reason out.
