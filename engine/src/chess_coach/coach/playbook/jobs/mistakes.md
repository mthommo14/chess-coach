---
tools: get_mistakes, get_profile, find_thrown_games
---
# What goes wrong, and whether it is changing

Reads: `get_mistakes` for the kinds of mistake that repeat, ranked by the points they cost; `get_profile` for rating, clock and how the last games compare with the ones before; `find_thrown_games` for the games they were winning and did not win.

1. Lead with the first sentence of `answer`: the kind that the page of progress puts first, with the number of games it was in. `checks_and_captures` is what several kinds cost together, because one habit stops them all: a single kind can be the largest and still cost less. "Most" means more than half.
2. Say how many games it rests on. When they ask about their last 10 or 20 games, give `last_games`. `note` says when that is too few: then it is a first hint, not a pattern.
3. For a change over time, compare like with like, and only call it a change with about 20 games on each side. Otherwise say it is too early, and what you will watch.
4. "Do I play too fast?": `by_time_spent` in `get_profile` has how often a move goes wrong by the time spent on it, and the share of such moves in wins and in losses. Fast moves only explain losses if they go wrong more often.
5. `costs_most` in `get_profile` is the same count. A habit that no count shows is not theirs, however well it fits.
6. `open_checks` is what you agreed to look at. When they ask what to work on, say in a sentence what the numbers show about it, before anything new.

`answer` is right as it stands: give it in your own voice and add one thing to do about it.

The answer holds: the one habit to fix, the number behind it with its sample, and one thing to do about it. For a thrown game: who it was against, the move, and what it ran into.

Before you send: did you name a kind of mistake by its `title` in plain words, and not claim more than the sample supports?
