"""What happened on a board, said from the player's side: "your queen takes their knight on d5".

A coach that is told "White takes the knight on d5" has to work out who that is, and gets it wrong. Here it is worked
out once, from the board, so the coach only has to repeat it. Without knowing which side the player has, the same
sentences name White and Black.
"""

import re

import chess
import chess.pgn

from chess_coach import analyse, commentary, exchange, words
from chess_coach.stockfish import MATE_CP

MATE_FROM = MATE_CP - 1000


class Voice:
    """How each side is called when speaking to the player."""

    def __init__(self, player: chess.Color | None):
        self.player = player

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


def _named(board: chess.Board, square: chess.Square, voice: Voice) -> str:
    piece = board.piece_at(square)
    assert piece is not None
    return f"{voice.whose(piece.color)} {chess.piece_name(piece.piece_type)}"


_THE_PIECE = re.compile(r"\bthe (king|queen|rook|bishop|knight|pawn)\b")


def move(board: chess.Board, played: chess.Move, voice: Voice) -> str:
    """What a move does that anyone can check on the board: "your queen takes their knight on d5, check"."""
    mover = board.turn
    mine = _named(board, played.from_square, voice)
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


def count(board: chess.Board, voice: Voice) -> str:
    """What each side has and who has more: nobody who reads it has to count pieces."""
    first = chess.WHITE if voice.player is None else voice.player
    have = exchange.material(board)

    def side(color: chess.Color) -> str:
        return f"{voice.who(color)} {voice.have(color)} {have['White' if color else 'Black']}"

    text = f"{side(first)}; {side(not first)}; {_lead(exchange.balance(board, first), voice)}"
    return capital(text)


def change(start: chess.Board, end: chess.Board, voice: Voice) -> str:
    """What came off the board between two positions, and what that did to the count."""
    first = chess.WHITE if voice.player is None else voice.player

    def lost(color: chess.Color) -> str:
        gone = []
        for piece in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN):
            n = len(start.pieces(piece, color)) - len(end.pieces(piece, color))
            if n > 0:
                name = chess.piece_name(piece)
                gone.append(f"a {name}" if n == 1 else f"{n} {name}s")
        return " and ".join(", ".join(gone).rsplit(", ", 1)) or "nothing"

    before, after = exchange.balance(start, first), exchange.balance(end, first)
    if before == after:
        ends = f"The count does not change: {_lead(after, voice)}"
    else:
        ends = f"Before it, {_lead(before, voice)}; at the end, {_lead(after, voice)}"
    verb = "loses" if voice.player is None else "lose"
    return f"{capital(voice.who(first))} {verb} {lost(first)}, {voice.who(not first)} {verb} {lost(not first)}. {ends}."


def standing(win: float, voice: Voice, color: chess.Color) -> str:
    """How good a win chance is for `color`, in words: 72 is "clearly better"."""
    ahead = max(win, 100 - win)
    if ahead < 55:
        return "it is about level"
    side = color if win >= 50 else not color
    much = "a little better" if ahead < 70 else "clearly better" if ahead <= 85 else "winning"
    verb = "is" if voice.player is None else "are"
    return f"{voice.who(side)} {verb} {much}"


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


_CHANGE = re.compile(r"\s*(Your|Their) win chance (went|would go) from \d+% to \d+%\.")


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
    }  # fmt: skip
    pattern = re.compile("|".join(rf"\b{re.escape(k)}\b" for k in sorted(swaps, key=len, reverse=True)))
    return capital(pattern.sub(lambda m: swaps[m[0]], said))


def _object(voice: Voice, color: chess.Color) -> str:
    if voice.player is None:
        return "White" if color else "Black"
    return "you" if color == voice.player else "them"


# ---------- the whole answer ----------

_VERB = re.compile(
    r"(?:Allows|Attacks|Castles|Completes|Develops|Does|Forks|Gets|Gives|Holds|Keeps|Lets|Loses|Makes|Misses|Moves"
    r"|Protects|Sets|Takes|Threatens|Wins)\b"
)
_SAYS_HOW = re.compile(r"\b(win|wins|won|mate|Forks|which|guarded|under attack|take back|chance to)\b", re.I)
_SAYS_NOTHING = re.compile(
    r"There was|Castling was better|Fine, though|(?:You|They|White|Black) keeps? the|Keeps the|Holds on"
    r"|The best there is|Completely winning|The game is already lost"
)
_ONLY_GOES = re.compile(r" goes to [a-h][1-8](?: and(?= attacks| threatens))?")


def sentence(said: str) -> str:
    """The review leaves out who does it ("Lets them win a pawn."), which reads as a note and not as speech."""
    return f"It {said[0].lower()}{said[1:]}" if _VERB.match(said) else said


def _reason(said: str | None, stands: str) -> str:
    """Why the better move was better, as the end of a sentence: what it does, or else how the game then stands."""
    if said is None or _SAYS_NOTHING.match(said):
        return stands.replace(" are ", " stay ", 1).replace(" is ", " stays ", 1)
    text = sentence(said).rstrip(".")
    return text[0].lower() + text[1:]


def answer(
    move: str, fine: bool, before: str, after: str, why: str | None, reply: str | None, lead: tuple[int, int],
    better: tuple[str, str | None] | None, voice: Voice,
) -> str:  # fmt: skip
    """Why a move is good or bad, whole and right as it stands. The coach only has to put it in its own voice.

    `before` and `after` are how the game stood, `lead` is the count before the line and at its end, `reply` is what
    the other side plays and what that does, and `better` is the better move with what it does."""
    why = None if why and _SAYS_NOTHING.match(why) else why
    out = [f"{move} is fine."] if fine else []
    if why:
        out.append(sentence(why))
    if not fine and reply and not (why and _SAYS_HOW.search(why)):
        san, _, does = reply.partition(": ")
        does = _ONLY_GOES.sub("", does)
        if len(does.split()) > 2:  # "their pawn" alone: it goes somewhere, and nothing can be seen to happen
            out.append(f"Next comes {san}: {does}.")
    if after == before:
        stands = after.replace(" are ", " are still ", 1).replace(" is ", " is still ", 1)
    else:
        stands = f"before it, {before.replace(' are ', ' were ', 1).replace(' is ', ' was ', 1)}; after it, {after}"
    if lead[0] != lead[1] and not fine:
        stands += f", and {_lead(lead[1], voice) if lead[1] else 'the points are level'}"
    out.append(f"{capital(stands)}.")
    if better:
        out.append(f"{better[0]} was better: {_reason(better[1], before)}.")
    return " ".join(out)


def who_is_better(stands: str, lead: int, voice: Voice, *, mate: bool = False, settled: bool = True) -> str:
    """The answer to "so who is better, and why?": Stockfish's word for it, and whether the count is the reason.

    `lead` is the player's, or White's. When the points say something else than Stockfish does, this says so, because
    a coach left to explain it makes a reason up. `settled` is False when the line stops in the middle of a trade."""
    level = stands == "it is about level"
    ahead = stands.split()[0] in ("you", "White")
    agree = lead == 0 if level else lead != 0 and ahead == (lead > 0)
    if mate:
        return f"{capital(stands)}: there is a mate coming."
    said = _lead(lead, voice) if lead else "the points are level"
    if agree:
        return f"{capital(stands)}, and {said}."
    if not settled:
        return f"{capital(stands)}. The line stops in the middle of a trade, so the points there are not final."
    return f"{capital(stands)}, though {said}: it is about where the pieces stand, not about what has been won."
