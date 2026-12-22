"""One plain sentence for every move of an analysed game, as the review shows them one at a time.

Fixed rules over what is already stored: the move's label, Stockfish's line before it and Stockfish's line after it.
Nothing is searched and no model is asked, so the same game always reads the same. A sentence only claims what the
stored line shows: material counts as won only where the line has settled (see `exchange.py`), counted from before the
trade the move belongs to.
"""

import chess

from chess_coach import events, exchange, tagger, words
from chess_coach.stockfish import MATE_CP

MATE_FROM = MATE_CP - 1000
BAD = ("Inaccuracy", "Mistake", "Blunder")
SHOWN_PLIES = 5  # how much of a line the review plays out, or more when the sentence is about something later
# A brilliant move leaves at least this much to be taken, is (nearly) Stockfish's choice, and the game was still open.
OFFERED = 2
BRILLIANT_LOSS = 0.02
DECIDED = 97.0
SOON = 6  # plies: a quiet move only gets the credit for what is won about at once
PAST = {"attacks": "attacked", "threatens": "threatened", "protects": "protected"}
NEAR_MATE = 5  # a longer mate is a won game to a club player, not a mate to look for

PIECES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
          chess.QUEEN: "queen", chess.KING: "king"}  # fmt: skip


def is_brilliant(row: dict, after: chess.Board) -> bool:
    if row["loss"] >= BRILLIANT_LOSS or row["mover_win_after"] < 50 or row["mover_win_before"] >= DECIDED:
        return False
    board = chess.Board(row["fen_before"])
    # Something already lost before the move was not offered by it, and a capture paid for what it leaves behind.
    if board.is_capture(chess.Move.from_uci(row["uci"])) or board.is_check():
        return False
    return exchange.offered(after) >= OFFERED


def _moves(fen: str, ucis: list[str]) -> list[dict]:
    board, out = chess.Board(fen), []
    for uci in ucis:
        move = chess.Move.from_uci(uci)
        out.append({"uci": uci, "san": board.san(move)})
        board.push(move)
    return out


def _idea(lead: dict | None, line: list[str], cp: int) -> str | None:
    """The tactic in a line that was set up by `lead`, the move before it."""
    if lead is None:
        return None
    themes = tagger.tag_line(lead["fen_before"], lead["uci"], events.theme_line(line, cp >= MATE_FROM),
                             tagger.MATE_CP if cp >= MATE_FROM else cp, drop_length_tags=True)  # fmt: skip
    found = words.ideas(themes, limit=1, motifs_only=True)
    return found if found != "a loose piece" else None


def _amount(points: int) -> str:
    return "a pawn" if points == 1 else "material"


def _with(idea: str | None) -> str:
    return "" if idea is None else f" by {idea}" if idea.split()[0].endswith("ing") else f" with {idea}"


def _join(names: list[str]) -> str:
    return " and ".join(names)


def _run_start(rows: list[dict], i: int) -> int:
    """Where the unbroken run of captures that led to move `i` began."""
    while i > 0 and "x" in rows[i - 1]["san"]:
        i -= 1
    return i


def comment(rows: list[dict], i: int, book: str | None = None, ending: str | None = None) -> dict:
    """`mark`, `comment`, and the lines to play out: `best_line` from before the move, `reply_line` from after it."""
    row, nxt = rows[i], rows[i + 1] if i + 1 < len(rows) else None
    mine = row["mine"]
    move = _Move(rows, i)
    brilliant = not book and is_brilliant(row, move.after)
    text, learn = _text(move, book, brilliant)
    if nxt is None and ending and not move.after.is_game_over():
        text = f"{text} {ending}"
    slip = row["cls"] in BAD and (mine or row["cls"] != "Inaccuracy")
    shown = max(SHOWN_PLIES, move.played.ply - 1)
    shown_best = max(SHOWN_PLIES, move.missed.ply)
    return {
        "mark": "book" if book else "brilliant" if brilliant else None,
        "comment": text,
        "best_line": _moves(row["fen_before"], move.best[:shown_best]) if row["uci"] != row["best_uci"] else [],
        "reply_line": _moves(move.after.fen(), move.reply[:shown]),
        # Where a review stops when the player presses Next: what decided the game, and what there is to learn from.
        "stop": bool(brilliant or slip or (learn and mine) or move.after.is_game_over() or nxt is None),
    }


class _Move:
    """One move with the lines around it, and what each of them wins."""

    def __init__(self, rows: list[dict], i: int):
        row = rows[i]
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        self.row = row
        self.prev = rows[i - 1] if i else None
        self.board = chess.Board(row["fen_before"])
        self.me = self.board.turn
        self.move = chess.Move.from_uci(row["uci"])
        self.after = self.board.copy()
        self.after.push(self.move)
        self.best = events.line_ucis(row["fen_before"], row["best_line"])
        self.reply = events.line_ucis(nxt["fen_before"], nxt["best_line"]) if nxt else []
        sign = 1 if self.me == chess.WHITE else -1
        self.cp_before, self.cp_after = sign * row["eval_before_cp"], sign * row["eval_after_cp"]
        self.capture = self.board.is_capture(self.move)
        line = [row["uci"], *self.reply]
        self.played = exchange.swing(self.board, line, self.me)
        self.soon = self.played if self.capture else exchange.swing(self.board, line[:SOON], self.me)
        self.missed = exchange.swing(self.board, self.best, self.me)
        before_run = chess.Board(rows[_run_start(rows, i)]["fen_before"])
        # What the trade had already cost or won when this move was made.
        self.run = exchange.balance(self.board, self.me) - exchange.balance(before_run, self.me)

    def took_on(self) -> chess.Square | None:
        """The square the other side has just captured on."""
        return chess.parse_square(self.prev["uci"][2:4]) if self.prev and "x" in self.prev["san"] else None


def _text(m: _Move, book: str | None, brilliant: bool) -> tuple[str, bool]:
    """The sentence, and whether there is something to learn even though the label is not a bad one."""
    row, prev, board, after = m.row, m.prev, m.board, m.after
    mine = row["mine"]
    who, their = ("You", "their") if mine else ("Your opponent", "your")
    keeps, has, leaves = ("keep", "have", "leave") if mine else ("keeps", "has", "leaves")
    if after.is_checkmate():
        return "Checkmate.", False
    if after.is_stalemate():
        return "Stalemate: there is no legal move, so the game is drawn.", False
    if book:
        return f"A book move: {book}.", False
    if row["cls"] in BAD:
        return _bad(m), False

    had, has_mate = m.cp_before >= MATE_FROM, m.cp_after >= MATE_FROM
    if had and MATE_CP - m.cp_before == 1:
        return "Misses mate in 1.", True
    slower = not has_mate or m.cp_after <= m.cp_before
    if had and row["uci"] != row["best_uci"] and slower and MATE_CP - m.cp_before <= NEAR_MATE:
        return "Still winning, but there was a faster mate.", False
    if has_mate:
        n = MATE_CP - m.cp_after
        return (f"{who} {has} mate in {n}." if n <= NEAR_MATE else "Completely winning."), False
    if brilliant:
        return _brilliant(m, who, leaves), False
    if board.legal_moves.count() == 1:
        return "The only legal move.", False
    if m.cp_after <= -MATE_FROM:
        n = MATE_CP + m.cp_after
        if m.cp_before > -MATE_FROM and row["uci"] != row["best_uci"] and n <= NEAR_MATE and m.reply:
            return f"Allows mate in {n}, starting with {words.numbered(after.fen(), m.reply[:1])}.", True
        return (f"Mate in {n} was already on the board." if n <= NEAR_MATE else "The game is already lost here."), False

    won = _won(m, mine, their)
    if won:
        return won, False
    does = _does(board, m.move) if row["cls"] in ("Best", "Excellent") else None
    if prev is not None and prev["loss"] >= 0.10 and row["cls"] == "Best":
        answer = f"The right answer to {their} {prev['cls'].lower()}"
        return (f"{answer}: it {does}." if does else f"{answer}."), False
    if board.is_castling(m.move):
        return "Castles, and gets the king to safety.", False
    if does:
        return f"{does[0].upper()}{does[1:]}.", False
    win = row["mover_win_after"]
    if win < 10:
        return "The game is already lost here.", False
    if win >= 95:
        return "Completely winning.", False
    if events.phase(row["move_no"], row["non_pawn"]) == "opening" and _develops(board, m.move):
        return f"Develops the {PIECES[board.piece_type_at(m.move.from_square)]}.", False
    if row["cls"] == "Good":
        return "A sound move, though there was a slightly better one.", False
    if win >= 60:
        return f"{who} {keeps} the advantage.", False
    if win >= 40:
        return "Keeps the game level.", False
    best = row["cls"] == "Best"
    return ("The best there is in a difficult position." if best else "Holds on in a difficult position."), False


def _does(board: chess.Board, move: chess.Move) -> str | None:
    """What a move does that anyone can see on the board: a threat it makes, or a piece it brings to safety."""
    if exchange.threatens_mate(board, move):
        return "threatens mate"
    after = board.copy(stack=False)
    after.push(move)
    if attacked := exchange.threats(board, move):
        return f"attacks {_join([_piece_on(after, s) for s in attacked[:2]])}"
    saved = exchange.saves(board, move)
    if saved is None:
        return None
    if saved == move.from_square:
        return f"moves the {PIECES[board.piece_type_at(saved)]} out of danger"
    return f"protects {_piece_on(board, saved)}"


def _piece_on(board: chess.Board, square: chess.Square) -> str:
    return f"the {PIECES[board.piece_type_at(square)]} on {chess.square_name(square)}"


def _brilliant(m: _Move, who: str, leaves: str) -> str:
    takes = [x for x in m.after.legal_moves if m.after.is_capture(x)]
    square = max((x.to_square for x in takes),
                 key=lambda s: events._exchange_gain(m.after.copy(stack=False), s))  # fmt: skip
    piece = PIECES[m.after.piece_type_at(square)]
    # The score already allows for the best reply. When that is not to take, taking is no better for the other side.
    if m.reply and chess.parse_square(m.reply[0][2:4]) != square:
        return f"{who} {leaves} the {piece} to be taken, and taking it does not help."
    return f"{who} {leaves} the {piece} to be taken, and it still works."


def _won(m: _Move, mine: bool, their: str) -> str | None:
    """What the move wins, counted from before the trade it belongs to, or None when it wins nothing."""
    net = m.soon.sure + m.run if m.soon.ply else 0
    if m.capture:
        recapture = m.took_on() == m.move.to_square
        taken = chess.PAWN if m.board.is_en_passant(m.move) else m.board.piece_type_at(m.move.to_square)
        if not m.soon.ply:
            return "Takes back." if recapture else None
        if net >= 2:
            if recapture or m.run:
                return "Takes back, and comes out ahead."
            return f"Wins a {PIECES[taken]}." if net == events.EXCHANGE_VALUES[taken] else "Wins material."
        if net == 1:
            return "Takes back, and comes out a pawn ahead." if recapture or m.run else "Wins a pawn."
        if recapture:
            return "Takes back."
        if net == 0:
            return "Completes an even trade." if m.run else "An even trade."
        return "Gets some of the material back." if m.soon.sure > 0 else None
    forked = exchange.forks(m.board, m.move) if m.row["cls"] in ("Best", "Excellent") else []
    wins = f", which wins {_amount(net)}" if net >= 1 else ""
    if forked:
        return f"Forks {_join([f'the {PIECES[p]}' for p in forked])}{wins}."
    if net < 1:
        return None
    idea = _idea(m.prev, [m.row["uci"], *m.reply], m.cp_after)
    if idea:
        return f"Sets up {idea}{wins}."
    if m.prev is not None and m.prev["loss"] >= 0.10:
        return f"Makes the most of {their} last move and wins {_amount(net)}."
    return None


def _bad(m: _Move) -> str:
    row, board = m.row, m.board
    mine = row["mine"]
    whose, their = ("Your", "them") if mine else ("Their", "you")
    change = f"{whose} win chance went from {round(row['mover_win_before'])}% to {round(row['mover_win_after'])}%."
    if m.cp_before >= MATE_FROM and m.cp_after < MATE_FROM:
        return f"Misses mate in {MATE_CP - m.cp_before}. {change}"
    if m.cp_after <= -MATE_FROM:
        return f"Allows mate in {MATE_CP + m.cp_after}. {change}"
    now, then = m.played.last, m.missed.last
    best = chess.Move.from_uci(row["best_uci"]) if row["best_uci"] else None
    square = m.took_on()
    if best and square is not None and best.to_square == square != m.move.to_square and then > now:
        name = chess.square_name(square)
        return (f"Your opponent took on {name}, and you did not take back. {change}" if mine
                else f"You took on {name}, and they did not take back. {change}")  # fmt: skip
    if then >= 1 and then > now and then > -now:
        idea = _idea(m.prev, m.best, m.cp_before)
        return f"Misses a way to win {_amount(then)}{_with(idea)}. {change}"
    if now <= -1 and now < then:
        idea = _idea(row, m.reply, -m.cp_after)
        return f"Lets {their} win {_amount(-now)}{_with(idea)}. {change}"
    if row["mover_win_before"] >= 60 and row["mover_win_after"] <= 50:
        return f"Gives {'your' if mine else 'their'} advantage away. {change}"
    if best is None:
        return change
    # What kind of move to look for, without giving it away.
    if board.is_castling(best):
        return f"Castling was better. {change}"
    if attacked := _still_attacked(m, best):
        return f"{whose} {attacked} was under attack. {change}"
    if m.reply and (threat := _new_threat(m)):
        return f"{threat} {change}"
    if (idea := _does(board, best)) and not idea.startswith("moves"):
        verb, rest = idea.split(" ", 1)
        return f"There was a move that {PAST[verb]} {rest}. {change}"
    traits = events.move_traits(board, best)
    if events.phase(row["move_no"], row["non_pawn"]) == "opening" and _develops(board, best):
        return f"There was a piece still to develop. {change}"
    kind = "a check" if traits["check"] else "a capture" if traits["capture"] else "a quiet move"
    return f"There was {kind} that was better. {change}"


def _new_threat(m: _Move) -> str | None:
    """The reply the move allows, when the reply attacks something and would not have done so without the move."""
    reply = chess.Move.from_uci(m.reply[0])
    does = _does(m.after, reply)
    if does is None or not does.startswith(("attacks", "threatens")) or m.board.is_check():
        return None
    without = m.board.copy(stack=False)
    without.turn = not m.me
    without.ep_square = None
    name = words.numbered(m.after.fen(), m.reply[:1])
    allowed = reply not in without.legal_moves or _does(without, reply) != does
    return f"{'Allows' if allowed else 'Does nothing about'} {name}, which {does}."


def _still_attacked(m: _Move, best: chess.Move) -> str | None:
    """The piece the better move would have saved, when it could be taken at a loss before and after the move played."""
    if m.board.is_check() or m.move.from_square == best.from_square:
        return None
    theirs = m.board.copy(stack=False)
    theirs.turn = not m.me
    theirs.ep_square = None
    if not all(events._exchange_gain(b.copy(stack=False), best.from_square) > 0 for b in (theirs, m.after)):
        return None
    return f"{PIECES[m.board.piece_type_at(best.from_square)]} on {chess.square_name(best.from_square)}"


def _develops(board: chess.Board, move: chess.Move) -> bool:
    piece = board.piece_at(move.from_square)
    home = 0 if board.turn == chess.WHITE else 7
    return (piece is not None and piece.piece_type in (chess.KNIGHT, chess.BISHOP)
            and chess.square_rank(move.from_square) == home and chess.square_rank(move.to_square) != home)  # fmt: skip


def book_names(ucis: list[str]) -> list[str | None]:
    """The name of the opening each move is still part of, None once the game has left the book."""
    from chess_coach import openings

    try:
        book = openings.book()
    except openings.BookMissingError:
        return [None] * len(ucis)
    out: list[str | None] = []
    for i in range(1, len(ucis) + 1):
        if not book.is_book(ucis[:i]):
            break
        named = book.deepest_name(ucis[:i])
        out.append(named.name if named else None)
    return out + [None] * (len(ucis) - len(out))


def comments(rows: list[dict], ending: str | None = None) -> list[dict]:
    """For a whole game, in order. `ending` says how it ended when the last move does not show it.

    A game that did not start from the usual position has no book."""
    usual = bool(rows) and rows[0]["ply"] == 1 and rows[0]["fen_before"].split(" ")[0] == chess.STARTING_BOARD_FEN
    names = book_names([r["uci"] for r in rows]) if usual else [None] * len(rows)
    out = [comment(rows, i, names[i] if r["cls"] not in BAD else None, ending) for i, r in enumerate(rows)]
    # The answer to a mistake is where the mistake shows, so a review that stops at one stops at the other.
    for i in range(1, len(rows)):
        if rows[i]["cls"] == "Best" and rows[i - 1]["cls"] in ("Mistake", "Blunder"):
            out[i]["stop"] = True
    return out
