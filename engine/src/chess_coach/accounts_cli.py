"""The commands for the accounts of the hosted copy, which only its owner has: they run on the owner's computer.

cd engine && CHESS_COACH_STATE=postgres uv run --env-file ../.env chess-coach accounts list
"""

import argparse
import os
import time
from datetime import UTC, datetime, timedelta

SPENT_DAYS = 30


def add(sub: argparse._SubParsersAction) -> None:
    """Add them to `chess-coach`."""
    p = sub.add_parser("accounts", help="who has an account on the hosted copy: list, stop, let back in or delete them")
    what = p.add_subparsers(dest="what", required=True, metavar="WHAT")

    def one(name: str, does, help_text: str) -> argparse.ArgumentParser:
        its = what.add_parser(name, help=help_text)
        its.add_argument("email", help="the account's address")
        its.set_defaults(func=does)
        return its

    what.add_parser("list", help="every account, with its player and how much it uses").set_defaults(func=_list)
    one("browsers", _browsers, "where an account is signed in")
    out = one("sign-out", _sign_out, "sign an account out everywhere, such as when a phone is lost")
    out.add_argument("browser", nargs="?", help="only this one, by its id from `browsers`")
    one("stop", _stop, "shut an account out, and keep everything of theirs")
    one("let-in", _let_in, "let an account back in that was stopped")
    gone = one("delete", _delete, "delete an account with everything of theirs, for good")
    gone.add_argument("--yes", action="store_true", help="do not ask for confirmation")


def _needs(*settings: str) -> None:
    from chess_coach.config import shared_state

    if not shared_state():
        raise SystemExit("This is for the hosted copy, so it needs CHESS_COACH_STATE=postgres and its settings.")
    if missing := [name for name in settings if not os.environ.get(name, "").strip()]:
        raise SystemExit(f"This needs the hosted copy's settings, and {', '.join(missing)} is not set.")


def _of(email: str):
    from chess_coach import accounts_store

    _needs("ALLOWED_EMAIL")
    found = accounts_store.named(email)
    if found is None:
        raise SystemExit(f"Nobody has an account with {email}. `chess-coach accounts list` names them.")
    return found


def _not_the_owner(email: str, what: str) -> None:
    from chess_coach import accounts_store

    if accounts_store.is_owner(email):
        raise SystemExit(f"This is your own account, as ALLOWED_EMAIL says, and it cannot be {what}.")


def _day(at: float | None) -> str:
    from chess_coach.config import time_zone

    return f"{datetime.fromtimestamp(at or 0, UTC).astimezone(time_zone()):%Y-%m-%d %H:%M %Z}"


def _count(number: int, what: str) -> str:
    return f"{number} {what}{'' if number == 1 else 's'}"


# ---------- how much they use ----------


def _spent() -> dict[str, float]:
    """Dollars for the coach in the last days, for each player. The owner's usual player is ""."""
    from chess_coach import state

    since = state.iso(datetime.now(UTC) - timedelta(days=SPENT_DAYS))
    with state.common() as con:
        return dict(
            con.execute(
                "SELECT coalesce(b.player, ''), sum(s.usd) FROM model_spend s "
                "LEFT JOIN model_spend_by b ON b.spend_id = s.id WHERE s.created_at >= ? GROUP BY 1", (since,),
            ).fetchall()
        )  # fmt: skip


def _searched() -> dict[str, float]:
    """Seconds of Stockfish on the server in the last days, for each account. The owner is ""."""
    from chess_coach import state

    with state.common() as con:
        return dict(con.execute("SELECT account_id, sum(seconds) FROM engine_use GROUP BY 1").fetchall())


def _sizes() -> dict[str, int]:
    """The bytes of each player's tables with their indexes, by the name of the schema."""
    from chess_coach import postgres

    with postgres.inside(postgres.SCHEMA_NAME) as con:
        sql = (
            "SELECT n.nspname, sum(pg_total_relation_size(c.oid))::bigint FROM pg_class c "
            "JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE c.relkind = 'r' AND left(n.nspname, ?) = ? GROUP BY 1"
        )
        return dict(con.execute(sql, (len(postgres.SCHEMA_NAME), postgres.SCHEMA_NAME)).fetchall())


def _ago(seconds: float) -> str:
    for size, unit in ((86_400, "day"), (3600, "hour"), (60, "minute")):
        if seconds >= size:
            return f"{_count(int(seconds // size), unit)} ago"
    return "less than a minute ago"


def _list(_: argparse.Namespace) -> None:
    from chess_coach import accounts_store, players, postgres, work_queue

    _needs("ALLOWED_EMAIL")
    spent, searched, sizes, everybody = _spent(), _searched(), _sizes(), accounts_store.everybody()
    theirs: set[str] = set()
    for one in everybody:
        owner = accounts_store.is_owner(one.email)
        about = "you" if owner else f"stopped {_day(one.stopped_at)}" if one.stopped_at is not None else ""
        print(f"{one.email}{f'  ({about})' if about else ''}")
        print(f"  account {one.id}")
        print(f"  since {_day(one.created_at)}, last code {_day(one.signed_in_at)}, last visit {_day(one.seen_at)}")
        print(f"  Stockfish searched {searched.get('' if owner else one.id, 0):.0f} seconds in {SPENT_DAYS} days")
        for player in accounts_store.players_of(one.id):
            theirs.add(player.id)
            where = f"{player.username} on {player.site}" if player.username else "no account linked"
            size = sizes.get(f"{postgres.SCHEMA_NAME}_{player.id}", 0)
            _say_player(player.id, where, spent.get(player.id, 0.0), size)
        if owner:
            for its_id in ("", *(p.id for p in players.more())):
                theirs.add(its_id)
                schema = f"{postgres.SCHEMA_NAME}_{its_id}" if its_id else postgres.SCHEMA_NAME
                _say_player(its_id or players.USUAL, "from the settings", spent.get(its_id, 0.0), sizes.get(schema, 0))
    print(f"{_count(len(everybody), 'account')}. There can be {accounts_store.MOST_ACCOUNTS} besides yours.")
    if rest := sum(usd for who, usd in spent.items() if who not in theirs):
        print(f"Accounts that are gone spent ${rest:.2f} in the last {SPENT_DAYS} days.")
    heard = work_queue.last_seen()
    told = "never heard of" if heard is None else f"last heard of {_ago(time.time() - heard)}"
    print(f"The computer that reads games was {told}.")


def _say_player(player_id: str, where: str, usd: float, size: int) -> None:
    print(f"  player {player_id}: {where}, {size / 1e6:.1f} MB saved, ${usd:.2f} in {SPENT_DAYS} days")


# ---------- what the owner can do ----------


def _browsers(args: argparse.Namespace) -> None:
    from chess_coach import accounts_store

    found = accounts_store.browsers(_of(args.email).id)
    for one in found:
        print(f"{one.id}  signed in {_day(one.signed_in_at)}, until {_day(one.ends)}")
    if not found:
        print("Not signed in anywhere.")


def _sign_out(args: argparse.Namespace) -> None:
    from chess_coach import accounts_store

    ended = accounts_store.sign_out_everywhere(_of(args.email).id, args.browser)
    if args.browser and not ended:
        raise SystemExit("That is none of their browsers. `chess-coach accounts browsers` lists them.")
    print(f"{_count(ended, 'browser')} signed out.")


def _stop(args: argparse.Namespace) -> None:
    from chess_coach import accounts_store

    found = _of(args.email)
    _not_the_owner(found.email, "stopped")
    accounts_store.stop(found.id)
    print(f"{found.email} is signed out everywhere and cannot sign in. Everything of theirs is kept.")
    print(f"Let them back in with: chess-coach accounts let-in {found.email}")


def _let_in(args: argparse.Namespace) -> None:
    from chess_coach import accounts_store

    found = _of(args.email)
    accounts_store.let_back_in(found.id)
    print(f"{found.email} can sign in again.")


def _delete(args: argparse.Namespace) -> None:
    from chess_coach import accounts_store

    _needs("ALLOWED_EMAIL", "SUPABASE_URL", "SUPABASE_SECRET_KEY")  # their games are in the bucket
    accounts_store.finish()
    found = _of(args.email)
    _not_the_owner(found.email, "deleted")
    if not args.yes:
        print(f"This deletes the account of {found.email} with their games, puzzles, talks and notes, for good.")
        if input("Type yes to go on: ").strip().lower() != "yes":
            print("Nothing deleted.")
            return
    accounts_store.delete(found.id)
    print(f"Everything of {found.email} is deleted.")
