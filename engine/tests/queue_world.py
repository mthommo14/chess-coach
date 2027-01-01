"""Accounts and their players, for the tests of the queue and of the worker."""

import time

from chess_coach import migrations, state


def make_tables() -> None:
    """In SQLite only a test has these: an ordinary copy of ChessBrain has no accounts."""
    with state.common() as con:
        for step in migrations.MIGRATIONS:
            if "account_players" in step.hosted_once or "CREATE TABLE work" in step.hosted_once:
                for statement in migrations.statements(step.hosted_once):
                    con.execute(statement)


def add(player_id: str, username: str = "example_friend", *, seen_at: float | None = None, since: str | None = None,
        site: str = "chess.com", time_zone: str = "Australia/Perth", time_class: str = "rapid",
        games_asked: int | None = None) -> str:  # fmt: skip
    """An account with a player of this id."""
    now, account = time.time(), f"account_{player_id}"
    with state.common() as con:
        con.execute(
            "INSERT INTO accounts (id, email, created_at, signed_in_at, seen_at) VALUES (?, ?, ?, ?, ?)",
            (account, f"{player_id}@example.com", now, now, now if seen_at is None else seen_at),
        )
        con.execute(
            "INSERT INTO account_players (id, account_id, site, username, name, since, time_zone, time_class, "
            "created_at, games_asked) VALUES (?, ?, ?, ?, 'Sam', ?, ?, ?, ?, ?)",
            (player_id, account, site, username, since, time_zone, time_class, now, games_asked),
        )
    return player_id


def rows(sql: str, *values) -> list[tuple]:
    with state.common() as con:
        return [tuple(row) for row in con.execute(sql, values).fetchall()]


def change(sql: str, *values) -> None:
    with state.common() as con:
        con.execute(sql, values)
