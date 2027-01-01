"""The commands that back up the database of the hosted copy and bring it back (docs/operations.md, "Back up")."""

import argparse
from pathlib import Path


def add(sub: argparse._SubParsersAction) -> None:
    """Add them to `chess-coach`."""
    p = sub.add_parser(
        "backup", help="save the hosted copy's database, encrypted, and delete backups older than 30 days"
    )
    p.set_defaults(func=_backup)
    p = sub.add_parser("restore", help="bring a backup back into an empty database")
    p.add_argument("file", type=Path, help="the backup")
    p.add_argument("--to", metavar="DATABASE", help='another database than that of the settings: "host=... dbname=..."')
    p.set_defaults(func=_restore)


def _backup(_: argparse.Namespace) -> None:
    from chess_coach import alive, backup

    found = _told(backup.make)
    size = found.file.stat().st_size / 1e6
    print(f"Backed up {found.rows:,} rows of {found.schemas} schemas, {size:.1f} MB: {found.file}")
    if found.deleted:
        print(f"Deleted {found.deleted} older than {backup.KEEP_DAYS} days.")
    if found.stuck:
        print(f"Could not delete {', '.join(found.stuck)}. The next backup tries again.")
    alive.tell(alive.BACKUP)


def _restore(args: argparse.Namespace) -> None:
    from chess_coach import backup

    found = _told(lambda: backup.restore(args.file, args.to))
    print(f"Brought back {found.rows:,} rows of {found.schemas} schemas.")


def _told(what):
    """What went wrong is for whoever typed the command."""
    import psycopg

    try:
        return what()
    except RuntimeError as err:  # a BackupError, or a setting of the database that is missing
        raise SystemExit(str(err)) from err
    except psycopg.Error as err:
        raise SystemExit(f"The database did not do it: {str(err).strip() or type(err).__name__}") from err
