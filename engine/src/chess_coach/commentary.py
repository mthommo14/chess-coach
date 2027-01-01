"""One plain sentence for every move of an analysed game, as the review shows them one at a time.

Fixed rules over what is already stored: the move's label, Stockfish's line before it and Stockfish's line after it.
Nothing is searched and no model is asked, so the same game always reads the same. A sentence only claims what the
stored line shows: material counts as won only where the line has settled (see `exchange.py`), counted from before the
trade the move belongs to. What a better move would have won, and what a move loses, has to agree with the score too.
"""

import re
from dataclasses import dataclass
from functools import cached_property
from itertools import pairwise
from typing import NamedTuple

import chess

from chess_coach import events, exchange, motifs, passed, tagger, words
from chess_coach.classify import LOSING, WINNING
from chess_coach.stockfish import MATE_CP, MATE_FROM, chance, told_from

BAD = ("Inaccuracy", "Mistake", "Blunder")
SHOWN_PLIES = 5  # how much of a line the review plays out, or more when the sentence is about something later
SOON = 6  # plies: a quiet move only gets the credit for what is won about at once
CLEAR = 7  # plies: a wrong answer runs into what is lost by then, or into more than a pawn later on
PAST = {"attacks": "attacked", "threatens": "threatened", "protects": "protected"}
FOR_LESS = 2  # pawns: a piece given for this much less is a sacrifice, and a rook for a rook is a trade
A_PIECE = 3  # pawns
GOOD_ONES = 2  # moments of a review that are no mistakes
NEAR_MATE = 5  # a longer mate is a won game to a club player, not a mate to look for
BIG_FALL = 0.20  # of the win chance: more than a move costs that loses nothing
PER_PAWN = 400  # centipawns: a move that costs more than this for each pawn it loses is bad for another reason
DECIDED = 1000  # centipawns: how much more than this a side is ahead makes no difference
FEW = 10  # pawns' worth of pieces, of both sides: where there is no more than a rook each, a pawn can decide the game

PIECES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
          chess.QUEEN: "queen", chess.KING: "king"}  # fmt: skip
ONE_PIECE = tuple(f"a {name}" for name in ("knight", "bishop", "rook", "queen"))


@dataclass(frozen=True)
class _Sides:
    """What a sentence about a move calls the side that played it, and the other one."""

    who: str
    they: str  # the same side again, inside a sentence
    own: str  # whose
    other: str
    their: str  # whose, of the other side
    them: str
    one: bool  # its verbs end in an s

    def do(self, verb: str) -> str:
        return ("has" if verb == "have" else f"{verb}s") if self.one else verb


_PLAYER = _Sides("You", "you", "your", "Your opponent", "their", "them", False)
_OPPONENT = _Sides("Your opponent", "they", "their", "You", "your", "you", True)
_WHITE = _Sides("White", "White", "White's", "Black", "Black's", "Black", True)
_BLACK = _Sides("Black", "Black", "Black's", "White", "White's", "White", True)


def _moves(fen: str, ucis: list[str]) -> list[dict]:
    board, out = chess.Board(fen), []
    for uci in ucis:
        move = chess.Move.from_uci(uci)
        out.append({"uci": uci, "san": board.san(move)})
        board.push(move)
    return out


def _idea(lead: dict | None, line: list[str], cp: int) -> str | None:
    """The tactic that wins the material in a line, which was set up by `lead`, the move before it."""
    if lead is None:
        return None
    themes = tagger.tag_line(lead["fen_before"], lead["uci"], events.theme_line(line, cp >= MATE_FROM),
                             tagger.MATE_CP if cp >= MATE_FROM else cp, drop_length_tags=True)  # fmt: skip
    board = chess.Board(lead["fen_before"])
    board.push_uci(lead["uci"])
    return words.ideas(motifs.winning(board, line, themes), limit=1)


def _amount(points: int) -> str:
    return "a pawn" if points == 1 else "material"


def _with(idea: str | None) -> str:
    return "" if idea is None else f" by {idea}" if idea.split()[0].endswith("ing") else f" with {idea}"


def _join(names: list[str]) -> str:
    return " and ".join(names)


def comment(
    rows: list[dict],
    i: int,
    book: str | None = None,
    ending: str | None = None,
    *,
    others: bool = False,
    set_up: bool = False,
) -> dict:
    """`mark`, `comment`, and the lines to play out: `best_line` from before the move, `reply_line` from after it.
    A game of `others` is told of White and Black, and no move of it is the player's. One that is `set_up` began from
    another position than the usual one.

    Whether a move is brilliant takes a search (`brilliant.judge`), so the row says so: its `brilliant` is what
    `brilliant.describe` gives, and `missed_brilliant` the same for Stockfish's choice."""
    row, nxt = rows[i], rows[i + 1] if i + 1 < len(rows) else None
    mine = row["mine"]
    move = _Move(rows, i, others, set_up)
    brilliant = None if book else row.get("brilliant")
    text, mate = _text(move, book, brilliant)
    if nxt is None and ending and not move.after.is_game_over():
        text = f"{text} {ending}"
    slip = row["cls"] in BAD and (mine or row["cls"] != "Inaccuracy")
    shown = max(SHOWN_PLIES, move.played.ply - 1)
    shown_best = max(SHOWN_PLIES, move.missed.ply if move.kept else 0)
    return {
        "mark": "book" if book else mate or ("brilliant" if brilliant else None),
        "brilliant": brilliant,
        "comment": text,
        "best_line": _moves(row["fen_before"], move.best[:shown_best]) if row["uci"] != row["best_uci"] else [],
        "reply_line": _moves(move.after.fen(), move.reply[:shown]),
        # Where a review stops when the player presses Next: what decided the game, and what there is to learn from.
        "stop": bool(
            brilliant
            or slip
            or (mate and mine)
            or text.endswith(NOTHING_BETTER)
            or move.after.is_game_over()
            or nxt is None
        ),
    }


class _Move:
    """One move with the lines around it, and what each of them wins."""

    def __init__(self, rows: list[dict], i: int, others: bool = False, set_up: bool = False):
        row = rows[i]
        self.set_up = set_up
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        self.row = row
        self.prev = rows[i - 1] if i else None
        self.board = chess.Board(row["fen_before"])
        self.me = self.board.turn
        self.sides = (_WHITE if self.me else _BLACK) if others else _PLAYER if row["mine"] else _OPPONENT
        self.move = chess.Move.from_uci(row["uci"])
        self.after = self.board.copy()
        self.after.push(self.move)
        self.best = events.line_ucis(row["fen_before"], row["best_line"])
        self.reply = events.line_ucis(nxt["fen_before"], nxt["best_line"]) if nxt else []
        sign = 1 if self.me == chess.WHITE else -1
        self.cp_before, self.cp_after = sign * row["eval_before_cp"], sign * row["eval_after_cp"]
        if nxt is None and row["cls"] in BAD:
            self.reply = events.last_answer(self.board, self.move, self.cp_after)
        self.unsearched = nxt is None and bool(self.reply)
        self.capture = self.board.is_capture(self.move)
        made, best = self.made_on(), row["best_uci"]
        takes = best if best and made == chess.Move.from_uci(best).to_square else row["uci"]
        earlier = ((r["fen_before"], r["uci"]) for r in reversed(rows[:i]))
        began, self.trade = exchange.led_up(row["fen_before"], takes, earlier, anywhere=True)
        self.before_run = chess.Board(began)
        # What the trade had already cost or won when this move was made.
        self.run = exchange.balance(self.board, self.me) - exchange.balance(self.before_run, self.me)

    # Counting along a line is most of the work of a review, so each count waits until a sentence needs it.
    @cached_property
    def played(self) -> exchange.Swing:
        count = exchange.played_out if self.unsearched else exchange.swing
        return count(self.board, [self.row["uci"], *self.reply], self.me)

    @cached_property
    def soon(self) -> exchange.Swing:
        """`played` for a capture; otherwise only what the move wins at once."""
        line = [self.row["uci"], *self.reply]
        return self.played if self.capture else exchange.swing(self.board, line[:SOON], self.me)

    @cached_property
    def missed(self) -> exchange.Swing:
        return exchange.swing(self.board, self.best, self.me)

    @cached_property
    def kept(self) -> bool:
        """Whether the score of Stockfish's choice bears out what its line wins, if it wins anything."""
        return self.missed.last < 1 or exchange.borne_out(self.board, self.best, self.me, self.cp_before)

    @cached_property
    def then(self) -> int:
        """What Stockfish's choice wins, and 0 where that is not kept. Winning back what the trade has just cost is not
        a win."""
        won = self.missed.last + min(self.run, 0) if self.missed.ply else 0
        return won if won < 1 or self.kept else 0

    @cached_property
    def now(self) -> int:
        """What the move wins, or below 0 what it loses. Giving back what the trade has just won is not a loss. One that
        the score does not bear out counts only where the move cost as much, give or take a pawn."""
        won = self.played.last + max(self.run, 0) if self.played.ply else 0
        if won > -1 or (self.cp_before - self.cp_after) / 100 > -won - 1:
            return won
        line = [self.row["uci"], *self.reply]
        return won if exchange.borne_out(self.board, line, not self.me, -self.cp_after) else 0

    def haul(self, line: list[str], ply: int, color: chess.Color, whole_trade: bool) -> str:
        """What `color` has won after `ply` moves of `line`, counted from before the trade when `whole_trade`."""
        start, before = (self.before_run, self.trade) if whole_trade else (self.board, [])
        return exchange.won(start, [*before, *line[:ply]], color)

    @property
    def taken(self) -> str:
        """What a capture takes: the piece that stood there, or a pawn in passing. A queen that was a pawn a move ago is
        a new one."""
        piece = PIECES[self.board.piece_type_at(self.move.to_square) or chess.PAWN]
        return f"new {piece}" if self.made_on() == self.move.to_square else piece

    def develops(self, move: chess.Move) -> bool:
        """Whether `move`, played here, brings out a piece in the opening."""
        part = events.phase(self.row["move_no"], self.row["non_pawn"], self.set_up)
        return part == "opening" and _develops(self.board, move)

    def took_on(self) -> chess.Square | None:
        """The square the other side has just captured on."""
        return chess.parse_square(self.prev["uci"][2:4]) if self.prev and "x" in self.prev["san"] else None

    def made_on(self) -> chess.Square | None:
        """The square where a pawn of the other side has just become a piece, without taking anything."""
        last = chess.Move.from_uci(self.prev["uci"]) if self.prev else None
        return last.to_square if last and last.promotion and self.took_on() is None else None


def _text(m: _Move, book: str | None, brilliant: dict | None) -> tuple[str, str | None]:
    """The sentence, and `missed_mate` or `allowed_mate` when that is what matters although the label is not a bad one:
    in a game that is already won or lost, a mate hardly changes the win chance."""
    row, prev, board, after, sides = m.row, m.prev, m.board, m.after, m.sides
    if after.is_checkmate():
        return "Checkmate.", None
    if after.is_stalemate():
        return "Stalemate: there is no legal move, so the game is drawn.", None
    if book:
        return f"A book move: {book}.", None
    if row["cls"] in BAD:
        return _bad(m), None
    if brilliant:
        return _brilliant(m, brilliant), None

    had, has_mate = m.cp_before >= MATE_FROM, m.cp_after >= MATE_FROM
    if had and MATE_CP - m.cp_before == 1:
        return "Misses mate in 1.", "missed_mate"
    slower = not has_mate or m.cp_after <= m.cp_before
    if had and row["uci"] != row["best_uci"] and slower and MATE_CP - m.cp_before <= NEAR_MATE:
        return "Still winning, but there was a faster mate.", None
    if has_mate:
        n = MATE_CP - m.cp_after
        return (f"{sides.who} {sides.do('have')} mate in {n}." if n <= NEAR_MATE else "Completely winning."), None
    if board.legal_moves.count() == 1:
        return "The only legal move.", None
    if m.cp_after <= -MATE_FROM:
        n = MATE_CP + m.cp_after
        if m.cp_before > -MATE_FROM and row["uci"] != row["best_uci"] and n <= NEAR_MATE and m.reply:
            return f"Allows mate in {n}, starting with {words.numbered(after.fen(), m.reply[:1])}.", "allowed_mate"
        return (f"Mate in {n} was already on the board." if n <= NEAR_MATE else "The game is already lost here."), None

    won = _won(m)
    if won:
        return won, None
    if row["cls"] == "Best" and (given := _given_up(m)):
        return f"Gives {given}{NOTHING_BETTER}", None
    does = what_it_does(board, m.move) if row["cls"] in ("Best", "Excellent") else None
    if prev is not None and prev["loss"] >= 0.10 and row["cls"] == "Best":
        answer = f"The right answer to {sides.their} {prev['cls'].lower()}"
        return (f"{answer}: it {does}." if does else f"{answer}."), None
    if board.is_castling(m.move):
        return "Castles, and gets the king to safety.", None
    if does:
        return f"{does[0].upper()}{does[1:]}.", None
    win = row["mover_win_after"]
    if win < 10:
        return "The game is already lost here.", None
    if win >= 95:
        return "Completely winning.", None
    if m.develops(m.move):
        return f"Develops the {PIECES[board.piece_type_at(m.move.from_square)]}.", None
    if row["cls"] == "Good":
        return f"Fine, though Stockfish prefers {words.numbered(board.fen(), [row['best_uci']])}.", None
    if win >= 60:
        return f"{sides.who} {sides.do('keep')} the advantage.", None
    if win >= 40:
        return "Keeps the game level.", None
    best = row["cls"] == "Best"
    return ("The best there is in a difficult position." if best else "Holds on in a difficult position."), None


def what_it_does(board: chess.Board, move: chess.Move) -> str | None:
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


def _brilliant(m: _Move, found: dict) -> str:
    who = m.sides.who
    n = MATE_CP - m.cp_after
    mate = f"it is mate in {n}" if 0 < n <= NEAR_MATE else None
    if found["gives"] is None:
        text = f"{who} {m.sides.do('make')} a {PIECES[m.after.piece_type_at(m.move.to_square)]} and not a queen"
        return f"{text}, and {mate or 'nothing else is as good'}."
    text = f"{who} {m.sides.do('leave')} the {found['gives']} to be taken"
    # The score already allows for the best reply. When that is not to take, taking is no better for the other side.
    if mate is None and m.reply and m.reply[0][2:4] != found["square"]:
        return f"{text}, and taking it does not help."
    return f"{text}, and {mate or 'it still works'}."


def _won(m: _Move) -> str | None:
    """What the move wins, counted from before the trade it belongs to, or None when it wins nothing."""
    net = m.soon.sure + m.run if m.soon.ply else 0
    # One capture follows another on any square: only on the same one is it taking back.
    recapture = m.took_on() == m.move.to_square
    there = "" if m.board.is_en_passant(m.move) else f" on {chess.square_name(m.move.to_square)}"
    takes = "Takes back" if recapture else f"Takes the {m.taken}{there}"
    only = f"{takes}." if recapture or m.made_on() == m.move.to_square else None
    if m.capture and net >= 1 and m.row["uci"] == m.row["best_uci"] and m.missed.ply and m.missed.sure + m.run < 1:
        # Stockfish's line from before the move already shows the material going back.
        return only
    line = [m.row["uci"], *m.reply]
    haul = m.haul(line, m.soon.ply, m.me, True) if m.soon.first == m.soon.last else _amount(net)
    if m.capture:
        if not m.soon.ply:
            return only
        if net >= 1 and not (recapture or m.run):
            return f"Wins {haul if net >= 2 else 'a pawn'}."
        if net >= 1:
            return f"{takes}, and comes out {'ahead' if net >= 2 else 'a pawn ahead'}."
        if only:
            return only
        if m.soon.first * m.soon.last < 0:
            # No trade: what it costs comes back with more, or what it takes is paid for later.
            pays = m.soon.last > 0 and exchange.borne_out(m.board, line, m.me, m.cp_after)
            return f"Wins {m.haul(line, m.soon.ply, m.me, True)}." if pays and not m.run else None
        if net == 0 and m.soon.first + m.run > 0:
            # Nothing was traded: it is taken for nothing, and as much goes back somewhere else.
            alone = not m.run and m.soon.first == exchange.VALUES[m.board.piece_type_at(m.move.to_square) or chess.PAWN]
            return f"Takes a {m.taken}, which is won back later." if alone and m.soon.last == 0 else None
        if net == 0:
            return "Completes an even trade." if m.run else "An even trade."
        if m.soon.sure <= 0:
            return None
        return f"Gets {'the' if m.soon.last + m.run >= 0 else 'some of the'} material back."
    forked = exchange.forks(m.board, m.move) if m.row["cls"] in ("Best", "Excellent") else []
    wins = f", which wins {haul}" if net >= 1 else ""
    if forked:
        return f"Forks {_join([f'the {PIECES[p]}' for p in forked])}{wins}."
    if net < 1:
        return None
    if m.move.promotion:
        stays = exchange.new_pieces(m.board, line[: m.soon.ply], m.me)
        return f"The pawn becomes a {PIECES[m.move.promotion]}{'' if stays else wins}."
    if idea := _idea(m.prev, line, m.cp_after):
        return f"Wins {haul}{_with(idea)}."  # the move itself can be the fork or the pin
    if m.prev is not None and m.prev["loss"] >= 0.10:
        return f"Makes the most of {m.sides.their} last move and wins {haul}."
    return None


NOTHING_BETTER = ", and nothing is better."


def _given_up(m: _Move) -> str | None:
    """`your bishop for a pawn`, for a move that offers a piece for less, when Stockfish's reply takes it. In the middle
    of a trade that is only one more capture."""
    piece = m.after.piece_type_at(m.move.to_square)
    if m.run or not m.reply or m.reply[0][2:4] != m.row["uci"][2:4] or piece == chess.PAWN or m.move.promotion:
        return None
    took = exchange.balance(m.after, m.me) - exchange.balance(m.board, m.me)
    if exchange.gain(m.after.copy(stack=False), m.move.to_square) - took < FOR_LESS:
        return None
    given = f"{m.sides.own} {PIECES[piece]}"
    return f"{given} for {exchange.haul(m.board, m.after, m.me)}" if took else given


def _how_bad(row: dict, own: str) -> str | None:
    """What a move does to a game that was good for its side, from the two win chances. `own` is whose."""
    before, after = row["mover_win_before"], row["mover_win_after"]
    if before < 60 or after > 50:
        return None
    if after > 40:
        return "Turns a won game into a level one." if before >= WINNING else f"Gives {own} advantage away."
    return f"Turns a {'won' if before >= WINNING else 'good'} game into a {'lost' if after <= LOSING else 'bad'} one."


def _bad(m: _Move) -> str:
    row, board, sides = m.row, m.board, m.sides
    whose = f"{sides.own[0].upper()}{sides.own[1:]}"
    change = f"{whose} win chance went from {chance(told_from(board, m.cp_before))}% to {chance(m.cp_after)}%."
    then, now = m.then, m.now
    if m.cp_before >= MATE_FROM and m.cp_after < MATE_FROM:
        lost = f", and {_lets(m, sides.them, 'lets')}" if now <= -3 else ""
        return f"Misses mate in {MATE_CP - m.cp_before}{lost}. {change}"
    if m.cp_after <= -MATE_FROM:
        return f"Allows mate in {MATE_CP + m.cp_after}. {change}"
    best = chess.Move.from_uci(row["best_uci"]) if row["best_uci"] else None
    made = m.made_on()
    square = m.took_on() if made is None else made
    if best and square is not None and best.to_square == square != m.move.to_square and m.missed.last > m.played.last:
        name = chess.square_name(square)
        if made is None:
            return f"{sides.other} took on {name}, and {sides.they} did not take back. {change}"
        piece = PIECES[board.piece_type_at(square)]
        return f"{sides.other} made a {piece} on {name}, and {sides.they} did not take it. {change}"
    if then >= 1 and then > now and then > -now:
        idea = _idea(m.prev, m.best, m.cp_before)
        return f"Misses a way to win {m.haul(m.best, m.missed.ply, m.me, m.run < 0)}{_with(idea)}. {change}"
    if runs := _lets_a_pawn_run(m):
        return f"{runs}. {change}"
    if now <= -1 and now < then:
        return f"{_lets(m, sides.them, 'Lets')}. {change}"
    if turned := _how_bad(row, sides.own):
        return f"{turned} {change}"
    if best is None:
        return change
    # What kind of move to look for, without giving it away.
    if board.is_castling(best):
        return f"Castling was better. {change}"
    if attacked := _still_attacked(m, best):
        return f"{whose} {attacked} was under attack. {change}"
    if m.reply and (threat := _new_threat(m)):
        return f"{threat} {change}"
    if (idea := what_it_does(board, best)) and not idea.startswith("moves"):
        verb, rest = idea.split(" ", 1)
        return f"There was a {'capture' if board.is_capture(best) else 'move'} that {PAST[verb]} {rest}. {change}"
    traits = events.move_traits(board, best)
    if m.develops(best):
        return f"There was a piece still to develop. {change}"
    kind = "a check" if traits["check"] else "a capture" if traits["capture"] else "a quiet move"
    return f"There was {kind} that was better. {change}"


class RunsInto(NamedTuple):
    """What there is to say about a wrong answer."""

    comment: str
    plies: int  # how many moves of the line, the answer included, it takes to see what is said
    why: str | None  # the reason for the fall alone, without what it comes to. None when there is none to give


def runs_into(rows: list[dict], i: int, *, numbers: bool = True) -> RunsInto:
    """What is wrong with a wrong answer, for a player who is still looking for the right one: what it allows or leaves
    undone, and of the right one only that there was a mate or something to win. With the other side's last move before
    it in `rows`, a piece that was taken and not taken back is counted too.
    `numbers` is False for a player who is new and reads none."""
    m = _Move(rows, i)
    row = m.row
    if m.after.is_checkmate():
        return RunsInto("Checkmate.", 1, "Checkmate.")
    if m.after.is_stalemate():
        drawn = "Stalemate: there is no legal move, so the game is drawn."
        return RunsInto(drawn, 1, drawn)
    # Only where it would end: what it was tells how much there is to find.
    change = f" Your win chance would be {chance(m.cp_after)}%." if numbers else ""
    if missed := _missed_mate(m):
        damage = _damage(m, A_PIECE)
        if damage is None:
            return RunsInto(missed, 2, missed)
        if damage[0].startswith("Takes "):  # what it takes is said there
            missed = missed[missed.index("There was") :]
        why = f"{missed} {damage[0]}"
        return RunsInto(why + change, damage[1], why)
    if row["cls"] == "Best":
        return RunsInto("Stockfish likes this move as much as any, but it is not the answer here.", 2, None)
    if row["cls"] not in BAD:
        return RunsInto("Not a bad move, but there is a better one.", 2, None)
    if reason := _damage(m) or _allowed(m):
        return RunsInto(reason[0] + change, reason[1], reason[0])
    return RunsInto((_how_bad(row, "your") or _worse(row)) + change, 2, None)


def _worse(row: dict) -> str:
    """How bad a move is that has no reason to give and turns nothing around."""
    small = row["loss"] < BIG_FALL
    return "Loses nothing at once, but it is not strong enough." if small else "Leaves you much worse off."


def _missed_mate(m: _Move) -> str | None:
    """ "That takes a bishop. There was checkmate." for a move that lets a near mate go or mates later."""
    n = MATE_CP - m.cp_before
    if n > NEAR_MATE or m.cp_after > m.cp_before:
        return None
    there = "There was checkmate." if n == 1 else f"There was mate in {n}."
    return f"That takes a {m.taken}. {there}" if m.capture else there


def _damage(m: _Move, least: int = 1) -> tuple[str, int] | None:
    """The mate or the material that a wrong answer costs, and how many moves of the line it takes to see it. What it
    loses counts from `least` pawns on, and what the right one would have won only without that."""
    if m.cp_after <= -MATE_FROM:
        n = MATE_CP + m.cp_after
        return f"Allows mate in {n}.", 1 + 2 * n
    if runs := _lets_a_pawn_run(m):
        return f"{runs}.", 2 * passed.NEAR + 2
    soon = exchange.swing(m.board, [m.row["uci"], *m.reply][:CLEAR], m.me)
    lost = m.played if soon.last > -1 and m.played.last <= -2 else soon
    lost = lost if lost.ply else _taken_at_once(m)
    loses, wins = -lost.last, max(m.missed.last, 0)
    # Where the right move wins back what they just took, or gives something up, only what goes beyond that is lost.
    back = min(wins, -m.run) if m.took_on() is not None else 0
    more = loses > max(back, -m.missed.last)
    # What a good move gives up is not lost, so all that this one loses counts.
    points = wins + loses if m.cp_before > 0 else m.missed.last + loses
    a_reason = _explains(m, points) or (loses >= FOR_LESS and _loses_a_piece(m, lost.ply))
    # A piece is a reason of its own, and less than that only when the right move does not win more.
    if more and a_reason and loses >= min(max(least, wins), A_PIECE):
        return _taken(m, lost.ply)
    if least > 1:
        return None
    if _explains(m, m.missed.last - soon.last) and (undone := _left_undone(m, soon)):
        return undone
    return _taken(m, lost.ply) if more and _explains(m, loses) else None


def _taken(m: _Move, ply: int) -> tuple[str, int]:
    return f"{_lets(m, 'them', 'Lets', ply)}.", ply


def _taken_at_once(m: _Move) -> exchange.Swing:
    """The piece that the reply takes, for a line that never comes to a quiet point."""
    if not m.reply:
        return exchange.Swing()
    b, had = m.after.copy(stack=False), exchange.balance(m.board, m.me)
    taken = exchange.gain(b, chess.parse_square(m.reply[0][2:4])) - exchange.balance(b, m.me) + had
    for uci in m.reply[:2]:
        b.push_uci(uci)
    # The player's next move can take as much somewhere else.
    if min(taken, had - exchange.balance(b, m.me)) < A_PIECE:
        return exchange.Swing()
    return exchange.Swing(last=-taken, ply=2)


def _explains(m: _Move, points: int) -> bool:
    """Whether losing so many pawns is what makes a move as bad as it is. A piece always does, and so does a pawn where
    there are few pieces."""
    if points <= 0 or points >= A_PIECE or m.row["non_pawn"] <= FEW:
        return points > 0
    return min(m.cp_before, DECIDED) - max(m.cp_after, -DECIDED) <= points * PER_PAWN


def _loses_a_piece(m: _Move, ply: int) -> bool:
    won = m.haul([m.row["uci"], *m.reply], ply, not m.me, False).partition(" for ")[0]
    return not re.fullmatch(r"material|a pawn|\S+ pawns", won)


def _left_undone(m: _Move, tried: exchange.Swing) -> tuple[str, int] | None:
    """What the right move would have won and a wrong one does not, without telling the move: neither its square nor its
    piece, and not what it takes when nothing else could take that."""
    line = [m.row["uci"], *m.reply]
    if m.run < 0 and (behind := _still_behind(m, line[: tried.ply or 1])):
        return behind, max(2, tried.ply)
    if exchange.new_pieces(m.board, m.best[: m.missed.ply], m.me):
        return None  # to say that a pawn can become a queen is to say which move it is
    if tried.last > 0:
        return "There was more to win.", 2
    best = chess.Move.from_uci(m.best[0])
    piece = m.board.piece_type_at(best.to_square)
    if piece not in (None, chess.PAWN) and _stays(m, line[:CLEAR], best.to_square):
        ways = [move for move in m.board.generate_legal_captures() if m.board.piece_type_at(move.to_square) == piece]
        if len(ways) > 1 and exchange.gain(m.board.copy(stack=False), best.to_square) >= FOR_LESS:
            return f"Lets their {PIECES[piece]} get away.", 2
    won, _, paid = m.haul(m.best, m.missed.ply, m.me, False).partition(" for ")
    what = won if won == "a pawn" else "a piece" if won in ONE_PIECE and paid in ("", "a pawn") else "material"
    return f"There was {what} to win.", 2


def _still_behind(m: _Move, line: list[str]) -> str | None:
    """`Leaves you a knight down.` or `Does not get your knight back.` at the end of a line, when the other side's last
    move took something that the right move wins back."""
    if m.took_on() is None or -m.run < min(A_PIECE, m.missed.last):
        return None  # that is not what the right move is about
    end = m.board.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    if exchange.balance(end, m.me) >= 0:
        return None  # it was a trade, or they had more before
    took = chess.Move.from_uci(m.prev["uci"])
    taken = PIECES[chess.Board(m.prev["fen_before"]).piece_type_at(took.to_square) or chess.PAWN]
    # At the start of a game both sides have the same, so this is all that one has more of.
    down, _, got = exchange.haul(chess.Board(), end, not m.me).partition(" for ")
    if not got and down.startswith(f"a {taken}"):
        return f"Leaves you {down} down."
    back = exchange.balance(end, m.me) - exchange.balance(m.board, m.me)
    if -m.run - back >= FOR_LESS and _stays(m, line, took.to_square):
        return f"Does not get your {taken} back."
    return None if down == "material" else f"Leaves you {down} down{f' for {got}' if got else ''}."


def _stays(m: _Move, line: list[str], square: chess.Square) -> bool:
    """Whether the piece of theirs on `square` is still there, or somewhere else, at the end of a line."""
    b = m.board.copy(stack=False)
    for uci in line:
        move = chess.Move.from_uci(uci)
        if b.turn == m.me and move.to_square == square:
            return False
        square = move.to_square if move.from_square == square else square
        b.push(move)
    return True


def _allowed(m: _Move) -> tuple[str, int] | None:
    """The reply that a wrong answer allows. One thing attacked can be saved, so behind a big fall it takes more: a
    threat of mate or an attack on two pieces, by a piece that cannot be taken."""
    threat = _new_threat(m) if m.reply else None
    if threat is None:
        return None
    if m.row["loss"] >= BIG_FALL:
        reply = chess.Move.from_uci(m.reply[0])
        there = m.after.copy(stack=False)
        there.push(reply)
        does = what_it_does(m.after, reply) or ""
        serious = does == "threatens mate" or (" and " in does and "pawn" not in does)
        if not serious or exchange.gain(there, reply.to_square) > 0:
            return None
    return threat, 2


def _lets(m: _Move, them: str, verb: str, ply: int | None = None) -> str:
    """What the reply wins by `ply` moves into the line, or by where it settles, and what the move overlooked: the piece
    that guarded its square, what it stopped doing where it stood, or the reply itself."""
    if seen := _seen(m, them, verb, ply or m.played.ply):
        return seen
    idea = _idea(m.row, m.reply, -m.cp_after)
    won = m.haul([m.row["uci"], *m.reply], ply or m.played.ply, not m.me, m.run > 0)
    text = f"{verb} {them} win {won}{_with(idea)}"
    reply = chess.Move.from_uci(m.reply[0])
    # When it is guarded on both sides that is a trade, and what is won comes later in the line.
    if reply.to_square == m.move.to_square and idea is None and exchange.gain(m.after, reply.to_square) > 0:
        return f"{text}: {_piece_on(m.after, reply.from_square)} guarded {chess.square_name(reply.to_square)}"
    text = f"{text}, starting with {words.numbered(m.after.fen(), m.reply[:1])}"
    because = _left_behind(m, reply) if idea is None else None
    return f"{text}: {because}" if because else text


def _seen(m: _Move, them: str, verb: str, ply: int) -> str | None:
    """The loss as anyone sees it happen, when the reply takes a piece that nothing guards and that is all there is to
    it: "Takes their bishop, but 11...Qxe7 takes your rook". By the end of the line, `ply` moves in, other pieces can
    have come off, and a count of those is not what was seen."""
    reply = chess.Move.from_uci(m.reply[0])
    to, lost = reply.to_square, m.after.piece_type_at(reply.to_square)
    if lost in (None, chess.PAWN) or exchange.gain(m.after.copy(stack=False), to) < exchange.VALUES[lost]:
        return None
    line = [m.row["uci"], *m.reply]
    taken, end = m.after.copy(stack=False), m.board.copy(stack=False)
    taken.push(reply)
    for uci in line[:ply]:
        end.push_uci(uci)
    if abs(exchange.balance(end, m.me) - exchange.balance(taken, m.me)) > 1:
        return None  # more is lost than that, or less
    by, piece = words.numbered(m.after.fen(), m.reply[:1]), f"{m.sides.own} {PIECES[lost]}"
    first = f"Takes {m.sides.their} {m.taken}"
    if to == m.move.to_square:
        same = m.haul(line, ply, not m.me, m.run > 0) == m.haul(line, 2, not m.me, False)
        less = exchange.balance(taken, m.me) < exchange.balance(m.board, m.me)
        # Without a difference `_lets` says it, and what guarded the square as well.
        return f"{first}, but {by} takes {piece}" if m.capture and less and not same and verb.istitle() else None
    answered = len(m.reply) > 1 and taken.is_capture(chess.Move.from_uci(m.reply[1]))
    answered = answered or (m.unsearched and exchange.offered(taken) >= A_PIECE)
    free = f"{piece} on {chess.square_name(to)}{'' if answered else ' for nothing'}"
    because = f": {why}" if (why := _left_behind(m, reply)) else ""
    if m.capture and verb.istitle():
        return f"{first}, but {by} takes {free}{because}"
    return f"{verb} {them} take {free} with {by}{because}"


def _lets_a_pawn_run(m: _Move) -> str | None:
    """`Lets their pawn run: after 29.h6 it is two moves from becoming a queen`, when the reply brings a passed pawn
    close to the last rank and the score says that this decides the game, and not what is taken in the line."""
    if not m.reply or m.cp_after > -100 * A_PIECE:
        return None
    reply = chess.Move.from_uci(m.reply[0])
    b = m.after.copy(stack=False)
    b.push(reply)
    left = passed.to_go(b, reply.to_square)
    if left is None:
        return None
    text = f"Lets {m.sides.their} pawn run: after {words.numbered(m.after.fen(), m.reply[:1])}"
    at, square = m.after.copy(stack=False), reply.from_square
    for uci in m.reply:
        move = chess.Move.from_uci(uci)
        if move.from_square == square and move.promotion:
            return f"{text} it becomes a {PIECES[move.promotion]} with {words.numbered(at.fen(), [uci])}"
        square = move.to_square if move.from_square == square else square
        at.push(move)
    ahead = -exchange.balance(m.board, m.me) - m.played.last
    if m.cp_after > -100 * (ahead + A_PIECE):
        return None
    if passed.cannot_be_stopped(b, reply.to_square):
        return f"{text} nothing can stop it from becoming a queen"
    return f"{text} it is {'one move' if left == 1 else 'two moves'} from becoming a queen"


def _left_behind(m: _Move, reply: chess.Move) -> str | None:
    """What the moved piece did where it stood for the piece the line takes: it was in the way, or guarded it."""
    left = m.move.from_square
    if m.board.is_castling(m.move):
        return None
    b = m.after.copy(stack=False)
    for i, uci in enumerate(m.reply[: SOON - 1]):
        taking = chess.Move.from_uci(uci)
        if i % 2 == 0 and b.is_capture(taking) and taking.to_square != m.move.to_square:
            lost = m.board.piece_at(taking.to_square)
            if lost is None or lost.color != m.me or lost != b.piece_at(taking.to_square):
                return None
            if i == 0 and left in chess.SquareSet.between(taking.from_square, taking.to_square):
                return f"{_piece_on(m.board, left)} was in its way"
            guards = _could_take_back(m.board, left, taking, b.piece_at(taking.from_square))
            if guards and taking.to_square not in m.after.attacks(m.move.to_square) and _missed_there(m, b, taking):
                return f"{_piece_on(m.board, left)} was guarding {chess.square_name(taking.to_square)}"
            return None
        b.push(taking)
    return None


def _missed_there(m: _Move, board: chess.Board, taking: chess.Move) -> bool:
    """Whether the guard that left makes a difference to what `taking` wins. Where something else can still take back,
    one more guard may not."""
    after = board.copy(stack=False)
    after.push(taking)
    if not any(after.generate_legal_captures(to_mask=chess.BB_SQUARES[taking.to_square])):
        return True
    left, now = m.move.from_square, m.move.to_square
    stayed = board.copy(stack=False)
    if stayed.piece_at(now) == m.after.piece_at(now):
        stayed.remove_piece_at(now)
    stayed.set_piece_at(left, m.board.piece_at(left))
    return exchange.gain(stayed, taking.to_square) < exchange.gain(board.copy(stack=False), taking.to_square)


def _could_take_back(board: chess.Board, guard: chess.Square, taking: chess.Move, taker: chess.Piece) -> bool:
    """Whether the piece on `guard` could take back after `taking`. It looks at the square from there, and that is not
    enough: a pinned piece may not go, and a king may not take what something else guards. A king may not even take
    what is only looked at."""
    if taking.to_square not in board.attacks(guard):
        return False
    if taker.piece_type == chess.KING:
        return True
    there = board.copy(stack=False)
    there.remove_piece_at(taking.from_square)
    there.set_piece_at(taking.to_square, taker)
    mine = board.color_at(guard)
    if board.piece_type_at(guard) == chess.KING:
        return not there.is_attacked_by(not mine, taking.to_square)
    return taking.to_square in there.pin(mine, guard)


def _new_threat(m: _Move) -> str | None:
    """The reply the move allows, when the reply attacks something and would not have done so without the move. What it
    takes on the way is the greater part of it."""
    reply = chess.Move.from_uci(m.reply[0])
    does = what_it_does(m.after, reply)
    if does is None or not does.startswith(("attacks", "threatens")) or m.board.is_check():
        return None
    without = m.board.copy(stack=False)
    without.turn = not m.me
    without.ep_square = None
    name = words.numbered(m.after.fen(), m.reply[:1])
    allowed = reply not in without.legal_moves or what_it_does(without, reply) != does
    if taken := m.after.piece_at(reply.to_square):
        allowed = allowed or without.piece_at(reply.to_square) != taken
        does = f"takes {_piece_on(m.after, reply.to_square)} and {does}"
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


# What a sentence says when there is nothing particular to say.
PLAIN = ("The right answer to", "Keeps the ", "Completely winning", "The best there is", "The game is already lost",
         "Takes back.", "The only legal move")  # fmt: skip


def best_comment(rows: list[dict], i: int, *, others: bool = False, set_up: bool = False) -> str | None:
    """What Stockfish's choice would have done, when it was not played and there is something to say about it."""
    row = rows[i]
    if row["uci"] == row["best_uci"] or not row["best_uci"] or row["san"].endswith("#"):
        return None
    board = chess.Board(row["fen_before"])
    best = chess.Move.from_uci(row["best_uci"])
    tried = row | {"uci": best.uci(), "san": board.san(best), "eval_after_cp": row["eval_before_cp"],
                   "mover_win_after": row["mover_win_before"], "loss": 0.0, "cls": "Best",
                   "brilliant": row.get("missed_brilliant")}  # fmt: skip
    board.push(best)
    rest = [chess.Move.from_uci(u) for u in events.line_ucis(row["fen_before"], row["best_line"])[1:]]
    reply = {"fen_before": board.fen(), "best_line": board.variation_san(rest) if rest else None, "san": ""}
    here, there = _Move(rows, i, others, set_up), _Move([*rows[:i], tried, reply], i, others, set_up)
    if there.soon.sure + there.run >= 1 and not here.kept:
        there.soon = exchange.Swing()  # so that nothing is said to be won
    said, _ = _text(there, None, tried["brilliant"])
    if tried["brilliant"]:
        return f"A brilliant move: {said[0].lower()}{said[1:]}"
    if said.endswith(NOTHING_BETTER):  # what a piece was given for does not show in the move
        return None
    takes_new = here.made_on() == best.to_square
    if here.then >= 1 and here.cp_before < MATE_FROM and not said.startswith("Forks") and not takes_new:
        # The same count, in the same words, as the sentence that says the player missed it.
        haul = here.haul(here.best, here.missed.ply, here.me, here.run < 0)
        return f"Wins {haul}{_with(_idea(here.prev, here.best, here.cp_before))}."
    if said.startswith(f"{here.sides.who} {here.sides.do('have')} mate"):
        return f"Mates in {MATE_CP - here.cp_before}."
    if ": it " in said and said.startswith("The right answer"):
        said = said.split(": it ", 1)[1]
    said = re.sub(rf"^{here.sides.who} {here.sides.do('keep')}\b", "Keeps", said)
    return None if said.startswith(PLAIN) else said[0].upper() + said[1:]


def book_names(ucis: list[str]) -> list[str | None]:
    """The name of the opening after each move that comes to a position of the book, None for every other move."""
    from chess_coach import openings

    try:
        along = openings.book().along(ucis)
    except openings.BookMissingError:
        along = []
    out = [named.name if known and named else None for known, named in along]
    return out + [None] * (len(ucis) - len(out))


def comments(rows: list[dict], ending: str | None = None, *, others: bool = False) -> list[dict]:
    """For a whole game, in order. `ending` says how it ended when the last move does not show it.

    A game that did not start from the usual position has no book and no opening."""
    whole = bool(rows) and rows[0]["ply"] == 1
    set_up = whole and events.is_set_up(rows)
    names = book_names([r["uci"] for r in rows]) if whole and not set_up else [None] * len(rows)
    out = [comment(rows, i, names[i] if r["cls"] not in BAD else None, ending, others=others, set_up=set_up)
           for i, r in enumerate(rows)]  # fmt: skip
    for i, o in enumerate(out):
        o["best_comment"] = best_comment(rows, i, others=others, set_up=set_up)
    # The answer to a mistake is where the mistake shows, so a review that stops at one stops at the other. Not when all
    # it does is to take what has just moved: anybody plays that.
    for i in range(1, len(rows)):
        row, before = rows[i], rows[i - 1]
        takes_it = "x" in row["san"] and row["uci"][2:4] == before["uci"][2:4]
        if row["cls"] == "Best" and before["cls"] in ("Mistake", "Blunder") and not takes_it:
            out[i]["stop"] = True
    return out


def good_moments(rows: list[dict], told: list[dict]) -> list[int]:
    """The good moves a review talks about, by their ply, GOOD_ONES at the most: brilliant ones first, then those that
    gave a piece and were right, then the player's answers that did not let a mistake go: how their own mistake was
    answered is said with the mistake. `told` is what `comments` says. The last move of a game is none for being the
    last."""
    brilliant = [row["ply"] for row, t in zip(rows, told, strict=True) if t["mark"] == "brilliant"]
    stops = [
        (before["cls"] in BAD, row["ply"])
        for (before, _), (row, t) in pairwise(zip(rows, told, strict=True))
        if t["stop"]
        and t["mark"] is None
        and row["cls"] == "Best"
        and row is not rows[-1]
        and (row["mine"] or t["comment"].endswith(NOTHING_BETTER))
    ]
    return [*brilliant, *(ply for _, ply in sorted(stops))][:GOOD_ONES]
