"""The accounts of the hosted copy, and the players that belong to them.

An account is a proven email address. The one for `ALLOWED_EMAIL` is the owner's, and to it belong the players from
the settings (`main` and CHESS_COACH_MORE_PLAYERS), who are not in these tables. Everyone else has one player here.
The tables are step 15 of `migrations.py`, in the usual player's schema.

Everything that needs to know whose a player is asks here.
"""

from chess_coach import config, state
from chess_coach.config import Coaching, Player

_PLAYERS = """
SELECT p.id, p.username, p.name, p.site, p.since, p.time_zone, p.time_class
FROM account_players p JOIN accounts a ON a.id = p.account_id
WHERE a.deleted_at IS NULL
"""


def _player(row) -> Player:
    coaching = Coaching.read({"time_zone": row["time_zone"], "time_class": row["time_class"]})
    return Player(row["id"], row["username"], row["name"], config.shared_dir() / "players" / row["id"], coaching,
                  row["site"], added_here=True, since=row["since"])  # fmt: skip


def players_of(account_id: str) -> list[Player]:
    """The players this account has in these tables: the owner's others come from the settings."""
    with state.common() as con:
        found = con.execute(f"{_PLAYERS} AND p.account_id = ? ORDER BY p.created_at, p.id", (account_id,)).fetchall()
    return [_player(row) for row in found]


def player(player_id: str) -> Player | None:
    """One player from these tables, whoever they belong to. A request has to ask `players_of` instead."""
    with state.common() as con:
        found = con.execute(f"{_PLAYERS} AND p.id = ?", (player_id,)).fetchone()
    return _player(found) if found else None


def account_of(player_id: str) -> str | None:
    """The id of the account this player belongs to, or None for a player from the settings and for nobody's."""
    with state.common() as con:
        found = con.execute("SELECT account_id FROM account_players WHERE id = ?", (player_id,)).fetchone()
    return found[0] if found else None
