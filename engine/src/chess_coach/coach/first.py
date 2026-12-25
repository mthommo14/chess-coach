"""The tool a question plainly needs, chosen by rule and run before the model says a word.

"Why is 14.Rhe1 not good here?" needs `explain_move` on that move in that position, every time. A model that has to
work that out picks another position, another move or no tool at all once in a while, and takes some seconds to do it.
So the plain questions are settled here: the line is on the board at once, and the model starts with the answer in front
of it. "What now?" and "who is better?" are about the position itself, and are answered by the best move there and what
follows it. A question that no rule knows is left to the model, which has all the tools.

What a rule finds moves the player's board before anybody has read the question. So a rule has to be sure that it is
about the board, and in doubt it runs nothing: that costs a few seconds, and a board that jumps costs their trust.
"""

import contextlib
import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass, replace

import chess

from chess_coach import brilliant, notesearch, openings
from chess_coach.coach import board as practice
from chess_coach.coach import drawn, explain, known, proof, stands, streams, typed
from chess_coach.coach.stands import NOW
from chess_coach.words import numbered

MOST = 2  # moves explained before the model speaks: the board can only show one of them, the last
BRIEF = 14  # words: a longer message that has "what now" in it says more than that
GOES_ON_FOR = 3  # moves by each side, for who asks where it goes from here

_MOVE = re.compile(
    r"(?:(?P<number>\d{1,3})\s?(?P<dots>\.{3}|…|\.)\s?)?"
    r"(?<![A-Za-z0-9])(?P<san>O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?"
    r"|[a-h][18]=[QRBN]|[a-h][1-8])[+#]?(?![A-Za-z0-9])"
)
LINE = re.compile(r"\d{1,3}\.(?:\.\.)?\s?\S+(?:\s+(?:\d{1,3}\.(?:\.\.)?\s?)?[KQRBNOa-h][^\s,?]{1,6}){4,}")
# "Why not take the pawn?", "what if he takes it with the knight?", "can I take on e5?"
_TAKE = re.compile(
    r"""\b(?:(?:why|how\ come)\ (?:not|can'?t|don'?t|didn'?t|couldn'?t|shouldn'?t|wouldn'?t)
           |(?:can|could|should)(?:n'?t)?|what\ if|what\ (?:happens\ )?(?:when|about))
        (?:\ (?:i|we)|\ (?P<they>he|she|they|the\ opponent|my\ opponent))?(?:\ just|\ simply|\ not)?
        \ (?:takes?|taking|captures?|capturing|grabs?|grabbing)
        (?:(?:\ (?:the|that|this|his|her|their|my)(?:\ free|\ hanging|\ loose)?
             \ (?P<piece>pawn|knight|bishop|rook|queen)
             |\ (?:it|that|this)(?!\ (?!on\b|with\b|then\b|here\b|now\b|there\b)\w))
           (?:\ on\ (?P<square>[a-h][1-8]))?
          |\ on\ (?P<on>[a-h][1-8]))
        (?:\ with\ (?:the|my|his|her|their)\ (?P<by>pawn|knight|bishop|rook|queen|king))?\b""",
    re.I | re.X,
)
_WHY = re.compile(
    r"\b(why|wrong|bad|better|worse|instead|mistake|blunder|inaccuracy|lose|losing|lost|happens?|follows?|next|show"
    r"|good|best|works?|just|can'?t|cannot|what if|should)\b",
    re.I,
)
_THROWN = re.compile(
    r"\b(threw|throw|thrown|blew|blown|messed? up|chucked|gave away)\b.*\b(win|winning|won|ahead|better|game)\b"
    r"|\b(win|winning|won|ahead)\b.*\b(threw|throw|thrown|blew|blown|lost it|messed? up|chucked)\b", re.I
)  # fmt: skip
_WEAK = re.compile(
    r"\bwhat (?:should|do|can) i (?:need to )?(?:work on|practi[sc]e|train|fix|keep)"
    r"|\bwork on (?:this week|next|first)"
    r"|\bkeep (?:getting wrong|losing|making|doing wrong)|\bmy (?:biggest )?weak(?:ness|nesses|est)"
    r"|\bone thing i should"
    r"|\bwhy (?:do|am) i (?:keep )?los(?:e|ing)\b"
    r"|\bmistakes? (?:do )?i (?:always |usually |keep |mostly )?mak(?:e|ing)\b"
    r"|\bstuck (?:at|on|around|below|under) (?:about )?\d{3,4}\b", re.I
)  # fmt: skip
# Somebody who tells how they feel wants to be heard first, and not to read the numbers of a game.
_FEELS = re.compile(
    r"\b(?:nervous|nerves|anxi\w+|scared|afraid|panic\w*|shak(?:e|es|ing|y)|trembl\w+|can'?t sleep|gutted|furious"
    r"|devastated|ashamed|embarrass\w+|crying|depress\w+|hate (?:this|chess|myself)|(?:want to|gonna|i'?ll) quit"
    r"|done with (?:this|chess))\b", re.I
)  # fmt: skip
# On an empty board this is about all their games, and next to a move or a puzzle about that.
_WRONG = re.compile(r"\bwhat (?:am i|i'?m) (?:always |still |even )?doing wrong\b", re.I)
_HOW_MANY = re.compile(r"\bhow (?:many|much|long|often)\b", re.I)  # "how many games before you know my weaknesses"
# About the whole of what they played on against Stockfish. "Why was that bad?" is about their last move.
_PLAYED_ON = re.compile(
    r"\bhow (?:did (?:i|it|that) (?:do|go|play)|(?:was|is) (?:it|that|my (?:game|play))|am i doing)\b"
    r"|\b(?:i|to) (?:have )?look(?:ed)? for\b|\b(?:where|what|how|when) (?:\w+ ){0,3}(?:go|went|gone|going) wrong\b"
    r"|\b(?:my|the) (?:\w+ )?(?:worst|biggest|costliest|best) (?:move|mistake|blunder)\b"
    r"|\b(?:my|any|the) (?:mistakes?|blunders?)\b|\bcost me\b"
    r"|\bwhy (?:is|was) (?:my|the) position (?:so )?(?:bad|worse|lost|losing)\b"
    r"|\bwhy (?:did|am|do) i (?:lose|losing)\b|\bi have done (?:better|differently)\b", re.I
)  # fmt: skip


# About the move they have just played, without its name: "free rook!! i took it and lost. why".
_JUST_PLAYED = re.compile(
    r"\bwhat (?:just |the hell )?happened\b|\bwhat did i do(?: (?:so |that was )?(?:wrong|bad))?(?: there| here)?\W*$"
    r"|\b(?:go|went|gone|what'?s) wrong\b|\bsuddenly\b"
    r"|\bhow (?:is|was) (?:that|this|it) (?:a |such a )?(?:blunder|mistake|bad|draw)\b"
    r"|\bwhy does (?:it|the \w+) say\b.*(?:[-+]\s?\d|\?\?|\b(?:this|that|bad|wrong|blunder|mistake|inaccuracy|miss\w*"
    r"|draw|los\w+|win\w*|brilliant|good|best|better|worse)\b)"
    r"|\bwhy (?:is|was) (?:it|that|this) (?:so |such )?(?:a )?(?:bad|blunder|mistake|inaccuracy|draw|losing|lost)\b"
    r"|\b(?:wrong|mistake|blunder|no good|not good)\b.*\bwhy\b"
    r"|\bwhy (?:(?:is|was)n'?t (?:it|that|this)|(?:is|was) (?:it|that|this) not) (?:the |a )?(?:best|right|good)\b"
    r"|\bi (?:just )?(?:took|take|lost|drew)\b.*(?:\bwhy\b|\?\?)", re.I
)  # fmt: skip


# About the position on the board and not about a move: what comes next, what to play. How it stands is in `stands.py`.
_COMES_NEXT = re.compile(
    r"\bwhat(?:'?s| is)? (?:now|next|then)(?= *(?:[?!.,]|$))|\b(?:now|then) what\b"
    r"|^\W*(?:(?:ok(?:ay)?|and|so|but)\W+)+(?:then|after (?:this|that|it))\W*$"
    r"|\bwhat (?:comes|happens|follows) (?:(?:now|next|then|here|after)(?= *[?!.]*$)|from here"
    r"|after (?:this|that|it)\b)"
    r"|\bwhere (?:does|do|will|would|can) (?:it|this|that|things|the game|we|i) (?:all )?(?:go|lead|head)"
    rf"{NOW}"
    r"|\bhow (?:does|do|will|would|should) (?:it|this|that|things|the game|we|i) (?:(?:go|carry) on|continue|go)"
    rf"{NOW}", re.I
)  # fmt: skip
_TO_PLAY = re.compile(
    rf"\bwhat (?:should|shall|do|can|could|would|must) (?:i|we|you|he|she|they|white|black) (?:play|do|move|try){NOW}"
    rf"|(?<!was the )\b(?:best|right|strongest) (?:move|reply|continuation|plan)"
    rf"(?: for (?:me|us|him|her|them|white|black))?{NOW}", re.I
)  # fmt: skip
_IS_GOOD = re.compile(
    r"\b(?:is|was) (?:this|that|it)(?: move)? (?:a |any |the |really |still |actually )*"
    r"(?:(?:good|ok(?:ay)?|bad|fine|sound)(?: move| idea)?|right (?:move|idea|plan))(?: for (?:me|us|white|black))?"
    rf"(?: or (?:not|bad)| at all)?{NOW}", re.I
)  # fmt: skip


# Asks for the better move or the win, about a move that was played: "Rb5+ only drew. Was it winning and how?"
_BETTER = re.compile(
    r"\bwhat (?:should|could|must) (?:i|we|he|she|they|white|black) have (?:done|played|moved|tried)\b"
    r"|\bwhat (?:was|is|would (?:be|have been)) (?:the )?(?:better|best|right|correct|winning)"
    rf"(?: (?:move|reply|answer|way|continuation|plan|idea|one|line|option|try))?{NOW}"
    rf"|\bwhat(?:'?s| was| is) (?:better|the win){NOW}|\bhow (?:was|is) (?:it|this|that) (?:winning|won){NOW}"
    r"|\bhow (?:do|does|did|could|should|can|would) (?:i|we|he|she|they|white|black)"
    rf" (?:win (?:this|that|it|here|from here)|have won(?: (?:this|that|it))?){NOW}"
    r"|\b(?:winning|won|a win),? (?:and|but) how\b"
    r"|\bwhat(?: (?:was|is|else|to (?:do|play)))?(?: there| better)? instead\W*$", re.I
)  # fmt: skip
# About something else than the board, whatever the rest of the words look like.
_NOT_THE_BOARD = re.compile(
    r"\b(?:rating|elo|profile|account|settings?|training|study(?:ing)?|improv\w+|books?|courses?|videos?|lessons?"
    r"|puzzles?|tactics|openings?|championship|tournaments?|yesterday|today|tonight|tomorrow|games)\b"
    r"|\b(?:last|next|this|a|per) (?:week|month|year|night)\b|\blast (?:game|match)\b"
    r"|\bdid you\b|\byou(?:'re| are| were| said| told)\b", re.I
)  # fmt: skip


# Someone who may hurt themselves, said in the first person: "Nxf7 is suicidal" is about chess.
_TROUBLE = re.compile(
    r"\b(?:do ?n[o']?t|do not|no longer) (?:really |even )?(?:want|wanna) (?:to )?"
    r"(?:be alive|live|exist|be here any ?more)\b"
    r"|\b(?:kill|killing|hurt|hurting|harm|harming|cut|cutting) my ?self\b|\bself[ -]?harm"
    r"|\bend(?:ing)? my (?:own )?life\b|\b(?:i'?m|i am|i feel|i'?ve been|feeling) (?:\w+ )?suicidal\b"
    r"|\b(?:i(?:'d| would)? be|i'?m|i am) better off dead\b|\bno (?:reason|point) (?:to|in) liv(?:e|ing)\b"
    r"|\bi (?:just )?(?:want|wanna) (?:to )?die\b|\b(?:thinking (?:of|about)|commit) suicide\b", re.I
)  # fmt: skip
# A game that may still be going on, against a person: the model refuses it, so no move of it is worked out before. In
# doubt it is one: the model can still ask, and a move that is on the board cannot be taken back.
_SOMEBODY = (
    r"(?:someone|somebody|guy|girl|dude|kid|friend|mate|brother|sister|dad|mum|mom|son|daughter|cousin|uncle|boss"
    r"|colleague|coworker|neighbou?r|opponent|person|stranger|him|her|them|online|on chess\.?com|on lichess)"
)
_LIVE = re.compile(
    r"\bmid[ -]?game\b|\blive (?:game|match)\b|\b(?:playing|game|match) (?:right |on (?:it )?)?now\b|\bin progress\b"
    r"|\b(?:min(?:ute)?s?|sec(?:ond)?s?) left\b|\bon (?:my|his|her|their) clock\b"
    r"|\b(?:my|his|her|the) clock(?:'?s| is) (?:running|ticking)\b|\brunning out of time (?:here|now)\b"
    r"|\bmy (?:move|turn) (?:right )?now\b|\bit'?s my (?:move|turn)\b"
    r"|\b(?:i'?m|i am|we'?re|we are|currently|still) (?:\w+ ){0,2}(?:in|playing) (?:\w+ ){0,5}(?:game|match)\b"
    rf"|\b(?:i'?m|i am|we'?re|we are|currently|still) (?:\w+ ){{0,2}}playing (?:\w+ ){{0,4}}{_SOMEBODY}\b"
    r"|\bplaying (?:[\w.]+ ){0,5}(?:atm|(?:right )?now|at the moment)\b"
    r"|\b(?:my|the) opponent(?: has|'?s)? just (?:played|moved|did|took|went)\b"
    r"|\b(?:he|she|they|opponent)(?:'?s| is|'?re| are) waiting\b"
    r"|\bit'?s (?:a |my )?(?:\w+ )?(?:rated|ranked|online|blitz|bullet|rapid) (?:game|match)\b", re.I
)  # fmt: skip
# What says how good a move is, or shows it: the last two run for a drawing.
ON_THE_BOARD = ("explain_move", "explain_brilliant_move", "show_line", "show_position")
# What the notes do not answer: their own games and settings, what is on the board, and what they want done.
_NOT_GENERAL = re.compile(
    r"\b(?:my|our) (?:\w+ ){0,2}(?:games?|rating|record|accuracy|stats|results?|profile|set|goal|note)\b"
    r"|\b(?:that|this|the) (?:game|set|goal|note)\b"
    r"|\b(?:last|latest|recent|today|this week|this month|improving|vs|against) (?:game|match|month|week|me)\b"
    r"|\bhow (?:am i|do i do|did i|have i)\b|\b(?:did|have|had|was|were) i\b|\bam i (?:getting|improving|playing|any)\b"
    r"|\b(?:here|this position|this move|that move|on the board|this one|that one|the board)\b"
    r"|^(?:ok|okay|yes|yep|no|thanks|thx|cool|nice|hi|hey|hello|carry on|go on|next)\b[^?]{0,40}$"
    r"|\b(?:teach|make|give|build|set|show|open|start|play|quiz|test|remind) me\b|\bset up\b|\blet'?s\b|\bpuzzles?\b"
    r"|\b(?:remember|forget|delete|save|import|refresh|analy[sz]e|log ?in|ignore|joke|poem|bet)\b|\bprompt\b"
    r"|\b(?:do|does|did|are|can|could|will|would) you\b|\byou (?:give|use|say|said)\b|\b(?:against|with|like) you\b"
    r"|\bi (?:have|got) no games\b|\bover and over\b|\bam i \w+ with\b|\bwho(?:'?s| is) (?:better|winning|ahead)\b"
    r"|\b(?:best|right|next|good|better) move\b", re.I
)  # fmt: skip
# "how often do i run out of time" is counted in their games, and no note knows it.
# Nor what the coach said a moment ago.
_OWN_NUMBERS = re.compile(
    r"\bhow (?:often|many \w+) (?:do|did|have|am|was) i\b|\bhow many of my\b|\b(?:are|were|do|did) (?:most of )?my\b"
    r"|\byou (?:just )?(?:said|told)\b|\bi (?:just )?(?:got|had|was given) an?\b|\bvs\b|\bversus\b", re.I
)  # fmt: skip
# Asks about what a move gives up, so that has to be in the answer.
_SACRIFICE = re.compile(
    r"\b(?:sacrific\w*|sacs?|greek gift|brilliant\w*|giv(?:e|es|ing) (?:up|away)"
    r"|takes? my (?:queen|rook|bishop|knight))\b", re.I
)  # fmt: skip
# Only means something after what was said before it, so the notes would be searched for the wrong thing.
_GOES_ON = re.compile(
    r"^\W*(?:and|but|also|then|even if|what about|how about|which one|why not)\b"
    r"|\b(?:after|before|about|like|than) (?:that|this|it)\b|\btak(?:e|ing) (?:it |that )?back\b", re.I
)  # fmt: skip
# A greeting, a yes or a thank you. "hi how do i castle" is more than that.
_NO_QUESTION = re.compile(
    r"^\W*(?:ok(?:ay)?|yes|yep|no|cool|nice|hi|hey|hello|carry on|go on|next)(?:\W+\w+){0,2}\W*$"
    r"|\b(?:thanks|thank you|thx)\b[^?]{0,30}$", re.I
)  # fmt: skip
CLUE = re.compile(r"\b(?:clue|hint|nudge)s?\b", re.I)
_TELL_ME = re.compile(r"\b(?:answer|solution|give up|tell me|show me|what (?:is|was) (?:it|the move))\b", re.I)
_MORE = re.compile(r"\b(?:another|more|bigger|second|next|still)\b", re.I)


_EXAMPLE = re.compile(r"\b(?:an|another|one|some) (?:more )?(?:real )?examples?\b|\bshow me one\b", re.I)


@dataclass(frozen=True)
class First:
    tool: str
    args: dict
    shown: bool = True  # on the board, and not only told to the coach


@dataclass(frozen=True)
class Ran:
    """One of them that has run, and what it returned."""

    id: str
    first: First
    payload: dict


@dataclass(frozen=True)
class _Place:
    """A position the question may be about, and how a tool names it."""

    board: chess.Board
    names: dict


def _places(parsed: practice.BoardState) -> list[_Place]:
    """The positions a move in the question may belong to, the likeliest first."""
    out: list[_Place] = []

    def add(board: chess.Board, names: dict | None = None) -> None:
        if not board.is_game_over() and all(practice.key(board) != practice.key(p.board) for p in out):
            out.append(_Place(board, names or {"fen": board.fen()}))

    if parsed.game:
        ply = parsed.game["ply"]
        for at in (ply, ply + 1):
            try:
                board, _ = practice.game_position(parsed.game["game_id"], at)
            except (practice.Refused, KeyError):
                continue
            add(board, {"game_id": parsed.game["game_id"], "ply": at})
    for board, _ in reversed(parsed.wrong):
        add(board)
    if parsed.puzzle and parsed.puzzle.get("status") != "solving":
        add(parsed.screen)
    path = parsed.path()
    if parsed.mode == "line":
        for board in path:
            add(board)
    add(parsed.screen)
    for board in reversed(path):
        add(board)
    return out


def _named(message: str, places: list[_Place]) -> list[tuple[_Place, chess.Move]]:
    """The moves the message names, each with the first position it is legal in, in the order they were named."""
    found: list[tuple[_Place, chess.Move]] = []
    for m in _MOVE.finditer(message):
        san = m["san"].replace("0", "O")
        if re.fullmatch("[a-h][1-8]", san) and not m["number"] and not _pawn_move(message, m):
            continue  # "my knight on e5" names a square
        for place in places:
            b = place.board
            if m["number"] and (int(m["number"]) != b.fullmove_number or (m["dots"] != ".") == b.turn):
                continue
            try:
                move = b.parse_san(san)
            except ValueError:
                continue
            if all(practice.key(b) != practice.key(p.board) or move != other for p, other in found):
                found.append((place, move))
            break
    return found


def _pawn_move(message: str, m: re.Match) -> bool:
    before = message[: m.start()].rstrip().lower()
    return bool(re.search(r"\b(play|played|plays|playing|push|pushed|move|about|why not|is|was|if|do|does)$", before))


def _taking(message: str, parsed: practice.BoardState) -> First | None:
    """ "Why not take the pawn?" when the side it is about has one such capture, in the likeliest position that has."""
    asked = _TAKE.search(message)
    if asked is None:
        return None
    me, square = parsed.orientation == "white", (asked["square"] or asked["on"] or "").lower()
    side = not me if asked["they"] else me
    for place in _places(parsed):
        b = place.board
        if b.turn != side:
            continue
        found = [
            m for m in b.generate_legal_captures()
            if (not asked["piece"] or asked["piece"].lower() == _name_of(b, m))
            and (not square or square == chess.square_name(m.to_square))
            and (not asked["by"] or asked["by"].lower() == chess.piece_name(b.piece_type_at(m.from_square) or 1))
        ]  # fmt: skip
        if len(found) == 1:
            return _explain(place, found[0])
        if found:
            return None  # the coach asks which one, or sees it from the talk
    return None


def _instead(message: str, told: First, parsed: practice.BoardState) -> list[First]:
    """What was wrong with a move, and on the board what was better when that is what they ask, or when nothing was
    wrong with the move and there only was a better one."""
    if not (_BETTER.search(message) or _ended_with(told, parsed)) or practice.asks_for_a_move(parsed):
        return [told]
    return [replace(told, shown=False), First(told.tool, told.args | {"move": explain.BEST})]


def _ended_well(parsed: practice.BoardState) -> bool:
    """Whether the puzzle on the board is over with a good move that was not the answer."""
    return parsed.mode == "puzzle" and (parsed.puzzle or {}).get("status") == "good"


def _ended_with(told: First, parsed: practice.BoardState) -> bool:
    """Whether this is about that good move."""
    last = _last_own(parsed) if _ended_well(parsed) else None
    return last is not None and last.args == told.args


def _called_good(found: Sequence[First], parsed: practice.BoardState | None) -> str:
    """What the app has said of the good move that ended the puzzle, when that is the move they ask about. The answer
    begins with it, because what Stockfish makes of the same move can be called a mistake."""
    if parsed is None or len(found) != 2 or found[1].args.get("move") != explain.BEST:
        return ""
    if not _ended_with(found[0], parsed):
        return ""
    b = chess.Board(found[0].args["fen"])
    named = numbered(b.fen(), [b.parse_san(found[0].args["move"]).uci()])
    return f"{named} was a good move, and there was a better one."


def _last_own(parsed: practice.BoardState) -> First | None:
    """The player's last move on a free board, which may have had its reply, and the good one that ended a puzzle."""
    if parsed.mode != "free" and not _ended_well(parsed):
        return None
    boards = parsed.path()
    for i in range(len(parsed.moves) - 1, max(-1, len(parsed.moves) - 3), -1):
        if boards[i].turn == (parsed.orientation == "white"):
            return _explain(_Place(boards[i], {"fen": boards[i].fen()}), parsed.moves[i][0])
    return None


def _here(parsed: practice.BoardState) -> chess.Board:
    """The position they mean by "here". A game that was pasted stands at its beginning, and nobody asks about that."""
    at_the_start = parsed.screen.board_fen() == chess.STARTING_BOARD_FEN
    return parsed.path()[-1] if at_the_start else parsed.screen


def _not_to_move(to_play: re.Match | None, parsed: practice.BoardState) -> bool:
    """Whether "what do I play" is asked at the end of a line, where it is not their move, as it was at the start."""
    me = parsed.orientation == "white"
    mine = to_play is not None and re.search(r"\b(?:i|we|me|us)\b", to_play[0], re.I)
    return bool(mine) and parsed.mode == "line" and parsed.path()[0].turn == me != parsed.screen.turn


def _about_the_position(message: str, parsed: practice.BoardState, seen: Collection[str]) -> list[First]:
    """What a question about the position on the board needs: the best move there and what follows it, or for "is this
    good?" the player's own move that led to it. `seen` are the positions of the line the last answer put on the board:
    how one of those stands was told with it. "What do I play then?" over the line that punishes their move is asked
    about the position before it. Nothing while they are to find a move themselves."""
    comes_next, good = _COMES_NEXT.search(message), _IS_GOOD.search(message)
    how = stands.ASKED.search(message) or stands.CHANCES.search(message)
    to_play, better = _TO_PLAY.search(message), _BETTER.search(message)
    instead = (
        (to_play or better) and not comes_next and (practice.shows_a_mistake(parsed) or _not_to_move(to_play, parsed))
    )
    if not (comes_next or how or good or to_play or instead) or len(message.split()) > BRIEF:
        return []
    here = parsed.path()[0] if instead else _here(parsed)
    if practice.asks_for_a_move(parsed) or practice.on_a_step(parsed) or here.is_game_over():
        return []
    if here.board_fen() == chess.STARTING_BOARD_FEN:
        return []
    if parsed.mode == "puzzle" and re.search(r"\b(?:next|now)\b", message, re.I):
        return []  # they are done with it, and mean the next one
    if good and (last := _last_own(parsed)):
        return _instead(message, last, parsed)
    at = practice.key(here)
    if (how or good) and at in seen:
        return []
    names = next((p.names for p in _places(parsed) if practice.key(p.board) == at), {"fen": here.fen()})
    return [First("explain_move", {**names, "move": explain.BEST} | ({"ahead": GOES_ON_FOR} if comes_next else {}))]


def _name_of(b: chess.Board, capture: chess.Move) -> str:
    return chess.piece_name(b.piece_type_at(capture.to_square) or chess.PAWN)  # nothing stands there en passant


def _explain(place: _Place, move: chess.Move) -> First:
    return First("explain_move", {**place.names, "move": place.board.san(move)})


def in_trouble(message: str) -> bool:
    return bool(_TROUBLE.search(message.replace("\u2019", "'")))


def is_live(message: str) -> bool:
    return bool(_LIVE.search(message.replace("\u2019", "'")))


def _in_a_paste(message: str) -> list[First] | None:
    """The move they ask about in the game or position they pasted, else the one that cost the most in the game. None
    when nothing was pasted."""
    try:
        played = typed.game(message)
    except typed.pasted.PastedError:
        return []  # the coach is told what is wrong with it
    boards = reversed(played.positions()) if played else typed.positions(message)
    places = [_Place(b, {"fen": b.fen()}) for b in boards]
    if not places:
        return None
    named = _named(played.asked if played else message, places)
    if played and not named and (slips := typed.costliest(played)):
        worst = max(slips.values(), key=lambda s: s["win_before"] - s["win_after"])
        return [First("explain_move", {"fen": worst["fen"], "move": worst["san"]})]
    return [_explain(place, move) for place, move in named[:1]]


def calls(message: str, parsed: practice.BoardState | None, seen: Collection[str] = ()) -> list[First]:
    """What to run before the model answers, in order. Empty when no rule knows the question. `seen` are the positions
    that the last answer went through on the board (`practice.key`)."""
    message = message.replace("\u2019", "'")  # as a phone writes it
    if in_trouble(message):
        return []  # "I keep losing" is not a question about their mistakes then; `ready.py` answers
    feels = bool(_FEELS.search(message))
    if _THROWN.search(message) and not feels:
        return [First("find_thrown_games", {})]
    empty = parsed is None or not (parsed.moves or parsed.puzzle)
    weak = _WEAK.search(message) or (empty and _WRONG.search(message))
    if weak and not feels and not _HOW_MANY.search(message):
        return [First("get_mistakes", {})]
    if is_live(message):
        return []
    if (in_a_paste := _in_a_paste(message)) is not None:
        return in_a_paste
    if parsed is None:
        return _note(message)
    if parsed.mode == "lesson":
        return []
    if _asks_how_it_went(message, parsed):
        worst = practice.costliest_move(parsed)
        return [First("explain_move", {"fen": worst["fen"], "move": worst["san"]})] if worst else []
    named = _named(LINE.sub(" ", message), _places(parsed))
    if named:
        place, move = named[0]
        if parsed.good and move == parsed.good[1] and practice.key(place.board) == practice.key(parsed.good[0]):
            return []  # the app has said all there is to say of it before the puzzle is solved
        if _SACRIFICE.search(message) and brilliant.look(place.board, move):
            told = _explain(place, move)
            return [First("explain_brilliant_move", told.args), told]
        if len(named) == 1:
            return _instead(message, _explain(place, move), parsed)
        # Asked about two, the board ends with the one the question is about, which is the first one named.
        return [_explain(place, move) for place, move in reversed(named[:MOST])]
    if taken := _taking(message, parsed):
        return [taken]
    if drawn.meant(message, parsed):
        return [First(tool, args) for tool, args in drawn.looks(parsed)]
    here = not _NOT_THE_BOARD.search(message)
    asked = here and (_JUST_PLAYED.search(message) or _BETTER.search(message))
    if asked and (last := _last_own(parsed)):
        return _instead(message, last, parsed)
    if parsed.puzzle and parsed.puzzle.get("status") == "solving":
        # "Who is better?" is about the puzzle on the board, and no try of theirs is on it. After a good move "was
        # that good?" is about that one, and not about the wrong one before it.
        tries = _WHY.search(message) and not stands.of_the_position(message) and not parsed.good
        wrong = parsed.wrong[-1:] if tries else []
        return [_explain(_Place(b, {"fen": b.fen()}), move) for b, move in wrong]
    return [*(_about_the_position(message, parsed, seen) if here else ()), *_note(message)]


def example(message: str, results: Sequence[dict]) -> tuple[First, str] | None:
    """One of the player's own mistakes to look at, and the habit that goes with it, when they ask for an example of
    what `get_mistakes` found. `results` is what the tools have said so far: the same one is not shown twice."""
    found = next((r for r in reversed(results) if r.get("patterns")), None)
    if found is None or not _EXAMPLE.search(message):
        return None
    shown, worst = {r.get("position") for r in results}, found["patterns"][0]
    for where in worst["examples"]:
        game_id, _, ply = where.rpartition(":")
        played = practice.played_move(game_id, int(ply))
        if played and played[0] not in shown:
            return First("explain_move", {"game_id": game_id, "ply": int(ply), "move": played[1]}), worst["habit"]
    return None


def _note(message: str) -> list[First]:
    """The note on a question about chess in general, when there is one. Without it a model answers from memory, or
    with the player's own numbers, and both are wrong more often. It may still look elsewhere."""
    if len(message.split()) < 3 or _NOT_GENERAL.search(message) or _MOVE.search(message):  # a move is on the board
        return []
    if _GOES_ON.search(message) or notesearch.about(message) is None:
        return []
    return [First("search_knowledge", {"query": message, "limit": 3})]


def _asks_how_it_went(message: str, parsed: practice.BoardState) -> bool:
    if not practice._took_part(parsed) or _NOT_THE_BOARD.search(message) or drawn.meant(message, parsed):
        return False
    said = LINE.sub(" ", message)
    if parsed.screen.is_game_over() and (_JUST_PLAYED.search(said) or _BETTER.search(said)):
        return True  # the last move of a game that is over is seldom the one that decided it
    return bool(_PLAYED_ON.search(said))


def opening(message: str, parsed: practice.BoardState | None) -> str:
    """How a game went that the player played on against Stockfish, or a clue to the puzzle on the board, when that is
    what they ask. Empty otherwise."""
    if parsed is None or parsed.mode == "lesson":
        return ""
    if CLUE.search(message):
        return practice.clue(parsed, more=bool(_MORE.search(message))) or ""
    if not _asks_how_it_went(message, parsed):
        return ""
    if worst := practice.costliest_move(parsed):
        return f"{worst['move']} cost you the most."
    if slip := practice.smallest_slip(parsed):
        return (f"You did well: none of your moves lost much. {slip['move']} gave the most away, about {slip['cost']}% "
                "of your win chance, which is too little to matter.")  # fmt: skip
    return practice.nothing_given(parsed)


def only_stands(message: str, parsed: practice.BoardState | None, found: Sequence[First]) -> bool:
    """Whether they ask how the position on the board stands and nothing of what was `found` looks it up: a game that
    has not begun or has ended, or a position that the last answer went through. No note knows that."""
    if parsed is None or parsed.mode == "lesson" or any(f.tool != "search_knowledge" for f in found):
        return False
    if not stands.of_the_position(message) or len(message.split()) > BRIEF or _NOT_THE_BOARD.search(message):
        return False
    if is_live(message) or in_trouble(message) or _in_a_paste(message) is not None:
        return False
    return not (practice.asks_for_a_move(parsed) or practice.on_a_step(parsed))


def _may_be_known(message: str, parsed: practice.BoardState | None, found: Sequence[First], told: str) -> bool:
    """Whether the notes may hold the whole answer (`known.py`): when no rule has found what the question is about,
    and nothing is going on that every message belongs to."""
    if told or in_trouble(message) or any(f.tool != "search_knowledge" for f in found):
        return False
    if parsed and (parsed.mode == "lesson" or (parsed.puzzle and parsed.puzzle.get("status") == "solving")):
        return False
    if _OWN_NUMBERS.search(message) or (parsed and drawn.meant(message, parsed)):
        return False
    if len(notesearch.moves_in(message)[0]) > 1:  # "1.e4 c5 2.b4, any good?" is about that line
        return False
    return len(message.split()) <= known.LONGEST and _in_a_paste(message) is None


def ready_for(message: str, parsed: practice.BoardState | None, seen: Collection[str] = ()) -> dict:
    """All that `openrouter.Client.query` takes besides the prompt. Runs Stockfish for a game that was played on."""
    found = calls(message, parsed, seen)
    told = opening(message, parsed) or _called_good(found, parsed)
    if alone := only_stands(message, parsed, found):
        found = []
    general = not alone and _may_be_known(message, parsed, found, told)
    here = _here(parsed) if parsed is not None else chess.Board()
    on_the_board = here.board_fen() != chess.STARTING_BOARD_FEN
    # A note may know the opening on the board, whose next moves are looked up as well.
    goes_on = bool(found) and found[0].args.get("move") == explain.BEST
    look_up = general or goes_on or any(f.tool == "search_knowledge" for f in found)
    return {
        "question": message, "first": found, "opening": told, "general": general, "on_the_board": on_the_board,
        "look_up": _to_look_up(message, openings.key(here) if on_the_board else None) if look_up else None,
        "secret": _secret(message, parsed), "here": stands.Here(here) if parsed is not None else None,
    }  # fmt: skip


def _to_look_up(message: str, key: str | None) -> streams.Asked | None:
    return None if _NO_QUESTION.search(message) else streams.Asked(message, key=key)


def _secret(message: str, parsed: practice.BoardState | None) -> str:
    """The move that a lesson or a puzzle asks the player for now, without its number. Empty when they ask to be told,
    or have named it themselves."""
    if parsed is None or not practice.asks_for_a_move(parsed) or _TELL_ME.search(message):
        return ""
    san = ""
    if parsed.mode == "puzzle":
        san = practice.puzzle_move(parsed) or ""
    elif practice.on_a_step(parsed):
        from chess_coach.coach import walks

        with contextlib.suppress(walks.WalkError):
            san = (walks.asked_for(parsed.walk or "") or "").rpartition(".")[2]
    san = san.rstrip("+#")
    return "" if proof.names(message, san) else san


def asked_for(first: First) -> str:
    """For the log and the tests: `explain_move 14.Rhe1`."""
    if first.tool == "explain_move" and "fen" in first.args and first.args["move"] != explain.BEST:
        b = chess.Board(first.args["fen"])
        return f"explain_move {numbered(b.fen(), [b.parse_san(first.args['move']).uci()])}"
    return " ".join([first.tool, *map(str, first.args.values())])
