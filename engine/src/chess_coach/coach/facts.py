"""What happened on a board, said from the player's side: "your queen takes their knight on d5".

A coach that is told "White takes the knight on d5" has to work out who that is, and gets it wrong. Here it is worked
out once, from the board, so the coach only has to repeat it. Without knowing which side the player has, the same
sentences name White and Black.
"""

import re
from dataclasses import dataclass

import chess
import chess.pgn

from chess_coach import analyse, commentary, exchange, words
from chess_coach.stockfish import MATE_CP, MATE_FROM, chance


class Voice:
    """How each side is called when speaking to the player, and whether they want the chance in percent beside the word
    for it."""

    def __init__(self, player: chess.Color | None, *, by_number: bool = False):
        self.player = player
        self.by_number = by_number

    def who(self, color: chess.Color) -> str:
        if self.player is None:
            return "White" if color else "Black"
        return "you" if color == self.player else "they"

    def whose(self, color: chess.Color) -> str:
        if self.player is None:
            return "White's" if color else "Black's"
        return "your" if color == self.player else "their"

    def have(self, color: chess.Color) -> str:
        return "has" if self.player is None else "have"

    def side(self, color: chess.Color) -> str:
        """`White (you)`, for a label beside a move."""
        name = "White" if color else "Black"
        return name if self.player is None else f"{name}, {'you' if color == self.player else 'the opponent'}"

    def turn(self, board: chess.Board) -> str:
        name = "White" if board.turn else "Black"
        if self.player is None:
            return f"{name} to move"
        return f"{'your' if board.turn == self.player else 'their'} move ({name})"


def capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def piece_on(board: chess.Board, square: chess.Square, voice: Voice) -> str:
    """What stands on a square: `your knight`."""
    there = board.piece_at(square)
    assert there is not None
    return f"{voice.whose(there.color)} {chess.piece_name(there.piece_type)}"


_THE_PIECE = re.compile(r"\bthe (king|queen|rook|bishop|knight|pawn)\b")


def move(board: chess.Board, played: chess.Move, voice: Voice) -> str:
    """What a move does that anyone can check on the board: "your queen takes their knight on d5, check"."""
    mover = board.turn
    mine = piece_on(board, played.from_square, voice)
    to = chess.square_name(played.to_square)
    after = board.copy(stack=False)
    after.push(played)
    if board.is_castling(played):
        said = f"{voice.who(mover)} {'castles' if voice.player is None else 'castle'}"
    elif board.is_capture(played):
        taken = "pawn" if board.is_en_passant(played) else chess.piece_name(board.piece_type_at(played.to_square) or 1)
        said = f"{mine} takes {voice.whose(not mover)} {taken} on {to}"
    else:
        said = f"{mine} goes to {to}"
        does = commentary.what_it_does(board, played)
        if does and does.startswith("attacks"):
            said += f" and {_THE_PIECE.sub(lambda m: f'{voice.whose(not mover)} {m[1]}', does)}"
        elif does and does.startswith("protects"):
            said += f" and {_THE_PIECE.sub(lambda m: f'{voice.whose(mover)} {m[1]}', does)}"
        elif does and does.startswith("moves"):
            said += ", out of danger"
        elif does:
            said += f" and {does}"
    if played.promotion:
        said += f" and becomes a {chess.piece_name(played.promotion)}"
    if after.is_checkmate():
        said += ", checkmate"
    elif after.is_check():
        said += ", check"
    return said


def line(board: chess.Board, ucis: list[str], voice: Voice) -> list[str]:
    """Each move of a line with what it does: `11...Qxd5: their queen takes your queen on d5`."""
    b, out = board.copy(stack=False), []
    for uci in ucis:
        m = chess.Move.from_uci(uci)
        out.append(f"{words.numbered(b.fen(), [uci])}: {move(b, m, voice)}")
        b.push(m)
    return out


def points(n: int) -> str:
    return f"{abs(n)} point{'s' if abs(n) != 1 else ''}"


def _lead(lead: int, voice: Voice) -> str:
    """`lead` is the player's, or White's when nobody knows who the player is."""
    if lead == 0:
        return "level in points"
    if voice.player is None:
        return f"{'White' if lead > 0 else 'Black'} is {points(lead)} ahead"
    return f"you are {points(lead)} {'ahead' if lead > 0 else 'behind'}"


def _counted(lead: int, voice: Voice) -> str:
    """The same as the end of a sentence."""
    return _lead(lead, voice) if lead else "the points are level"


def lead(board: chess.Board, voice: Voice) -> str:
    """`you are 1 point behind`."""
    return _counted(exchange.balance(board, chess.WHITE if voice.player is None else voice.player), voice)


def count(board: chess.Board, voice: Voice) -> str:
    """What each side has and who has more: nobody who reads it has to count pieces."""
    first = chess.WHITE if voice.player is None else voice.player
    have = exchange.material(board)

    def side(color: chess.Color) -> str:
        return f"{voice.who(color)} {voice.have(color)} {have['White' if color else 'Black']}"

    text = f"{side(first)}; {side(not first)}; {_lead(exchange.balance(board, first), voice)}"
    return capital(text)


def change(start: chess.Board, line: list[str], voice: Voice) -> str:
    """What was won over a line once even trades are taken off, and what that did to the count."""
    end = start.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    first = chess.WHITE if voice.player is None else voice.player
    before, after = exchange.balance(start, first), exchange.balance(end, first)
    if before == after:
        gone = len(start.piece_map()) - len(end.piece_map())
        said = "What comes off is an even trade" if gone else "Nothing is taken"
        return f"{said}. The count does not change: {_counted(after, voice)}."
    winner = first if after > before else not first
    won = exchange.won(start, line, winner)
    won = f"{points(after - before)} of material" if won == "material" else won
    verb = "wins" if voice.player is None else "win"
    return (f"In all, {voice.who(winner)} {verb} {won}. Before it, {_counted(before, voice)}; "
            f"at the end, {_counted(after, voice)}.")  # fmt: skip


LEVEL = "it is about level"
BANDS = (55.0, 70.0, 85.0)  # from which win chance on a side is a little better, clearly better and winning


def standing(win: float, voice: Voice, color: chess.Color) -> str:
    """How good a win chance is for `color`, in words: 72 is "clearly better"."""
    little, clearly, winning = BANDS
    ahead = max(win, 100 - win)
    if ahead < little:
        return LEVEL
    side = color if win >= 50 else not color
    much = "a little better" if ahead < clearly else "clearly better" if ahead <= winning else "winning"
    verb = "is" if voice.player is None else "are"
    return f"{voice.who(side)} {verb} {much}"


def number(cp: int, voice: Voice, *, about: bool = False) -> str:
    """The chance, and whose it is, for somebody who reads numbers: "you have 62%", "it is 62% for White", "they have
    mate in 3". It is the player's own, or White's when nobody knows who that is, so that one conversation never mixes
    the two. "" for everybody else. `cp` is White's."""
    if not voice.by_number:
        return ""
    if abs(cp) >= MATE_FROM:
        side, what = cp > 0, f"mate in {n}" if (n := MATE_CP - abs(cp)) else "mate"
    else:
        side = chess.WHITE if voice.player is None else voice.player
        what = f"{'about ' if about else ''}{chance(cp) if side else 100 - chance(cp)}%"
    return f"it is {what} for {voice.who(side)}" if voice.player is None else f"{voice.who(side)} have {what}"


def with_number(number: str, stands: str) -> str:
    """The number first and the word after it: "you have 72% and are clearly better", "you have 9%, and they are
    winning", "you have 52%, about level"."""
    if not number:
        return stands
    if stands == LEVEL:
        return f"{number}, {stands.removeprefix('it is ')}"
    same = f"{number.partition(' ')[0]} are "
    return f"{number} and are {stands.removeprefix(same)}" if stands.startswith(same) else f"{number}, and {stands}"


# ---------- why ----------


def verdict_rows(
    start: chess.Board, played: chess.Move, before: tuple[int, list[chess.Move]], after: tuple[int, list[chess.Move]]
) -> list[dict]:
    """The review's rows for one move, so that its own sentences can be used for any move. Scores are White's view."""

    def mate(cp: int) -> int | None:
        return (MATE_CP - abs(cp)) * (1 if cp > 0 else -1) if abs(cp) >= MATE_FROM else None

    game = chess.pgn.Game()
    game.setup(start)
    node = game.add_variation(played)
    # The sentences speak to whoever made the move.
    about = {"game_id": "coach", "my_color": "w" if start.turn else "b", "base_s": None, "inc_s": None}
    end = node.board()
    evals = [(before[0], mate(before[0]), before[1]), (after[0], mate(after[0]), after[1])]
    row = analyse.move_rows(about, [node], [start, end], evals, [0, 0])[0]
    reply = {"fen_before": end.fen(), "best_line": end.variation_san(after[1]) if after[1] else None, "san": ""}
    return [row, reply]


_CHANGE = re.compile(r"\s*(Your|Their) win chance (went from \d+% to|would be) \d+%\.")


_ON = re.compile(r"\bthe (king|queen|rook|bishop|knight|pawn) on ([a-h][1-8])\b")


def _with_owners(said: str, boards: list[chess.Board], voice: Voice) -> str:
    """ "the rook on f3" says nothing about whose it is, and a reader who guesses is wrong half the time."""

    def owner(m: re.Match) -> str:
        kind, at = chess.PIECE_NAMES.index(m[1]), chess.parse_square(m[2])
        for b in boards:
            piece = b.piece_at(at)
            if piece and piece.piece_type == kind:
                return f"{voice.whose(piece.color)} {m[1]} on {m[2]}"
        return m[0]

    return _ON.sub(owner, said)


def why(rows: list[dict], voice: Voice, *, solving: bool = False) -> str | None:
    """The review's sentence on a move, naming both sides rightly. `solving` keeps the better move out of it."""
    mover = rows[0]["color"] == "w"
    said = commentary.runs_into(rows, 0)[0] if solving else commentary.comment(rows, 0)["comment"]
    said = _CHANGE.sub("", said).strip()
    if not said:
        return None
    if voice.player is None or voice.player != mover:
        said = _other_side(said, voice, mover)
    before = chess.Board(rows[0]["fen_before"])
    return _with_owners(said, [chess.Board(rows[1]["fen_before"]), before], voice)


def _other_side(said: str, voice: Voice, mover: chess.Color) -> str:
    """The same sentence about a move the player did not make: "you" is the mover, and has to become "they"."""
    me, them = voice.whose(mover), voice.whose(not mover)
    swaps = {
        "Your opponent's": them, "your opponent's": them, "Your opponent": voice.who(not mover),
        "your opponent": voice.who(not mover), "Your": me, "your": me, "You": voice.who(mover), "you": voice.who(mover),
        "Their": them, "their": them, "They": voice.who(not mover), "they": voice.who(not mover),
        "Lets them": f"Lets {_object(voice, not mover)}", "lets them": f"lets {_object(voice, not mover)}",
        "Leaves you": f"Leaves {_object(voice, mover)}",
    }  # fmt: skip
    pattern = re.compile("|".join(rf"\b{re.escape(k)}\b" for k in sorted(swaps, key=len, reverse=True)))
    return capital(pattern.sub(lambda m: swaps[m[0]], said))


def _object(voice: Voice, color: chess.Color) -> str:
    if voice.player is None:
        return "White" if color else "Black"
    return "you" if color == voice.player else "them"


def clue(board: chess.Board, best: chess.Move, *, more: bool = False) -> str:
    """What kind of move a player who is solving should look for, or, for one who has been told that, with `more` which
    piece it is. Never the move."""
    if more:
        return f"The piece to move is your {chess.piece_name(board.piece_type_at(best.from_square) or 1)}."
    after = board.copy(stack=False)
    after.push(best)
    if board.is_check():
        said = "You are in check. Go through every way out of it before you choose."
    elif after.is_checkmate():
        said = "There is a mate here. Look at every check you have."
    elif after.is_check():
        several = sum(board.gives_check(m) for m in board.legal_moves) > 1
        said = (
            "Look at every check you have. One of them works." if several else "You have a check. Look where it leads."
        )
    elif board.is_capture(best):
        several = sum(1 for _ in board.generate_legal_captures()) > 1
        said = (
            "Look at everything you can take. One of those captures works." if several
            else "There is one thing you can take. Look where it leads."
        )  # fmt: skip
    else:
        attacked, saved = exchange.threats(board, best), exchange.saves(board, best)
        said = "The move to find is not a check or a capture. "
        if exchange.threatens_mate(board, best):
            said += "Look for a move that threatens mate."
        elif len(attacked) > 1:
            said += "Look for one move that attacks two things."
        elif saved is not None:
            guard = "a safe square for it" if saved == best.from_square else "a move that guards it"
            said += f"One of your pieces is in danger. Find it, then {guard}."
        elif attacked:
            said += "Look for a move that attacks something of theirs."
        else:
            said += "Ask what they want to play next, and look for a move that is ready for it."
    return said


# ---------- the whole answer ----------

_VERB = re.compile(
    r"(?:Allows|Attacks|Castles|Completes|Develops|Does|Forks|Gets|Gives|Holds|Keeps|Leaves|Lets|Loses|Makes|Misses|Moves"
    r"|Protects|Sets|Takes|Threatens|Turns|Wins)\b"
)
_SAYS_HOW = re.compile(
    r"\b(for free|win|wins|won(?! game)|mate|Forks|which|guarded|under attack|take back|chance to"
    r"|lets \w+ take|but \S+ takes|pawn run)\b",
    re.I,
)
_SAYS_NOTHING = re.compile(
    r"There was|Gives .*, and nothing is better|Castling was better|Fine, though|Lets a chance go"
    r"|(?:You|They|White|Black) keeps? the|Keeps the|Holds on|The best there is|Completely winning"
    r"|The game is already lost"
)
_ONLY_GOES = re.compile(r" goes to [a-h][1-8](?: and(?= attacks| threatens| protects))?")


def sentence(said: str) -> str:
    """The review leaves out who does it ("Lets them win a pawn."), which reads as a note and not as speech."""
    return f"It {said[0].lower()}{said[1:]}" if _VERB.match(said) else said


def says_something(said: str | None) -> str | None:
    """The review's sentence, unless it only says that a move is good or that another was better."""
    return None if said is None or _SAYS_NOTHING.match(said) else said


def by_the_count(said: str | None, won: str | None) -> str | None:
    """`Lets them win a rook and a pawn: ...` with what is won by the end of the line, so that it agrees with the count.
    The review counts from after the move and to the first quiet point."""
    if said is None or won is None or won == "material":
        return said
    return re.sub(r"(?<=\b[Ll]ets )(them|you|White|Black) win (?:an?|two|three|four) .*?(?=,|:| with a|\.)",
                  lambda m: f"{m[1]} win {won}", said, count=1)  # fmt: skip


def only_attacks(said: str | None) -> bool:
    """Whether the review has no more to say of a bad move than what the reply attacks, or nothing at all."""
    return not said or re.fullmatch(r"Allows \d+\.+\S+, which attacks [^,]*\.", said) is not None


def lets_win(said: str | None, won: str | None) -> bool:
    """Whether what is wrong with a move is what it lets the other side win, and not what it missed."""
    said = said or ""
    return bool(re.match(r"(?:Lets|Allows|Loses|Leaves)\b|Takes .*, but ", said)) or bool(
        won and not wins_or_loses(said)
    )


def wins_or_loses(said: str | None) -> bool:
    """Whether the review's sentence is about material or mate, so that the end of the line is what matters."""
    return bool(said and _SAYS_HOW.search(said))


def _stay(stands: str) -> str:
    return stands.replace(" are ", " stay ", 1).replace(" is ", " stays ", 1)


def wins_what_was_missed(said: str, why: str | None) -> str:
    """`Wins a pawn.` for the better move, in the words of the move that missed it: `Wins a bishop for a pawn.`"""
    missed = re.search(r"\b[Mm]isses a way to win ([^,.]+)", why or "")
    return f"Wins {missed[1]}." if missed and said.startswith("Wins ") else said


def in_danger(board: chess.Board, voice: Voice) -> str | None:
    """`their pawn on e4 can take your knight on f3`, for every piece of the side to move that could be won."""

    def named(square: chess.Square) -> str:
        return f"{piece_on(board, square, voice)} on {chess.square_name(square)}"

    return "; ".join(f"{named(m.from_square)} can take {named(m.to_square)}" for m in exchange.in_danger(board)) or None


def free_piece(board: chess.Board, played: chess.Move, voice: Voice) -> str | None:
    """`their knight on h6`, when a move takes a piece that nothing guards. What else comes off later in the line is
    not what the move takes, and a player who reads "wins a bishop and a pawn" looks for a bishop."""
    if not board.is_capture(played) or board.is_en_passant(played):
        return None
    if board.piece_type_at(played.to_square) in (None, chess.PAWN) or board.attackers(not board.turn, played.to_square):
        return None
    return f"{piece_on(board, played.to_square, voice)} on {chess.square_name(played.to_square)}"


def missed_free_piece(said: str | None, piece: str | None) -> str | None:
    """`Misses their knight on h6, which nothing guards.` for the count at the end of the line."""
    if piece is None or not (said or "").startswith("Misses a way to win "):
        return said
    return f"Misses {piece}, which nothing guards."


def what_it_takes(said: str, board: chess.Board, played: chess.Move, voice: Voice) -> str:
    """`Wins material.` when too much comes off to list, with the piece it takes instead: `Takes their queen on f7.`"""
    if said != "Wins material." or not board.is_capture(played) or board.is_en_passant(played):
        return said
    return f"Takes {piece_on(board, played.to_square, voice)} on {chess.square_name(played.to_square)}."


def out_of_danger(said: str, board: chess.Board, played: chess.Move, voice: Voice) -> str:
    """`Moves the knight out of danger.` with what it was in danger from: `Moves your knight away from their queen on
    f6.`"""
    if not re.fullmatch(r"Moves the \w+ out of danger\.", said):
        return said
    by = min(board.attackers(not board.turn, played.from_square),
             key=lambda s: board.piece_type_at(s) or chess.KING, default=None)  # fmt: skip
    if by is None:
        return said
    mine, theirs = (piece_on(board, s, voice) for s in (played.from_square, by))
    free = "" if board.attackers(board.turn, played.from_square) else ", which could take it for free"
    return f"Moves {mine} away from {theirs} on {chess.square_name(by)}{free}."


def _reason(said: str | None, stands: str) -> str:
    """Why the better move was better, as the end of a sentence: what it does, or else how the game then stands."""
    if not (said := says_something(said)):
        return _stay(stands)
    text = sentence(said).rstrip(".")
    return text[0].lower() + text[1:]


def _about(move: str, said: str) -> str:
    """`22.Qf3 gives your advantage away.` from the review's `Gives your advantage away.`"""
    return f"{move} {said[0].lower()}{said[1:]}" if _VERB.match(said) else said


@dataclass(frozen=True)
class Told:
    """What there is to say about one move. `before` and `after` are words (`standing`), the leads the player's or
    White's."""

    move: str
    label: str
    mover: chess.Color
    fine: bool
    why: str | None
    before: str
    after: str
    lead: tuple[int, int]  # before the line, and at its end
    follows: list[str]  # the line as `line` tells it, the move itself first
    won: str | None = None  # what the other side has at the end of the line, when it won something
    better: str | None = None
    better_why: str | None = None
    refutes: str | None = None  # what the better move has against the same reply
    better_wins: str | None = None  # what it soon wins, when the review has no word for it
    again: bool = False  # the piece that moved is attacked, and moves again in the line
    mate: bool = False  # Stockfish sees a mate, and the line is on the way to it
    numbers: tuple[str, str] = ("", "")  # before the move and after it, as `number` gives them
    mated: str = ""  # why the king is mated, when the line ends in mate (`mated.how`)
    better_mated: str = ""  # the same for the better move
    better_takes: str | None = None  # how it wins what was missed, move by move (`then_takes`)
    gave_up: str = ""  # what the piece did where it stood, that the reply makes use of (`undid.py`)


_DOES = re.compile(r"\b(?:takes|attacks|threatens) .*?(?=, check|$)")
_WORTH = ("pawn", "knight", "bishop", "rook", "queen")


def _how(t: Told) -> str:
    """How the reply wins it: `, which attacks your knight on g5`, or the capture it leads to."""
    if (does := _DOES.search(t.follows[1].partition(": ")[2])) and not _traded(t.follows):
        return f", which {does[0]}"
    takes = [
        (m[0], step.partition(":")[0]) for step in t.follows[3::2] if (m := re.search(r"\btakes .*?(?=,|$)", step))
    ]
    if not takes:
        return ""
    does, by = max(takes, key=lambda x: _WORTH.index(x[0].split()[2]))
    return f", and then {by} {does}"


_TAKEN = re.compile(r"\btakes \w+ (\w+ on [a-h][1-8])")


def _traded(follows: list[str]) -> bool:
    """Whether the reply takes a piece and loses one of the same kind on the same square."""
    taken = [m[1] if (m := _TAKEN.search(step)) else None for step in follows[1:3]]
    return len(taken) == 2 and taken[0] is not None and taken[0] == taken[1]


def _said_how(out: str, t: Told) -> str:
    """The sentence, going on to how it is won when it stops at the move that starts it."""
    if len(t.follows) < 2:
        return out
    reply = t.follows[1].partition(":")[0]
    if out.endswith(f"starting with {reply}."):
        return f"{out[:-1]}{_how(t)}."
    return _with_the_capture(out, t)


def _with_the_capture(out: str, t: Told) -> str:
    """ "lets them win a queen for a bishop: their rook on e8 guarded e7" leaves out the move that does it."""
    reply, _, does = t.follows[1].partition(": ")
    won = re.search(r" lets \w+ win an? (\w+)(?: for an? \w+)?(?=: |, but|, and it is)", out)
    taken = re.search(r"\btakes \w+ (\w+)", does)
    if won is None or taken is None or taken[1] != won[1] or reply in out:
        return out
    return f"{out[: won.end()]} with {reply}{out[won.end() :]}"


def reason(t: Told, voice: Voice) -> str:
    """What is wrong or right with the move, without who is better for it."""
    theirs = voice.player is not None and t.mover != voice.player
    why = says_something(t.why)
    if why and "even trade" in why and t.lead[0] != t.lead[1]:
        why = None  # even at first, and not by the end of the line that is told
    if t.fine:
        if t.won and not why:  # it gives something up, and there was nothing much better to do
            still = (f"and it is still {'their' if theirs else 'the'} best move" if t.label in commentary.TOP
                     else f"but nothing else was much better{' for them' if theirs else ''}")  # fmt: skip
            out = f"{t.move} lets {_object(voice, not t.mover)} win {t.won}, {still}."
            return _with_the_capture(out, t) if len(t.follows) > 1 else out
        if t.label == "Great":
            out = f"{t.move} is a great move{' for them' if theirs else ''}."
        elif t.label == "Best":
            out = f"{t.move} is {'their' if theirs else 'the'} best move."
        else:
            out = f"{t.move} is a good move for them." if theirs else f"{t.move} is fine."
        return f"{out} {sentence(why)}" if why else out
    if t.won and not wins_or_loses(why):
        winner = _object(voice, not t.mover)
        starting = f", starting with {t.follows[1].partition(':')[0]}" if len(t.follows) > 1 else ""
        return _said_how(f"{t.move} lets {winner} win {t.won}{starting}.", t)
    out = _about(t.move, why) if why else f"{t.move} is {'an' if t.label[0] in 'AEIOU' else 'a'} {t.label.lower()}."
    if t.again:
        return f"{out.rstrip('.')}, so it has to move again."
    if len(t.follows) < 2 or wins_or_loses(why):
        return _said_how(out, t)
    replied, _, does = t.follows[1].partition(": ")
    if len(t.follows) > 2 and "x" in replied and "x" in t.follows[2].partition(":")[0] and t.lead[0] == t.lead[1]:
        return f"{out} Next come {replied} and {t.follows[2].partition(':')[0]}, an even trade."
    does = _ONLY_GOES.sub("", does)
    if len(does.split()) > 2:
        return f"{out} Next comes {replied}: {does}."
    # "their pawn" alone: it goes somewhere, and nothing can be seen to happen
    return f"{out} The best reply is {replied}."


_VERB_OF = re.compile(r"\b(?:are|is|have)\b")
_WAS = {"are": "were", "is": "was", "have": "had"}
_STILL = {"are": "are still", "is": "is still", "have": "still have"}
_WOULD = {"are": "would be", "is": "would be", "have": "would have"}


def answer(t: Told, voice: Voice) -> str:
    """Why a move is good or bad, whole and right as it stands."""
    before, after = with_number(t.numbers[0], t.before), with_number(t.numbers[1], t.after)
    if after == before:
        stands = _VERB_OF.sub(lambda m: _STILL[m[0]], after, count=1)
    else:
        comma = "," if t.numbers[0] and t.before == LEVEL else ""
        stands = f"{_VERB_OF.sub(lambda m: _WAS[m[0]], before)}{comma} before it; now {after}"
    said = reason(t, voice)
    out = [said, t.gave_up, f"{capital(stands)}{_at_the_end(t, voice)}."]
    if t.mated:  # who is better, and the count, say nothing any more
        out = [
            f"{t.move} is checkmate." if len(t.follows) == 1 else _to_the_mate(said, t.follows),
            t.gave_up or t.mated,
        ]
    elif not t.numbers[0] and t.label in commentary.WRONG and (t.better_mated or _WINS_THAT.search(said)):
        out.pop()  # what it loses, or the mate it missed, says how the game stands
    if t.better and not t.fine:
        out += [better(t), t.better_mated]
    return " ".join(x for x in out if x)


def _to_the_mate(said: str, follows: list[str]) -> str:
    """`5...Bxd1 allows mate in 2: 6.Bxf7+ Ke7 7.Nd5#.` To count a mate does not say how."""
    moves = [step.partition(":")[0] for step in follows[1:]]
    line = " ".join(m.partition("...")[2] if i and "..." in m else m for i, m in enumerate(moves))
    whole = re.search(r"\bmate in \d+(?=[.,])", said)
    return f"{said[: whole.end()]}: {line}." if whole else f"{said} It ends in mate: {line}."


def then_takes(follows: list[str]) -> str | None:
    """`after 33.Rxf1, 33...Qxe4 takes their queen on e4`: the capture that a better move leads to, from its line."""
    takes = [(i, m[0]) for i in range(2, len(follows), 2) if (m := re.search(r"\btakes .*?(?=,|$)", follows[i]))]
    if not takes:
        return None
    at, does = max(takes, key=lambda x: (_WORTH.index(x[1].split()[2]), -x[0]))
    moves = [step.partition(":")[0] for step in follows[1 : at + 1]]
    first = " ".join(m.partition("...")[2] if i and "..." in m else m for i, m in enumerate(moves[:-1]))
    return f"after {first}, {moves[-1]} {does}"


def better(t: Told) -> str:
    """`22.Qh5 was better: 22...f6 then runs into 23.Ng6, mate.`"""
    if said := t.refutes or t.better_takes or (None if says_something(t.better_why) else t.better_wins):
        return f"{t.better} was better: {said}."
    return f"{t.better} was better: {_reason(t.better_why, t.before)}."


def _at_the_end(t: Told, voice: Voice) -> str:
    """The count, when the line changes it. It is only true once the line has been played, so this says so."""
    if t.lead[0] == t.lead[1]:
        return ""
    return f", and at the end of the line {_counted(t.lead[1], voice)}"


def now(t: Told, voice: Voice) -> str:
    """How the game stands after the move: `You are winning, and at the end of the line you are 4 points ahead.`"""
    return f"{capital(with_number(t.numbers[1], t.after))}{_at_the_end(t, voice)}."


_STOOD = re.compile(r"\b(?:It|You|They|White|Black) (?:was|were|had) [^.]*(?:\.\d[^.]*)* before it; now ")


def not_yet(said: str) -> str:
    """The answer about a move they have not played and only think of: what "was better" is better still."""
    return _STOOD.sub("Then ", said).replace(" was better: ", " is better: ")


def supposed(said: str, stands: str) -> str:
    """The answer about a move that a side could play if it were its turn now. How the game stands (`now`) is told as
    what would be then: "you still have 40%" goes by a position in which nobody has moved, and not by the one that the
    player sees."""
    still = _VERB_OF.sub(lambda m: _STILL[m[0]], stands, count=1)
    after = f"{stands[0].lower()}{stands[1:]}"
    would = f"Then {_VERB_OF.sub(lambda m: _WOULD[m[0]], after)}"
    return not_yet(said).replace(still, would).replace(f"Then {after}", would)


def about_it(said: str, named: str) -> str:
    """The same after a sentence that names the move already: `It takes their pawn` for `5.Nxf7 takes their pawn`."""
    return f"It{said.removeprefix(named)}" if said.startswith(f"{named} ") else said


_WINS_THAT = re.compile(r"\blets \w+ (?:win|take)\b|, but \S+ takes ")
_LETS = re.compile(r"^(?:Lets|lets) (them|you|White|Black) (win|take)\b")


def who_is_better(t: Told, voice: Voice) -> str:
    """The answer to "so who is better, and why?": Stockfish's word for it, and what it comes from. A coach left to
    explain it makes a reason up."""
    stands = capital(with_number(t.numbers[1], t.after))
    why = says_something(t.why)
    if t.mate:
        return f"{stands}: there is a mate coming."
    if t.won and not wins_or_loses(why):
        why = f"Lets {_object(voice, not t.mover)} win {t.won}"
    if why and (m := _LETS.match(why)):
        who = {"them": f"they {m[2]}", "you": f"you {m[2]}"}.get(m[1], f"{m[1]} {m[2]}s")
        return f"{stands}: {who}{why[m.end() :].rstrip('.')}{_at_the_end(t, voice)}."
    if not t.fine and len(t.follows) > 1:
        replied, _, does = t.follows[1].partition(": ")
        does = _ONLY_GOES.sub("", does)
        if " attacks " in does or " threatens " in does or does.startswith("attacks"):
            return f"{stands}: {replied} comes, and {does}."
    lead = t.lead[1]
    level = t.after == LEVEL
    if lead == 0:
        said = "and the points are level" if level else "though the points are level"
    else:
        ahead = t.after.split()[0] in ("you", "White")
        said = f"{'though' if level or ahead != (lead > 0) else 'and'} {_lead(lead, voice)}"
    return f"{stands}, {said}{' at the end of the line' if t.lead[0] != lead else ''}."


def look_for(told: dict) -> str:
    """The one check that would have found it, from what the reply to an explained move is, or the missed move."""
    if (told["why"] or "").startswith("Misses"):
        better = told.get("better")
        if isinstance(better, dict) and not re.search(r"[x+#=]", better["move"]):
            return "When no check or capture works at once, look for a quiet move that gets one ready."
        return "Before you move, look at every check and capture you have."
    if len(told["what_follows"]) < 2:
        return ""
    reply = told["what_follows"][1].partition(":")[0]
    if "+" in reply or "#" in reply:
        return "Before you move, look at every check they have."
    if "x" in reply:
        return "Before you move, look at everything they can take."
    return "Before you move, ask what their next move could attack."
