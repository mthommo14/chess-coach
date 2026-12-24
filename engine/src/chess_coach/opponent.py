"""How somebody the player will meet opens their games, from the ones Chess.com or Lichess shows to everyone.

It is worked out for one question. The games are read, counted and gone: nothing about the person is written down or
kept in memory, and they do not become a player of this app.
"""

from collections import Counter
from dataclasses import dataclass, field

import chess

from chess_coach import accounts, endpoints, lessons, lichess, openings, words
from chess_coach.config import LICHESS

NEWEST = 100  # of their games
MOST_MONTHS = 4  # of Chess.com's archives to find them in, each of which is one request
MOVES = 4  # shown at one place, the most played first
OUTCOMES = {"win": "won"} | dict.fromkeys(("agreed", "repetition", "stalemate", "insufficient", "50move",
                                           "timevsinsufficient"), "drawn")  # fmt: skip


@dataclass
class _Branch:
    """What followed one move: how the games ended for the opponent, and the openings they became."""

    results: Counter = field(default_factory=Counter)
    names: Counter = field(default_factory=Counter)
    next: dict[str, "_Branch"] = field(default_factory=dict)

    @property
    def games(self) -> int:
        return sum(self.results.values())

    def add(self, result: str, name: str | None) -> None:
        self.results[result] += 1
        if name:
            self.names[name] += 1


def look_at(site: str, who: str, color: str, after: tuple[str, ...]) -> dict:
    """What `who` plays as `color` from the position after `after` (UCI moves), in any order of moves: their own moves
    there, or what they answer to each of the other side's."""
    name = accounts.username_from(who)
    games = [g for g in _newest(site, name) if g["rules"] == "chess" and g[color]["username"].lower() == name]
    start = lessons.board_after(after)
    at, found, kinds = openings.key(start), _Branch(), Counter()
    book = openings.fetched_book()
    for game in games:
        rows = openings.game_rows(game["url"], game["pgn"], color)
        first = next((i for i, row in enumerate(rows) if row["key_before"] == at), None)
        if first is None:
            continue
        result = OUTCOMES.get(game[color]["result"], "lost")
        named = book.deepest_name([row["uci"] for row in rows])
        kinds[game["time_class"]] += 1
        found.add(result, None)
        branch = found
        for row in rows[first : first + 2]:
            branch = branch.next.setdefault(row["uci"], _Branch())
            branch.add(result, named.name if named else None)
    theirs = start.turn == (color == "white")
    return {
        "opponent": name, "site": accounts.NAMES[site], "as": color, "games_as_that_side": len(games),
        "after": words.numbered(chess.STARTING_FEN, list(after)) or "the first move",
        "games_that_reached_it": found.games, "kinds": dict(kinds),
        "they_play" if theirs else "against": _shown(found, start, answers=not theirs),
    }  # fmt: skip


def _newest(site: str, name: str) -> list[dict]:
    """Their newest games in the shape of Chess.com's archives."""
    try:
        if site == LICHESS:
            sent = endpoints.get_lines(endpoints.lichess_games(NEWEST, user=name), at_once=True)
            return [g for g in map(lichess.game, sent) if g]
        months = endpoints.get(endpoints.archives(name), at_once=True)["archives"]
        found: list[dict] = []
        for url in reversed(months[-MOST_MONTHS:]):
            year, month = url.rstrip("/").split("/")[-2:]
            month_of = endpoints.get(endpoints.month(int(year), int(month), name), at_once=True)["games"]
            found += sorted(month_of, key=lambda g: g["end_time"], reverse=True)
            if len(found) >= NEWEST:
                break
        return found[:NEWEST]
    except endpoints.NotThereError as err:
        raise accounts.NoAccountError(site, name) from err


def _shown(branch: _Branch, board: chess.Board, *, answers: bool) -> list[dict]:
    """The moves played at `board`, the most played first, and with `answers` what the opponent did after each."""
    out = []
    for uci, one in sorted(branch.next.items(), key=lambda b: (-b[1].games, b[0]))[:MOVES]:
        said = {"move": words.numbered(board.fen(), [uci]), "games": one.games}
        if answers:
            then = board.copy(stack=False)
            then.push_uci(uci)
            said["they_answer"] = _shown(one, then, answers=False)
        else:
            said |= {k: one.results[k] for k in ("won", "drawn", "lost")}
            if one.names:
                said["mostly"] = one.names.most_common(1)[0][0]
        out.append(said)
    return out
