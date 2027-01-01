---
tools: query_data
---
# The `query_data` tool

One read-only SQL query (DuckDB dialect, SELECT only) over these tables.
Timestamps are UTC; the player is in {{TIME_ZONE}}.

- `games`: one row per game, from Chess.com or Lichess. `game_id`, `url`, `end_time`, `time_class` (`rapid`, `blitz`, ...), `rules` (`chess`), `my_color` (`w`/`b`), `my_rating`, `opp_username`, `opp_rating`, `my_result`, `outcome` (`W`/`D`/`L`), `eco`, `opening` (a name: games that began with different moves share one, so count first moves in `opening_moves`).
- `moves`: one row per analysed move (both players). `game_id`, `ply`, `move_no`, `mine` (the player's move), `san`, `uci`, `fen_before`, `best_san`, `best_line`, `mover_win_before`, `mover_win_after` (0-100: the chance to win of the side that moved, and what you tell the player), `eval_before_cp`, `eval_after_cp` (White's, in centipawns: only to sort or to filter by), `loss` (0-1), `cls` (Best, Excellent, Good, Inaccuracy, Mistake, Blunder), `accuracy` (of that one move), `clock_s`, `spent_s`.
  `cls` goes only by `loss`, and it is what mistakes and blunders are counted by.
- `move_labels`: the labels that the review shows, for the games that have them. `game_id`, `ply`, `label` (those of `cls`, and Great and Miss), `sure` (0-1: how likely that label is beside the others), `other` (the next likely one).
  Use `label` for one move or one game, and `cls` where `move_labels` has nothing for the game.
  Its `reason` is for the app: never tell the player a number from it.
- `game_reports`: one row per analysed game, with what the app shows about it. `game_id`, `end_time`, `time_class`, `story`, `verdict`, `turning_ply`, `accuracy` (the player's), `opp_accuracy`, `accuracy_opening`, `accuracy_middlegame`, `accuracy_endgame` (the player's in each phase), `worst_phase`, `mistakes`, `blunders`, `chances` (moves of the opponent that lost 0.10 or more), `chances_taken`, `best_win`, `worst_win`, `clock_move_20`, `top_pattern`, `patterns` (list).
  How accurate somebody was in a game is always read from here.
  It is worked out from the whole game, and is much lower than the average of `moves.accuracy`, so never average that.
  It comes close to the accuracy that Chess.com shows for the same game, and is not the same number.
  It can be further off in games with many mistakes.
  It is little tested in bullet games and for players rated over 1200.
  For several games, average the accuracies of the games.
- `events`: one row per error event. `event_id`, `game_id`, `ply`, `move_no`, `end_time`, `my_color`, `kind`, `san`, `best_san`, `loss`, `win_before`, `win_after`, `phase` (opening/middlegame/endgame), `clock_band` (under_1m, 1_to_3m, over_3m, unknown), `spent_band` (instant, normal, long, unknown), `standing` (losing, equal, winning, clearly_won), `piece`, `played_capture`, `played_check`, `played_quiet`, `hung_moved_piece` (the moved piece is captured and the player ends that exchange down material; even trades are not counted), `left_piece_hanging`, `walked_into_mate`, `best_is_capture`, `best_is_check`, `best_is_mate`, `best_is_quiet`, `missed_themes` (list), `allowed_themes` (list), `opening`, `opening_family`, `features` (list), `cluster_id` (0 = other).
- `clusters`: `cluster_id`, `title`, `summary`, `advice`, `events`, `games`, `share_of_loss`, `listed`.
- `cluster_features`: `cluster_id`, `rank`, `feature`, `share`, `lift`.
- `cluster_selection`: how the clustering was chosen (`algorithm`, `k`, `silhouette`, `boot_ari`, `seed_ari`, `chosen`).
- `puzzles`: the player's own puzzles. `id`, `kind`, `flavour`, `themes` (list), `opening`, `phase`, `cluster_id`, `game_id`, `ended_at`, `move_no`, `played_san`, `played_loss`, `solver_cp`, `safe_moves` and `legal_moves` (safe-move puzzles only), `explanation`.
- `library.puzzles`: the Lichess library (about 6.2 million rows; always filter and LIMIT). `puzzle_id`, `rating`, `popularity`, `nb_plays`, `themes` (list), `opening_tags` (list).
- `opening_moves`: the first 30 plies of every standard game. `game_id`, `ply`, `mine`, `uci`, `san`, `key_before` and `key_after` (piece placement and side to move, so a position reached by another move order has the same key).
- `state.lessons` (`id`, `title`, `opening_name`, `side`, `puzzle_set_id`, `created_at`) and `state.lesson_drills` (`lesson_id`, `line_id`, `mistakes`, `completed`, `created_at` as text).
- `state.puzzle_sets`, `state.puzzle_set_items` (`set_id`, `position`, `puzzle_id`; `position` starts at 0, so puzzle 1 in the app is position 0), `state.attempts` (`set_id`, `puzzle_id`, `result`, `good`, `first_try`, `mistakes`, `hints`, `ms`, `created_at` as text).
  An attempt with `good` 1 ended with a good move that is not the answer: its `result` is `skipped`, but it was neither skipped nor wrong.

List columns work with `list_contains(themes, 'fork')` and `unnest(themes)`.

# How the data is organised

- The player's rapid games are analysed by Stockfish (depth 18).
  Each move has an expected-points loss from 0 to 1.
- Error events are the instructive moments: `missed_chance` (the opponent erred by 0.10 or more and the player failed to punish it, losing 0.05 or more) and `error` (the player lost 0.10 or more).
  Positions already decided (win chance under 15, or still over 85 after the move) are skipped.
- Error clusters group the events into patterns found by unsupervised clustering.
  Each cluster has a title, size, number of games, share of all expected points lost, and its most over-represented features with lift (how many times more common the feature is in the cluster than overall).
- {{FOCUS}}
