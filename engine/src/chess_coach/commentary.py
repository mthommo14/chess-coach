"""One plain sentence for every move of an analysed game, as the review shows them one at a time.

Fixed rules over what is already stored: the move's label, Stockfish's line before it and Stockfish's line after it.
Nothing is searched and no model is asked, so the same game always reads the same. A sentence only claims what the
stored line shows: material counts as won when the line ends, at a quiet point, with more of it than before the move.
"""

import chess

from chess_coach import events, tagger, words
from chess_coach.stockfish import MATE_CP

MATE_FROM = MATE_CP - 1000
BAD = ("Inaccuracy", "Mistake", "Blunder")
SHOWN_PLIES = 5  # how much of a line the review plays out
# A brilliant move leaves at least this much to be taken, is (nearly) Stockfish's choice, and the game was still open.
OFFERED = 2
BRILLIANT_LOSS = 0.02
DECIDED = 97.0
SOON = 4  # plies: a quiet move only gets the credit for what is won about at once

PIECES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
          chess.QUEEN: "queen", chess.KING: "king"}  # fmt: skip


def material(board: chess.Board, color: chess.Color) -> int:
    """`color`'s material less the other side's, in pawns."""
    return sum(v * (len(board.pieces(p, color)) - len(board.pieces(p, not color)))
               for p, v in events.EXCHANGE_VALUES.items())  # fmt: skip


def gain(board: chess.Board, line: list[str], color: chess.Color) -> int:
    """What `color` wins over `line`, measured at its last quiet point: after a move the next move does not take back.

    A line that ends on a capture proves nothing about that capture, so it is left out.
    """
    b = board.copy(stack=False)
    start, found = material(b, color), 0
    for i, uci in enumerate(line):
        b.push(chess.Move.from_uci(uci))
        following = chess.Move.from_uci(line[i + 1]) if i + 1 < len(line) else None
        if following is not None and not b.is_capture(following):
            found = material(b, color) - start
    return found


def offered(after: chess.Board) -> int:
    """The most the side to move can win by simply taking something, each side trading as it likes."""
    squares = {m.to_square for m in after.legal_moves if after.is_capture(m)}
    return max((events._exchange_gain(after.copy(stack=False), s) for s in squares), default=0)


def is_brilliant(row: dict, after: chess.Board) -> bool:
    if row["loss"] >= BRILLIANT_LOSS or row["mover_win_after"] < 50 or row["mover_win_before"] >= DECIDED:
        return False
    board = chess.Board(row["fen_before"])
    # Something already lost before the move was not offered by it, and a capture paid for what it leaves behind.
    if board.is_capture(chess.Move.from_uci(row["uci"])) or board.is_check():
        return False
    return offered(after) >= OFFERED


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


def comment(row: dict, prev: dict | None, nxt: dict | None, book: str | None) -> dict:
    """`mark`, `comment`, and the lines to play out: `best_line` from before the move, `reply_line` from after it."""
    board = chess.Board(row["fen_before"])
    me = board.turn
    mine = row["mine"]
    sign = 1 if me == chess.WHITE else -1
    move = chess.Move.from_uci(row["uci"])
    after = board.copy()
    after.push(move)
    best = events.line_ucis(row["fen_before"], row["best_line"])
    reply = events.line_ucis(nxt["fen_before"], nxt["best_line"]) if nxt else []
    cp_before, cp_after = sign * row["eval_before_cp"], sign * row["eval_after_cp"]
    slip = row["cls"] in BAD and (mine or row["cls"] != "Inaccuracy")
    brilliant = not book and is_brilliant(row, after)
    text = _text(row, prev, board, move, after, best, reply, cp_before, cp_after, book, brilliant)
    return {
        "mark": "book" if book else "brilliant" if brilliant else None,
        "comment": text,
        "best_line": _moves(row["fen_before"], best[:SHOWN_PLIES]) if row["uci"] != row["best_uci"] else [],
        "reply_line": _moves(after.fen(), reply[:SHOWN_PLIES]),
        # Where a review stops when the player presses Next: what decided the game, and what there is to learn from.
        "stop": bool(brilliant or slip or after.is_game_over() or nxt is None),
    }  # fmt: skip


def _text(row, prev, board, move, after, best, reply, cp_before, cp_after, book, brilliant) -> str:
    me, mine = board.turn, row["mine"]
    who, their = ("You", "them") if mine else ("Your opponent", "you")
    whose = "Your" if mine else "Their"
    keeps, has, leaves = ("keep", "have", "leave") if mine else ("keeps", "has", "leaves")
    if after.is_checkmate():
        return "Checkmate."
    if after.is_stalemate():
        return "Stalemate: there is no legal move, so the game is drawn."
    if book:
        return f"A book move: {book}."

    if row["cls"] in BAD:
        return _bad(row, prev, board, after, best, reply, cp_before, cp_after, whose, their)

    if cp_after >= MATE_FROM:
        n = MATE_CP - cp_after
        return f"{who} {has} mate in {n}." if n else "Checkmate."
    if brilliant:
        still = "winning" if row["mover_win_after"] >= 80 else "better" if row["mover_win_after"] >= 58 else "fine"
        are = "are" if mine else "is"
        return f"{who} {leaves} material to be taken, and {are} still {still} if it is."
    if board.legal_moves.count() == 1:
        return "The only legal move."
    if cp_after <= -MATE_FROM:
        n = MATE_CP + cp_after
        return f"Mate in {n} was already on the board. Nothing stops it."

    capture = board.is_capture(move)
    took_back = capture and prev is not None and prev["uci"][2:4] == row["uci"][2:4] and "x" in prev["san"]
    line = [row["uci"], *reply]
    won = gain(board, line if capture else line[:SOON], me)
    if took_back:
        return "Takes back."
    if won >= 1:
        idea = None if capture else _idea(prev, line, cp_after)
        if idea:
            return f"{who} set{'' if mine else 's'} up {idea}, which wins {_amount(won)}."
        if capture:
            return f"Wins {_amount(won)}."
        if prev is not None and prev["loss"] >= 0.10:
            return f"Makes the most of {'their' if mine else 'your'} last move and wins {_amount(won)}."
    if prev is not None and prev["loss"] >= 0.10 and row["cls"] == "Best":
        return f"The right answer to {'their' if mine else 'your'} {prev['cls'].lower()}."
    if board.is_castling(move):
        return "Castles, and gets the king to safety."
    if events.phase(row["move_no"], row["non_pawn"]) == "opening" and _develops(board, move):
        return f"Develops the {PIECES[board.piece_type_at(move.from_square)]}."
    win = row["mover_win_after"]
    if row["cls"] == "Good":
        return "A sound move, though there was a slightly better one."
    if win >= 60:
        return f"{who} {keeps} the advantage."
    if win >= 40:
        return "Keeps the game level."
    return "The best there is in a difficult position." if row["cls"] == "Best" else "Holds on in a difficult position."


def _bad(row, prev, board, after, best, reply, cp_before, cp_after, whose, their) -> str:
    me, mine = board.turn, row["mine"]
    change = f"{whose} win chance went from {round(row['mover_win_before'])}% to {round(row['mover_win_after'])}%."
    if cp_before >= MATE_FROM and cp_after < MATE_FROM:
        return f"Misses mate in {MATE_CP - cp_before}. {change}"
    if cp_after <= -MATE_FROM:
        return f"Allows mate in {MATE_CP + cp_after}. {change}"
    now = gain(board, [row["uci"], *reply], me)
    then = gain(board, best, me)
    if now <= -1 and now < then:
        idea = _idea(row, reply, -cp_after)
        return f"Lets {their} win {_amount(-now)}{f' with {idea}' if idea else ''}. {change}"
    if then >= 1 and then > now:
        idea = _idea(prev, best, cp_before)
        return f"Misses a way to win {_amount(then)}{f' with {idea}' if idea else ''}. {change}"
    if row["mover_win_before"] >= 60 and row["mover_win_after"] <= 50:
        return f"Gives {'your' if mine else 'their'} advantage away. {change}"
    if not row["best_uci"]:
        return change
    # What kind of move to look for, without giving it away.
    traits = events.move_traits(board, chess.Move.from_uci(row["best_uci"]))
    kind = "a check" if traits["check"] else "a capture" if traits["capture"] else "a quiet move"
    return f"There was {kind} that was better. {change}"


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


def comments(rows: list[dict]) -> list[dict]:
    """For a whole game, in order. A game that did not start from the usual position has no book."""
    usual = bool(rows) and rows[0]["ply"] == 1 and rows[0]["fen_before"].split(" ")[0] == chess.STARTING_BOARD_FEN
    names = book_names([r["uci"] for r in rows]) if usual else [None] * len(rows)
    return [comment(r, rows[i - 1] if i else None, rows[i + 1] if i + 1 < len(rows) else None,
                    names[i] if r["cls"] not in BAD else None)
            for i, r in enumerate(rows)]  # fmt: skip
