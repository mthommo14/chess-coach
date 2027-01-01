"""Polars schemas of the pipeline tables and of the opening book."""

import polars as pl

GAMES = {
    "game_id": pl.String, "url": pl.String, "end_time": pl.Datetime("us", "UTC"),
    "time_class": pl.String, "time_control": pl.String, "base_s": pl.Int32, "inc_s": pl.Int32,
    "rated": pl.Boolean, "rules": pl.String, "my_color": pl.String,
    "my_rating": pl.Int32, "opp_username": pl.String, "opp_rating": pl.Int32,
    "my_result": pl.String, "opp_result": pl.String, "outcome": pl.String,
    "eco": pl.String, "opening": pl.String,
    "chesscom_acc_me": pl.Float64, "chesscom_acc_opp": pl.Float64, "pgn": pl.String,
}  # fmt: skip

MOVES = {
    "game_id": pl.String, "ply": pl.Int32, "move_no": pl.Int32, "color": pl.String, "mine": pl.Boolean,
    "san": pl.String, "uci": pl.String, "fen_before": pl.String,
    "best_uci": pl.String, "best_san": pl.String, "best_line": pl.String,
    "eval_before_cp": pl.Int32, "eval_after_cp": pl.Int32, "mate_before": pl.Int32,
    "mover_win_before": pl.Float64, "mover_win_after": pl.Float64, "loss": pl.Float64,
    "cls": pl.String, "accuracy": pl.Float64,
    "clock_s": pl.Float64, "spent_s": pl.Float64,
    "mat_w": pl.Int32, "mat_b": pl.Int32, "non_pawn": pl.Int32,
    "depth": pl.Int32, "engine": pl.String,
}  # fmt: skip

OPENING_MOVES = {
    "game_id": pl.String,
    "ply": pl.Int32,  # 1 is White's first move, as in the moves table
    "mine": pl.Boolean,
    "uci": pl.String,
    "san": pl.String,
    "key_before": pl.String,  # piece placement and side to move before the move
    "key_after": pl.String,
}

BOOK = {
    "eco": pl.String,
    "name": pl.String,
    "pgn": pl.String,
    "uci": pl.List(pl.String),
    "san": pl.List(pl.String),
    "plies": pl.Int32,
}

MOVE = pl.Struct({"uci": pl.String, "san": pl.String})
SCORED_MOVE = pl.Struct({"uci": pl.String, "san": pl.String, "win": pl.Float64})

EVENTS = {
    "event_id": pl.String,  # "<game_id>:<ply>"
    "game_id": pl.String,
    "ply": pl.Int32,
    "move_no": pl.Int32,
    "end_time": pl.Datetime("us", "UTC"),
    "my_color": pl.String,  # white | black
    "kind": pl.String,  # missed_chance | error
    "fen_before": pl.String,  # position before his move, him to move
    "uci": pl.String,
    "san": pl.String,
    "best_uci": pl.String,
    "best_san": pl.String,
    "best_line": pl.String,  # engine line from fen_before, SAN
    "punish_line": pl.String,  # engine line after his move (the opponent's best), SAN
    "loss": pl.Float64,  # expected points lost by his move, 0-1
    "cls": pl.String,
    "win_before": pl.Float64,  # his win chance 0-100 before the move
    "win_after": pl.Float64,
    "cp_before": pl.Int32,  # engine score before the move from his point of view, centipawns (mate +/-10000)
    "cp_after": pl.Int32,  # engine score after the move from his point of view
    "prev_fen": pl.String,  # position before the opponent's previous move
    "prev_uci": pl.String,  # the opponent's previous move
    "prev_san": pl.String,
    "prev_loss": pl.Float64,  # expected points the opponent's previous move lost
    "clock_s": pl.Float64,
    "spent_s": pl.Float64,
    # features, readable columns
    "phase": pl.String,  # opening | middlegame | endgame
    "clock_band": pl.String,  # under_1m | 1_to_3m | over_3m | unknown
    "spent_band": pl.String,  # instant | normal | long | unknown
    "standing": pl.String,  # losing | equal | winning | clearly_won
    "piece": pl.String,  # pawn | knight | bishop | rook | queen | king
    "played_capture": pl.Boolean,
    "played_check": pl.Boolean,
    "played_quiet": pl.Boolean,
    "hung_moved_piece": pl.Boolean,
    "left_piece_hanging": pl.Boolean,
    "walked_into_mate": pl.Boolean,
    "best_is_capture": pl.Boolean,
    "best_is_check": pl.Boolean,
    "best_is_mate": pl.Boolean,
    "best_is_quiet": pl.Boolean,
    "missed_themes": pl.List(pl.String),
    "allowed_themes": pl.List(pl.String),
    "eco": pl.String,
    "opening": pl.String,
    "opening_family": pl.String,
    "features": pl.List(pl.String),  # every yes/no feature that is true, as flat names used for clustering
    "cluster_id": pl.Int32,  # filled by `cluster`; 0 is the unlisted "other" group
}

MISTAKES = {
    "event_id": pl.String,  # one row per row of events
    "game_id": pl.String,
    "ply": pl.Int32,
    "end_time": pl.Datetime("us", "UTC"),
    "loss": pl.Float64,
    "pattern": pl.String,  # one of classify.PATTERNS
    "contexts": pl.List(pl.String),
}

GAME_REPORTS = {
    "game_id": pl.String,  # one row per analysed game
    "end_time": pl.Datetime("us", "UTC"),
    "time_class": pl.String,
    "story": pl.String,  # one of classify.STORIES
    "verdict": pl.String,
    "turning_ply": pl.Int32,
    "accuracy": pl.Float64,  # game_accuracy of the player, and below of the player in each phase
    "opp_accuracy": pl.Float64,
    "accuracy_opening": pl.Float64,
    "accuracy_middlegame": pl.Float64,
    "accuracy_endgame": pl.Float64,
    "worst_phase": pl.String,  # where the most expected points were lost
    "mistakes": pl.Int32,
    "blunders": pl.Int32,
    "chances": pl.Int32,  # opponent moves that lost 0.10 or more
    "chances_taken": pl.Int32,  # of those, how many he answered losing under 0.05
    "best_win": pl.Float64,  # his highest and lowest win chance in the game
    "worst_win": pl.Float64,
    "clock_move_20": pl.Float64,
    "under_a_minute_from": pl.Int32,  # the move number where his clock first showed under a minute
    "top_pattern": pl.String,
    "patterns": pl.List(pl.String),
    "accuracy_rule": pl.Int32,  # the game_accuracy.ACCURACY_RULE that the five accuracies go by; null is the first
}

CLUSTERS = {
    "cluster_id": pl.Int32,  # 1.. by share of loss; 0 is "other"
    "title": pl.String,
    "summary": pl.String,
    "advice": pl.String,
    "fallback_title": pl.String,
    "labelled_by": pl.String,  # claude | fallback
    "events": pl.Int32,
    "games": pl.Int32,
    "share_of_loss": pl.Float64,
    "listed": pl.Boolean,  # false for "other"
}

CLUSTER_FEATURES = {
    "cluster_id": pl.Int32,
    "rank": pl.Int32,
    "feature": pl.String,
    "share": pl.Float64,
    "lift": pl.Float64,
}

CLUSTER_SELECTION = {
    "algorithm": pl.String,
    "k": pl.Int64,
    "silhouette": pl.Float64,
    "boot_ari": pl.Float64,
    "boot_ari_sd": pl.Float64,
    "seed_ari": pl.Float64,
    "listed": pl.Int64,
    "other_share": pl.Float64,
    "valid": pl.Boolean,
    "chosen": pl.Boolean,
}

PUZZLES = {
    "id": pl.String,
    "source": pl.String,
    "kind": pl.String,
    "flavour": pl.String,
    "fen": pl.String,
    "orientation": pl.String,
    "lead_in": MOVE,
    "fen_before_lead_in": pl.String,
    "solution": pl.List(MOVE),
    "acceptable": pl.List(SCORED_MOVE),
    "played_uci": pl.String,
    "played_san": pl.String,
    "played_loss": pl.Float64,
    "refutation": pl.List(MOVE),
    "themes": pl.List(pl.String),
    "opening": pl.String,
    "opening_family": pl.String,
    "phase": pl.String,
    "cluster_id": pl.Int32,
    "event_id": pl.String,
    "game_id": pl.String,
    "game_url": pl.String,
    "ended_at": pl.Datetime("us", "UTC"),
    "opponent": pl.String,
    "opponent_rating": pl.Int32,
    "my_color": pl.String,
    "move_no": pl.Int32,
    "ply": pl.Int32,
    "solver_cp": pl.Int32,  # engine score of the solver's best move, centipawns (mate as +/-10000)
    "safe_moves": pl.Int32,  # safe_move puzzles: how many moves are acceptable (fewer is harder)
    "legal_moves": pl.Int32,  # safe_move puzzles: how many legal moves the position has
    "explanation": pl.String,
}

BRILLIANTS = {
    "game_id": pl.String,
    "ply": pl.Int32,
    "mine": pl.Boolean,  # whether it was the player's turn
    "found": pl.Boolean,  # played, or missed
    "lead_fen": pl.String,  # the position before the move that led to it, and that move; null at the start of a game
    "lead_uci": pl.String,
    "fen": pl.String,
    "uci": pl.String,  # the brilliant move
    "san": pl.String,
    "kind": pl.String,  # one of brilliant.KINDS
    "score": pl.Int32,  # how hard it is to see, 0-100
    "win_after": pl.Float64,  # the mover's win chance 0-100 after it, and after the best other move
    "win_otherwise": pl.Float64,
}

MOVE_LABELS = {
    "game_id": pl.String,
    "ply": pl.Int32,
    "label": pl.String,  # one of move_labels.LABELS
    "reason": pl.String,  # why, with numbers that are not the app's: for the log and not for the player
    "sure": pl.Float64,  # 0-1, how likely it is beside every other label; Best, Excellent and Good count as one
    "other": pl.String,  # the label that came next, or null where there was no choice
    "rules": pl.Int32,  # the version of the rules, move_labels.RULES
}
