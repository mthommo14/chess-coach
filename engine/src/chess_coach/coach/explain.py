"""Why one move is good or bad: Stockfish's verdict on it, what comes next, and what that costs, for the coach to put
into words.

Everything here is searched or counted, never written by a model. A move that was played in a stored game has the
label that its review shows, and any other one the band of what it loses (`analyse.classify`). The line is
Stockfish's own, and what is won or lost is counted along that line.
"""

import contextlib
import contextvars
import re
import threading
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import replace

import chess
import chess.engine

from chess_coach import commentary, db, events, exchange, level, queries, review, triage, words
from chess_coach.analyse import classify
from chess_coach.coach import board as practice
from chess_coach.coach import engine, facts, mated, undid
from chess_coach.config import coach_db
from chess_coach.stockfish import MATE_CP, MATE_FROM, chance, told_from, win_pct

DEPTH = 18  # deeper in an ending (`deep_enough`)
EXTEND_DEPTH = 14  # to carry on a line that Stockfish cut short
# A search ends here when it has not reached its depth, because the player waits to see the line. On 90 moves of games,
# 30 of them in endings, the reply was the same every time as after a search to the end, and the label but twice.
SECONDS = 2.5
STANDING_SECONDS = 1.0  # for who is better, which needs no exact number
AHEAD = 5  # moves by each side after the move
SHORTEST = 3  # moves told, the one asked about included: it, the reply and the answer to that
MAX_AHEAD = 7  # with the move itself this still fits on the board (practice.MAX_LINE)
INACCURACY = 5  # points of win chance, about half a pawn in a level position
BEST = "best"  # in the place of a move: the one that Stockfish would play


class _Searches:
    """What Stockfish found, by position and depth. Kept, because a second search that its time cuts short can
    differ by a few points and the player sees both. For the same reason whoever asks for a search that is still going
    on waits for that one: the board is described while its line is worked out, and both look at the same positions."""

    def __init__(self, most: int) -> None:
        self._most = most
        self._found: OrderedDict[tuple[str, int], Future] = OrderedDict()
        self._lock = threading.Lock()

    def __call__(self, fen: str, depth: int) -> dict:
        with self._lock:
            known = self._found.get((fen, depth))
            found = self._found.setdefault((fen, depth), Future())
            self._found.move_to_end((fen, depth))
            while len(self._found) > self._most:
                self._found.popitem(last=False)
        if known is None:
            try:
                found.set_result(engine.analyse(chess.Board(fen), chess.engine.Limit(depth=depth, time=SECONDS)))
            except BaseException as err:  # the next one to ask may have more luck
                with self._lock:
                    self._found.pop((fen, depth), None)
                found.set_exception(err)
        try:
            return found.result()
        except engine.RestingError:
            if known is None:
                raise
        return self(fen, depth)  # it rests for whoever asked first, which need not be the one who asks now

    def has(self, fen: str, depth: int) -> bool:
        with self._lock:
            return (fen, depth) in self._found

    def cache_clear(self) -> None:
        with self._lock:
            self._found.clear()


_searched = _Searches(512)


def _submit(pool: ThreadPoolExecutor, what: Callable, *args) -> Future:
    """Do it in a thread that knows whom it is for, as the hosted copy counts searches for each account."""
    return pool.submit(contextvars.copy_context().run, what, *args)


def _search(b: chess.Board, depth: int) -> dict:
    return _searched(b.fen(), depth)


def extended(b: chess.Board) -> dict | None:
    """What the search that carries on a line has found for this position already."""
    return _search(b, EXTEND_DEPTH) if _searched.has(b.fen(), EXTEND_DEPTH) else None


def deep_enough(b: chess.Board) -> int:
    return triage.depth_of(b, DEPTH)


def reviewed(b: chess.Board, game_id: str | None = None) -> dict | None:
    """The game review's own row for this position, so that everything here quotes the numbers the review shows:
    `game_id`'s when it has the position, else the newest."""
    if not coach_db().exists():
        return None
    with db.connect() as con:
        rows = queries.fetch_dicts(
            con.execute(
                "SELECT m.*, n.best_line AS reply_line FROM moves m "
                "LEFT JOIN moves n ON n.game_id = m.game_id AND n.ply = m.ply + 1 "
                "WHERE m.fen_before = ? AND m.best_uci IS NOT NULL AND m.eval_before_cp IS NOT NULL "
                "ORDER BY m.game_id = ? DESC, m.game_id DESC LIMIT 1",
                [b.fen(), game_id or ""],
            )
        )
    return rows[0] if rows else None


def _line(b: chess.Board, pv: list[chess.Move], plies: int) -> list[str]:
    """`pv` cut or carried on to `plies` moves; shorter only when the game ends."""
    b = b.copy(stack=False)
    out: list[str] = []
    queue = list(pv)
    while len(out) < plies and not b.is_game_over():
        if not queue:
            queue = list(_search(b, EXTEND_DEPTH).get("pv", []))
            if not queue:
                break
        move = queue.pop(0)
        out.append(move.uci())
        b.push(move)
    return out


def that_hold(start: chess.Board, lines: list[tuple[int, list[chess.Move]]]) -> list[list[chess.Move]]:
    """Each of Stockfish's lines from `start` up to where the score it is told with is still right, given as White's.

    A search looks at the end of its own line with little depth left, and a mistake there makes the line bad advice. So
    the last position is searched by itself, and the one before it for as long as a score differs by an inaccuracy."""

    def holds(cp: int, pv: list[chess.Move]) -> list[chess.Move]:
        for n in range(len(pv), 1, -1):
            b = start.copy(stack=False)
            for move in pv[:n]:
                b.push(move)
            if b.is_checkmate():
                now = -MATE_CP if b.turn else MATE_CP
            else:
                now = 0 if b.is_game_over() else _search(b, deep_enough(b))["score"].white().score(mate_score=MATE_CP)
            if abs(win_pct(now) - win_pct(cp)) < INACCURACY:
                return pv[:n]
        return pv[:1]

    with ThreadPoolExecutor(engine.PROCESSES) as pool:
        return [found.result() for found in [_submit(pool, holds, *line) for line in lines]]


def _told(start: chess.Board, ucis: list[str], *, asked: bool, quiet: bool = False) -> list[str]:
    """As much of a line as makes its point, cut where a count means something. Stockfish's lines run on for moves
    that have nothing to do with the question, and stop in the middle of trades. `asked` keeps the length the player
    asked for, and `quiet` is for a move that is not about material, whose line stops as soon as it can."""
    end = start.copy(stack=False)
    for uci in ucis:
        end.push_uci(uci)
    if end.is_game_over():
        return ucis
    stops = exchange.settled(start, ucis)
    if not stops:
        return ucis
    if asked:
        return ucis[: stops[-1][0]]
    if quiet:
        return ucis[: next((ply for ply, _ in stops if ply >= SHORTEST), stops[-1][0])]
    whole = exchange.swing(start, ucis, start.turn)
    had = exchange.balance(start, start.turn)

    def made(b: chess.Board) -> bool:
        won = exchange.balance(b, start.turn) - had
        return abs(won) >= abs(whole.sure) if whole.sure else won == whole.last

    return ucis[: next((ply for ply, b in stops if ply >= SHORTEST and made(b)), stops[-1][0])]


def _lost_by(start: chess.Board, line: list[str]) -> int | None:
    """How many moves in the line has cost the side to move something for good, however quiet the reply looks."""
    had, ply = exchange.balance(start, start.turn), None
    for i, b in reversed(exchange.settled(start, line)):
        if exchange.balance(b, start.turn) >= had and not _a_piece_for_pawns(start, b):
            break
        ply = i
    return ply if ply is None else max(ply, min(SHORTEST, len(line)))


def _a_piece_for_pawns(start: chess.Board, end: chess.Board) -> bool:
    """A bishop for three pawns is a level count and a lost bishop."""
    return (
        re.fullmatch(r"a (?:knight|bishop|rook|queen) for .*pawns?", exchange.haul(start, end, not start.turn))
        is not None
    )


def _in_a_trade(b: chess.Board) -> bool:
    """Whether something is about to be taken or a check has to be met, so that the count may still change."""
    return b.is_check() or exchange.offered(b) > 0


def _end(b: chess.Board, cp: int, voice: facts.Voice) -> str:
    """How the line stops, so that nobody says it ends in a mate or a win that it never reaches. `cp` is White's."""
    if b.is_checkmate():
        return "In checkmate."
    if b.is_game_over():
        return "In a draw on the board."
    text = f"The line stops here, {voice.turn(b)}, and {_stands(cp, voice)}"
    if _in_a_trade(b):
        text += ", in the middle of a trade or a check, so the count may still change"
    if abs(cp) >= MATE_FROM:
        text += "; the mate comes later and is not in this line"
    return text + "."


def _voice(args: dict, start_side: str, session_id: str | None) -> facts.Voice:
    """Who the player is: in their own game by the game, else as the board they last sent says, else nobody knows. In a
    game of others there is no player."""
    if game := args.get("game_id"):
        side = None if review.of_others(str(game)) else start_side == "white"
    else:
        side = practice.player_side(session_id)
    return facts.Voice(side, by_number=level.reads_numbers())


def _stands(cp: int, voice: facts.Voice, *, about: bool = False) -> str:
    """Who is better, in the words that suit the player. `cp` is White's."""
    return facts.with_number(facts.number(cp, voice, about=about), facts.standing(win_pct(cp), voice, chess.WHITE))


def standing(b: chess.Board, voice: facts.Voice) -> str | None:
    """Who is better in a position, in words. A short search has no exact number to give, and says so."""
    if b.is_game_over():
        return None
    if stored := reviewed(b):
        cp = stored["eval_before_cp"]
    else:
        if _searched.has(b.fen(), depth := deep_enough(b)):  # the same position for the same question
            found = _search(b, depth)
        else:
            found = engine.analyse(b, chess.engine.Limit(depth=DEPTH, time=STANDING_SECONDS))
        cp = found["score"].white().score(mate_score=MATE_CP)
    return _stands(told_from(b, cp), voice, about=True)


def explain_move(args: dict, session_id: str | None, *, show: bool = False) -> dict:
    """One move, told from the player's side: what it does, what follows, what that costs, and what was better.

    With `show` the line of that move goes on the player's board. While they are still solving the position as a puzzle,
    what was better stays out of the result, so the coach cannot give it away. `move` can be BEST, for a question about
    the position itself (`first.py`)."""
    source = {k: args[k] for k in ("fen", "game_id", "ply", "puzzle_id", "moves") if args.get(k)}
    if args.get("fen") and not show:
        # With no shared board the player types their position, and only this call ever sees it.
        with contextlib.suppress(ValueError):
            practice.remember(session_id, [chess.Board(str(args["fen"]))])
    start, default, _ = practice._source(source, session_id)
    if start.is_game_over():
        raise practice.Refused("The game is over in that position.")
    stored, wanted = reviewed(start, str(args.get("game_id") or "")), str(args["move"])
    try:
        move = _best(start, stored, session_id) if wanted == BEST else practice.parse_move(start, wanted)
    except ValueError as err:
        raise practice.Refused(
            f"{args['move']} is not legal in {start.fen()}, where {practice.side(start)} is to move. Check which "
            "position and which side the player means, for example with `moves`."
        ) from err
    ahead = max(1, min(int(args.get("ahead") or AHEAD), MAX_AHEAD))
    mover = start.turn
    san = words.numbered(start.fen(), [move.uci()])
    after = start.copy(stack=False)
    after.push(move)

    sign = 1 if mover == chess.WHITE else -1
    depth = deep_enough(start) if wanted == BEST else max(deep_enough(start), deep_enough(after))
    if depth > DEPTH and stored and move.uci() not in (stored["uci"], stored["best_uci"]):
        stored = None  # the review may not have looked as far as this does, and then the two could not be compared
    if stored:
        pv = [chess.Move.from_uci(u) for u in events.line_ucis(start.fen(), stored["best_line"])]
        pv = pv or [chess.Move.from_uci(stored["best_uci"])]
        cp_before = sign * stored["eval_before_cp"]
    else:
        if wanted != BEST and not after.is_game_over():  # both are needed: at the same time takes half as long
            with ThreadPoolExecutor(2) as pool:
                for found in [_submit(pool, _search, b, depth) for b in (start, after)]:
                    found.result()
        before = _search(start, depth)
        pv, cp_before = list(before["pv"]), before["score"].pov(mover).score(mate_score=MATE_CP)
    best = move if after.is_checkmate() else pv[0]  # no move is better than mate
    solving = practice.is_solving(session_id, start) and move != best
    own = stored if stored and move.uci() == stored["uci"] else None
    # A try at a puzzle has the label of `verdict`.
    shown = review.labels_shown(own["game_id"])[own["ply"]] if own and wanted != BEST and not solving else None
    if after.is_game_over():
        cp_after = MATE_CP if after.is_checkmate() else 0
        reply: list[str] = []
    elif move == best and not (shown and shown[0] in commentary.BAD):
        cp_after = cp_before
        reply = _line(after, pv[1:], 2 * ahead)
    elif own:
        cp_after = sign * own["eval_after_cp"]
        line = events.line_ucis(after.fen(), own["reply_line"]) if own["reply_line"] else []
        reply = _line(after, [chess.Move.from_uci(u) for u in line], 2 * ahead)
    else:
        found = _search(after, depth)
        cp_after = found["score"].pov(mover).score(mate_score=MATE_CP)
        reply = _line(after, list(found.get("pv", [])), 2 * ahead)
    win_before, win_after = win_pct(cp_before), win_pct(cp_after)
    # Two searches of nearly the same position can disagree a little; a move cannot improve on the best one.
    loss = max(0.0, (win_before - win_after) / 100)
    label, close = shown or (classify(loss, move == best), None)
    voice = _voice(args, default, session_id)
    if solving:  # the better move often still works a move later, and the line must not play it for them
        reply = next((reply[:i] for i in range(1, len(reply), 2) if reply[i] == best.uci()), reply)
    rows = facts.verdict_rows(start, move, (sign * cp_before, pv), (sign * cp_after, _moves(reply)))
    # The same rounding of a second search as above. A great move is told like a best one: by what it does.
    rows[0]["cls"] = "Best" if label == "Great" else label
    free = facts.free_piece(start, best, voice)
    because = facts.missed_free_piece(facts.why(rows, voice, solving=solving), free)
    asked = bool(args.get("ahead"))
    whole = [move.uci(), *reply]
    lost_by = _lost_by(start, whole) if label in commentary.BAD else None  # though perhaps not at once
    if hits := facts.only_attacks(because):
        if label in commentary.WRONG and lost_by is None:
            whole = [move.uci(), *_line(after, _moves(reply), 2 * ahead + 4)]
            lost_by = _lost_by(start, whole)
            whole = whole if lost_by else whole[: len(reply) + 1]
        because = None if lost_by else because  # it attacks one thing and wins another, which is what the move costs
    if hits and lost_by and not asked:
        played = whole[:lost_by]
    else:
        played = _told(start, whole, asked=asked, quiet=not lost_by and not facts.wins_or_loses(because))
    line_boards = _boards(start, played)
    result = exchange.swing(start, played, mover)
    # How it stood before the move, as they are told it, which `loss` is not about.
    stood = told_from(start, cp_before)
    numbers = facts.number(sign * stood, voice), facts.number(sign * cp_after, voice)
    out = {
        "answer": "",
        "in_short": "",
        "move": san,
        "by": voice.side(mover),
        "verdict": _verdict(san, label, stood, cp_after, voice, mover),
        "why": because,
        "what_follows": facts.line(start, played, voice),
        "count": facts.change(start, played, voice),
        "at_the_end": facts.count(line_boards[-1], voice),
        "how_it_ends": _end(line_boards[-1], sign * cp_after, voice),
        "who_is_better": "",
        "now": "",
    }
    if why := _mated(line_boards[-1], voice):
        out["why_it_is_mate"] = why
    first = chess.WHITE if voice.player is None else voice.player
    lost = exchange.balance(start, mover) - exchange.balance(line_boards[-1], mover)
    counts = (lost > 0 or _a_piece_for_pawns(start, line_boards[-1])) and not _in_a_trade(line_boards[-1])
    won = exchange.won(start, played, not mover) if counts else None
    out["why"] = because = facts.by_the_count(because, won)
    if label in commentary.BAD and len(played) > 1 and (line_boards[-1].is_checkmate() or facts.lets_win(because, won)):
        gave_up = (
            undid.sentence(start, move, chess.Move.from_uci(played[1]), voice),
            undid.opens(after, played[1:], voice),
        )
        if any(gave_up):
            out["what_it_gave_up"] = " ".join(x for x in gave_up if x)
    about = facts.Told(
        move=san, label=label, mover=mover, fine=label not in commentary.BAD, why=because,
        before=facts.standing(win_pct(stood), voice, mover), after=facts.standing(win_after, voice, mover),
        lead=(exchange.balance(start, first), exchange.balance(line_boards[-1], first)), follows=out["what_follows"],
        won=won,
        again=bool(because) and bool(re.search(rf"attacks .*\bon {chess.square_name(move.to_square)}\b", because))
        and played[2:3] != [] and played[2].startswith(chess.square_name(move.to_square)),
        mate=abs(cp_after) >= MATE_FROM, numbers=numbers, mated=_mated(line_boards[-1], voice),
        gave_up=out.get("what_it_gave_up", ""),
    )  # fmt: skip
    practice.remember(session_id, line_boards)
    if solving:
        out["better"] = "Kept back: they are still solving this. Do not say what it is."
    elif move != best:
        line = _line(start, pv, min(len(pv), 2 * ahead))
        rows = facts.verdict_rows(start, best, (sign * cp_before, pv), (sign * cp_before, pv[1:]))
        said = facts.says_something(facts.why(rows, voice))
        if said and _does_that_too(start, after, move, said):
            said = None
        ends = _boards(start, line)[-1]
        if said and "even trade" in said and exchange.balance(ends, mover) != exchange.balance(start, mover):
            said = None  # even at first, and not by the end of the line
        said = f"Takes {free} for free." if free and said and said.startswith("Wins ") else said
        said = said and facts.wins_what_was_missed(said, because)
        said = said and facts.out_of_danger(facts.what_it_takes(said, start, best, voice), start, best, voice)
        soon = _soon_wins(start, line)
        line = _told(start, line, asked=asked, quiet=not facts.wins_or_loses(said))
        about = replace(
            about, better=words.numbered(start.fen(), [best.uci()]), better_why=said,
            better_wins=soon, better_mated=_mated(_boards(start, line)[-1], voice),
            refutes=_refutes(start, after, best, reply, loses=lost > 0 and not said) if cp_before < MATE_FROM else None,
        )  # fmt: skip
        if (because or "").startswith("Misses a way to win") and not said:
            about = replace(about, better_takes=facts.then_takes(facts.line(start, line, voice)))
        out["better"] = _better(about, start, line, sign * cp_before, voice, session_id)
        out["better"]["win_chance"] = (
            f"{voice.whose(mover)} win chance stays at {chance(cp_before)}% with {about.better}"
        )
    out["in_short"] = facts.reason(about, voice)
    out["now"] = facts.now(about, voice)
    out["who_is_better"] = out["how_it_ends"] if after.is_game_over() else facts.who_is_better(about, voice)
    out["answer"] = facts.answer(about, voice)
    if label in commentary.BAD and voice.player == mover and (check := facts.look_for(out)):
        out["next_time"] = check
    out |= {"position": start.fen(), "label": label, "win_chance_before": chance(stood),
            "win_chance_after": chance(cp_after), "summary": f"Checked {san}"}  # fmt: skip
    if close:
        out["close_call"] = close
    if show:
        caption, tone = _caption(san, label, out["why"]), "bad" if label in commentary.BAD else "good"
        point = result.ply if result.last else None  # a line in which nothing is won has no such place
        out["board"] = _show(start, default, args, session_id, caption, tone, played, line_boards, point, voice)
        out["on_the_board"] = "They watch this line on their board, with these words beside each move. Do not say so."
        out["summary"] = f"Played out {san} on the board"
    return out


def _best(start: chess.Board, stored: dict | None, session_id: str | None) -> chess.Move:
    if practice.is_solving(session_id, start):
        raise practice.Refused("They are still looking for the move in that position. Do not say what it is.")
    return chess.Move.from_uci(stored["best_uci"]) if stored else _search(start, deep_enough(start))["pv"][0]


def _mated(end: chess.Board, voice: facts.Voice) -> str:
    return mated.how(end, voice) if end.is_checkmate() else ""


def _better(about: facts.Told, start: chess.Board, line: list[str], cp: int, voice: facts.Voice,
            session_id: str | None) -> dict:  # fmt: skip
    """The better move, told as the one asked about is. `cp` is White's."""
    boards = _boards(start, line)
    practice.remember(session_id, boards)
    return {
        "move": about.better,
        "in_short": facts.better(about),
        "why": facts.capital(about.refutes) + "." if about.refutes else about.better_why,
        "what_follows": facts.line(start, line, voice),
        "count": facts.change(start, line, voice),
        "how_it_ends": _end(boards[-1], cp, voice),
    } | ({"why_it_is_mate": about.better_mated} if about.better_mated else {})


def _moves(ucis: list[str]) -> list[chess.Move]:
    return [chess.Move.from_uci(u) for u in ucis]


def _does_that_too(start: chess.Board, after: chess.Board, move: chess.Move, said: str) -> bool:
    """Whether the move that was played does all that the better one does: then that is not what made it better."""
    if said.startswith("Develops"):
        home = chess.BB_RANK_1 if start.turn else chess.BB_RANK_8
        return start.piece_type_at(move.from_square) in (chess.KNIGHT, chess.BISHOP) and bool(
            home & chess.BB_SQUARES[move.from_square]
        )
    squares = [chess.parse_square(s) for s in re.findall(r"\bon ([a-h][1-8])\b", said)]
    return said.startswith("Attacks") and bool(squares) and all(s in after.attacks(move.to_square) for s in squares)


def _refutes(start: chess.Board, after: chess.Board, best: chess.Move, reply: list[str], *, loses: bool) -> str | None:
    """What the better move has against the reply that hurts the move played: the plainest reason there is. A mate is
    always worth saying. With `loses` the reply won material, and it is looked up what it wins now."""
    b = start.copy(stack=False)
    b.push(best)
    answer = chess.Move.from_uci(reply[0]) if reply else None
    if answer not in b.legal_moves:
        return None
    said = words.numbered(b.fen(), [reply[0]])
    b.push(answer)
    for mate in list(b.legal_moves):
        b.push(mate)
        found = b.is_checkmate()
        b.pop()
        if found:
            return f"{said} then runs into {words.numbered(b.fen(), [mate.uci()]).rstrip('#')}, mate"
    b.pop()
    same = b.is_capture(answer) == after.is_capture(answer)  # else it is another move by the same name
    if not b.is_capture(answer) and commentary.what_it_does(b, answer) is None:
        return None  # it hits nothing any more, so nothing has to stop it
    b.push(answer)
    if not loses or not same or b.is_game_over():
        return None
    line = [best.uci(), reply[0], *(m.uci() for m in _search(b, DEPTH).get("pv", [])[: 2 * AHEAD])]
    points = exchange.settled(start, line)
    if not points:
        return None
    gained = [exchange.balance(at, start.turn) - exchange.balance(start, start.turn) for _, at in points]
    if min(gained) < 0:
        return None
    then = words.numbered(b.fen(), line[2:3])
    if gained[0] > 0 and gained[-1] > 0:
        won = exchange.won(start, line[: points[0][0]], start.turn)
        return f"if {said}, {then} wins {won}" if points[0][0] == 3 else f"{said} then loses {won}"
    return f"{said} then wins nothing because of {then}"


def _soon_wins(start: chess.Board, line: list[str]) -> str | None:
    """What a quiet move wins with one of the next two moves after it, against Stockfish's replies: `if 27.Nh6,
    27...Ndxf4 wins a pawn`."""
    boards = _boards(start, line[:5])
    had = exchange.balance(start, start.turn)
    for i in (2, 4):
        if len(boards) <= i + 1 or exchange.balance(boards[i], start.turn) != had:
            return None
        if exchange.balance(boards[i + 1], start.turn) > had and not _in_a_trade(boards[i + 1]):
            reply, then = (words.numbered(boards[n].fen(), [line[n]]) for n in (i - 1, i))
            won = exchange.won(start, line[: i + 1], start.turn)
            return f"if {reply}, {then} wins {won}" if i == 2 else f"it gets to {then}, which wins {won}"
    return None


def _boards(start: chess.Board, ucis: list[str]) -> list[chess.Board]:
    out = [start.copy(stack=False)]
    for uci in ucis:
        b = out[-1].copy(stack=False)
        b.push_uci(uci)
        out.append(b)
    return out


def _verdict(san: str, label: str, before: int, after: int, voice: facts.Voice, mover: chess.Color) -> str:
    """`Blunder. 12...Nxc3 takes your win chance from 62% to 7%: they are winning.` It names the move, so that the
    fall cannot be told as if the better move had caused it. The scores are the mover's."""
    whose, stands = voice.whose(mover), facts.standing(win_pct(after), voice, mover)
    text = f"{label}. {san} takes {whose} win chance from {chance(before)}% to {chance(after)}%"
    if chance(before) == chance(after):
        text = f"{label}. {san} keeps {whose} win chance at {chance(after)}%"
    return f"{text}: {stands}."


def _caption(san: str, label: str, why: str | None) -> str:
    verdict = {"Great": "a great move", "Best": "the best move", "Excellent": "a good move", "Good": "a good move"}.get(
        label, f"{'an' if label == 'Inaccuracy' else 'a'} {label.lower()}"
    )
    caption = f"{san} is {verdict}. {facts.sentence(why) if why else 'This is what comes next.'}"
    return caption if len(caption) <= practice.MAX_CAPTION else f"{san} is {verdict}. This is what comes next."


def _show(start, default, args, session_id, caption, tone, played, boards, point, voice) -> dict:
    """The line on the player's board: its first move marked, and a few words beside every move.

    `point` is how many moves it takes to show what the move wins or loses; the board stops there first."""
    moves = []
    for b, uci in zip(boards, played, strict=False):
        move = chess.Move.from_uci(uci)
        note = facts.capital(facts.move(b, move, voice)) + "."
        moves.append({"uci": uci, "san": b.san(move), "note": note})
    first = moves[0]["uci"]
    event = practice._event(
        "line", start, practice._orientation(args, _facing(voice, default)), caption,
        [{"from": first[:2], "to": first[2:4], "tone": tone}], [], moves=moves, point=point,
    )  # fmt: skip
    practice._store(event, session_id, boards)
    return event


def _facing(voice: facts.Voice, default: str) -> str:
    """The board stays on the player's side, whoever is to move."""
    return default if voice.player is None else "white" if voice.player else "black"
