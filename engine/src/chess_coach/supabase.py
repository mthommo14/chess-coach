"""Calls to the Supabase project a hosted copy uses: its sign-in service and its file storage.

The secret key stays on the server. It goes in the `apikey` header, which is where Supabase's `sb_secret_` keys belong.
Storage: https://supabase.com/docs/reference/self-hosting-storage, sign-in: https://supabase.com/docs/reference/auth
"""

import os
from functools import lru_cache

import httpx

DEFAULT_BUCKET = "chess-coach"


class StorageError(RuntimeError):
    """Supabase Storage could not do what was asked, in words for whoever runs the command."""


def bucket() -> str:
    return os.environ.get("CHESS_COACH_BUCKET") or DEFAULT_BUCKET


@lru_cache(maxsize=1)
def client() -> httpx.Client:
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY") if not os.environ.get(k)]
    if missing:
        raise RuntimeError(f"Set {' and '.join(missing)} to use Supabase.")
    return httpx.Client(
        base_url=os.environ["SUPABASE_URL"].rstrip("/"),
        headers={"apikey": os.environ["SUPABASE_SECRET_KEY"]},
        timeout=httpx.Timeout(60, connect=10),
    )


def _checked(reply: httpx.Response, what: str) -> httpx.Response:
    if reply.is_success:
        return reply
    raise StorageError(f"Supabase Storage could not {what} ({reply.status_code}).")


def make_private_bucket() -> None:
    """The bucket, created when it is missing. A public one is refused: it would show the player's games to anyone."""
    found = client().get(f"/storage/v1/bucket/{bucket()}")
    if found.is_success:
        if found.json().get("public") is not False:
            raise StorageError(f"The bucket {bucket()} is public. Make it private in Supabase, then publish again.")
        return
    made = client().post("/storage/v1/bucket", json={"id": bucket(), "name": bucket(), "public": False})
    _checked(made, f"create the bucket {bucket()}")


def download(name: str, *, timeout: float = 60) -> bytes | None:
    """An object's bytes, or None when there is no such object."""
    reply = client().get(f"/storage/v1/object/authenticated/{bucket()}/{name}", timeout=timeout)
    if reply.status_code in (400, 404) and "not" in reply.text.lower():  # Storage answers 400 for a missing object
        return None
    return _checked(reply, f"read {name}").content


def upload(name: str, body: bytes, kind: str, *, cache_seconds: int) -> None:
    headers = {"content-type": kind, "cache-control": f"max-age={cache_seconds}", "x-upsert": "true"}
    _checked(client().post(f"/storage/v1/object/{bucket()}/{name}", content=body, headers=headers), f"store {name}")


def names(folder: str) -> list[str]:
    """The names in one folder of the bucket, without the folder."""
    reply = client().post(f"/storage/v1/object/list/{bucket()}", json={"prefix": folder, "limit": 1000})
    return [o["name"] for o in _checked(reply, "list the bucket").json()]


def delete(old: list[str]) -> None:
    if old:
        _checked(client().request("DELETE", f"/storage/v1/object/{bucket()}", json={"prefixes": old}), "delete files")
