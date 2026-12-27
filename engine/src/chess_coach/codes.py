"""The codes that people sign in with: made here, sent by `mail.py`, and checked here.

- A code works only together with the `ask` that the browser got which wanted it. So a stranger's wrong tries use up the
  stranger's own code, and never that of somebody else for the same address.
- The table has only hashes: of the code with a key that is not in the database, because all 8-digit numbers can be
  tried in moments, and of `ask`.
- A try is counted in the statement that reads the code, before it is compared, so tries that are sent together cannot
  share one.

The limits, with what they leave a stranger. The site sends at most 80 codes a day and each can be tried 5 times, so at
most 400 guesses a day meet a code that works, wherever they come from. With 8 digits that is 1 chance in 250,000 a day
that a stranger gets into any account at all, and 1 in 685 a year; with 6 digits it would be 1 in 7. One address gets
5 codes a day at most, which is 1 chance in 11,000 a year for that one account. The price: strangers on enough networks
can use up the day's codes, and nobody without an account can come in until some of them are a day old. Whoever is
signed in stays so, and 30 of the 80 are kept for those who have an account.
"""

import hashlib
import hmac
import os
import re
import secrets
import time
from dataclasses import dataclass

from chess_coach import accounts_store, mail, state
from chess_coach.accounts_store import DAY, WaitError, after

HOUR = 3600
DIGITS = 8
LASTS = mail.LASTS_MINUTES * 60
TRIES = 5
GAP = 60  # seconds between two emails to one address

# How many, in how many seconds.
Limits = tuple[tuple[int, int], ...]
ADDRESS: Limits = ((1, GAP), (3, HOUR), (5, DAY))
NETWORK: Limits = ((15, 900), (40, DAY))  # with room for a club, and for a mobile carrier that shares one address
SITE: Limits = ((80, DAY),)  # Resend's free plan sends 100
SITE_NEW: Limits = ((50, DAY),)  # of those, for addresses without an account
WRONG: Limits = ((30, 900),)  # wrong codes from one network. Right ones do not count

# What a browser accepts in a field for an address, with a dot after the @. Above all it has no < and no comma, with
# which one address could be made to look like another, or like two.
_ADDRESS = re.compile(
    r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    r"(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+"
)


class AddressError(ValueError):
    """What was given is no email address."""


class WrongCodeError(ValueError):
    """That is not the code."""


class ExpiredError(ValueError):
    """There is no code to enter any more, or there never was one."""


class NotSentError(RuntimeError):
    """The mail service did not take the email."""


@dataclass(frozen=True)
class Asked:
    ask: str  # what the browser has to send with the code
    sent: bool
    again_at: float
    expires_at: float


# ---------- counting ----------


@dataclass(frozen=True)
class _Counted:
    """One of those for whom something is counted."""

    who: str
    limits: Limits
    told: str


def _keyed(*said: str) -> str:
    """A hash that nobody can work out without the server's key."""
    return hmac.new(os.environ["SUPABASE_SECRET_KEY"].encode(), "\n".join(said).encode(), "sha256").hexdigest()


def _hash(ask: str) -> str:
    return hashlib.sha256(ask.encode()).hexdigest()


def _for_a_code(con, email: str, network: str) -> list[_Counted]:
    """For whom a code to this address counts. What follows a + is the same mailbox."""
    name, _, host = email.partition("@")
    out = [
        _Counted(_keyed("address", f"{name.partition('+')[0]}@{host}"), ADDRESS,
                 "This address has had all the codes I can send it for now."),
        _Counted(_keyed("network", network), NETWORK, "Too many codes were asked for from where you are."),
        _Counted("site", SITE, "I have sent all the codes I can send in a day."),
    ]  # fmt: skip
    known = accounts_store.is_owner(email) or con.execute("SELECT 1 FROM accounts WHERE email = ?", (email,)).fetchone()
    return out if known else [*out, _Counted("site-new", SITE_NEW, out[-1].told)]


def _over(con, what: str, counted: list[_Counted], now: float) -> tuple[float, _Counted, int] | None:
    """The limit that is over last of those that are reached: from when there is room again, whose it is, and its
    seconds."""
    reached = []
    for one in counted:
        for most, seconds in one.limits:
            sql = "SELECT at FROM sign_in_tries WHERE what = ? AND who = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"
            found = con.execute(sql, (what, one.who, now - seconds, most - 1)).fetchone()
            if found:
                reached.append((found[0] + seconds, one, seconds))
    return max(reached, key=lambda r: r[0], default=None)


def _count(con, what: str, who: str, now: float) -> int:
    sql = "INSERT INTO sign_in_tries (what, who, at) VALUES (?, ?, ?) RETURNING id"
    return con.execute(sql, (what, who, now)).fetchone()[0]


# ---------- asking for one ----------


def address(text: str) -> str:
    """The address in what somebody typed, in small letters."""
    email = accounts_store.plain(text)
    if len(email) > 254 or not _ADDRESS.fullmatch(email):
        raise AddressError("That is not an email address. Check it and try again.")
    return email


def ask(text: str, before: str | None, network: str) -> Asked:
    """Send a code to this address. `before` is the `ask` this browser got the last time. Nothing is sent when that was
    less than a minute ago. Raises WaitError when there can be none for now, and NotSentError when it did not go."""
    email, now = address(text), time.time()
    if not accounts_store.may_have_one(email):
        raise accounts_store.ClosedError(accounts_store.NOT_OPEN)
    with state.common() as con:
        con.begin_exclusive()  # those who ask together wait for each other
        con.execute("DELETE FROM sign_in_tries WHERE at < ?", (now - DAY,))
        con.execute("DELETE FROM sign_in_codes WHERE created_at < ?", (now - DAY,))
        sql = "SELECT expires_at, tries, used_at FROM sign_in_codes WHERE ask_hash = ? AND email = ?"
        mine = con.execute(sql, (_hash(before), email)).fetchone() if before else None
        counted = _for_a_code(con, email, network)
        if over := _over(con, "code", counted, now):
            free, one, seconds = over
            works = mine and mine["used_at"] is None and mine["tries"] < TRIES and mine["expires_at"] > now
            if seconds == GAP:
                if works:
                    return Asked(before, False, free, mine["expires_at"])
                raise WaitError(f"I have just sent a code to this address. Ask again {after(free - now)}.", free)
            raise WaitError(f"{one.told} Try again {after(free - now)}.", free)
        kept = {one.who: _count(con, "code", one.who, now) for one in counted}

    code = f"{secrets.randbelow(10**DIGITS):0{DIGITS}d}"
    if not mail.send_code(email, code):
        network_too = {one.who for one in counted if one.limits is NETWORK}  # whoever keeps trying is still held back
        with state.common() as con:
            for who, number in kept.items():
                if who not in network_too:
                    con.execute("DELETE FROM sign_in_tries WHERE id = ?", (number,))
        raise NotSentError("I could not send the email just now. Try again in a few minutes.")

    asked = Asked(before if mine else secrets.token_urlsafe(32), True, now + GAP, now + LASTS)
    with state.common() as con:  # only now, so that the code before it goes on working when this one did not go
        con.execute(
            "INSERT INTO sign_in_codes (ask_hash, email, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT (ask_hash) DO UPDATE SET code_hash = excluded.code_hash, created_at = excluded.created_at, "
            "expires_at = excluded.expires_at, tries = 0, used_at = NULL",
            (_hash(asked.ask), email, _keyed("code", asked.ask, code), now, asked.expires_at),
        )
    return asked


# ---------- entering it ----------


def enter(ask: str, typed: str, network: str) -> str:
    """The token of a new session for whoever has the code. Raises WrongCodeError, ExpiredError, WaitError, or
    ClosedError when the code is right and they still cannot come in, and then the code goes on working."""
    code, now = re.sub("[^0-9]", "", typed), time.time()
    if len(code) != DIGITS:
        raise WrongCodeError(f"The code has {DIGITS} digits. Check it in the email.")
    counted = [_Counted(_keyed("network", network), WRONG, "Too many wrong codes were entered from where you are.")]
    with state.common() as con:
        con.begin_exclusive()
        if over := _over(con, "wrong", counted, now):
            raise WaitError(f"{counted[0].told} Try again {after(over[0] - now)}.", over[0])
        found = con.execute(
            "UPDATE sign_in_codes SET tries = tries + 1 "
            "WHERE ask_hash = ? AND expires_at > ? AND used_at IS NULL AND tries < ? RETURNING email, code_hash, tries",
            (_hash(ask), now, TRIES),
        ).fetchone()
        if found and hmac.compare_digest(found["code_hash"], _keyed("code", ask, code)):
            token = accounts_store.sign_in(con, found["email"], now)
            con.execute("UPDATE sign_in_codes SET used_at = ? WHERE ask_hash = ?", (now, _hash(ask)))
            return token
        _count(con, "wrong", counted[0].who, now)
        if found is None:  # used up by wrong tries, or over in another way
            sql = "SELECT email, tries FROM sign_in_codes WHERE ask_hash = ? AND expires_at > ? AND used_at IS NULL"
            found = con.execute(sql, (_hash(ask), now)).fetchone()
            if found is None:
                refusal: ValueError = ExpiredError("This code no longer works. Ask for a new one.")
        if found:
            left = TRIES - found["tries"]
            if left:
                refusal = WrongCodeError(f"That is not the code. You have {left} more tr{'y' if left == 1 else 'ies'}.")
            else:
                over = _over(con, "code", _for_a_code(con, found["email"], network), now)
                free = over[0] if over else now
                when = f"You can ask for a new one {after(free - now)}." if over else "Ask for a new one."
                refusal = WaitError(f"That was wrong {TRIES} times, so this code no longer works. {when}", free)
    raise refusal  # after the transaction, or the try would not count
