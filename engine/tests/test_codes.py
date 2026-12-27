"""The codes people sign in with: who gets one, how long it works, and how often anybody can ask and guess."""

import re
import time

import pytest

from chess_coach import accounts_store, codes, mail, state
from tests.hosted import OWNER, code_in, later

ALEX = "alex@example.com"
HERE = "203.0.113.1"


@pytest.fixture(params=["sqlite", "postgres"])
def sent(request, accounts_here):
    """The emails that went out, with the tables in each of the two databases."""
    if request.param == "postgres":
        request.getfixturevalue("shared")
    return accounts_here.sent


def wrong(right: str) -> str:
    return str((int(right[0]) + 1) % 10) + right[1:]


def used() -> list[str]:
    with state.common() as con:
        return [row[0] for row in con.execute("SELECT what FROM sign_in_tries ORDER BY id").fetchall()]


# ---------- the email ----------


def test_the_email_says_the_code_and_how_long_it_works_and_has_no_link(sent, monkeypatch):
    codes.ask(ALEX, None, HERE)
    [email] = sent
    code = code_in(email)
    shown = f"{code[:4]} {code[4:]}"
    assert (email["from"], email["to"], email["subject"]) == (mail.SENDER, [ALEX], f"{shown} is your ChessBrain code")
    for part in (email["text"], email["html"]):
        assert shown in part and "15 minutes" in part and "do not pass it on" in " ".join(part.split())
        assert not re.search(r"http|www|href|<img|link", part)
    monkeypatch.setenv("CHESS_COACH_MAIL_FROM", " ChessBrain <code@chess.example> ")
    codes.ask("sam@example.com", None, HERE)
    assert sent[1]["from"] == "ChessBrain <code@chess.example>"


def test_an_answer_to_the_email_goes_where_the_owner_says_and_never_to_them_by_itself(sent, monkeypatch):
    for number, (said, answers) in enumerate(
        [(None, None), ("none", None), (" help@chess.example ", "help@chess.example")]
    ):
        if said is not None:
            monkeypatch.setenv(mail.ANSWERS, said)
        codes.ask(f"alex{number}@example.com", None, HERE)
        assert sent[-1].get("reply_to") == answers


@pytest.mark.parametrize("answers", [[403], [500, 500], [None, None]])
def test_an_email_that_did_not_go_is_told_and_costs_nothing(sent, accounts_here, answers, caplog):
    first = codes.ask(ALEX, None, HERE)
    later(61)
    accounts_here.answers = list(answers)
    with pytest.raises(codes.NotSentError, match="could not send"):
        codes.ask(ALEX, first.ask, HERE)
    assert ALEX not in caplog.text and "re_test" not in caplog.text and "is your" not in caplog.text
    assert "did not take" in caplog.text or "could not be reached" in caplog.text
    assert codes.enter(first.ask, code_in(sent[0]), HERE), "the code from before goes on working"
    again = codes.ask(ALEX, None, HERE)
    assert again.sent, "and the minute does not count from an email that never went"


def test_trying_again_after_no_answer_cannot_send_it_twice(sent, accounts_here):
    accounts_here.answers = [None]
    assert codes.ask(ALEX, None, HERE).sent
    assert len(sent) == 1 and len(accounts_here.keys) == 2 and len(set(accounts_here.keys)) == 1


@pytest.mark.parametrize("text", [
    "", "alex", "alex@", "@example.com", "alex@example", "a b@example.com", "alex@example.com,sam@example.com",
    "alex@example.com\nbcc: sam@example.com", "Alex <alex@example.com>", "alex@exa mple.com", "alex@-example.com",
    f"{'a' * 65}@example.com", f"alex@{'b' * 63}.{'c' * 63}.{'d' * 63}.{'e' * 63}.com", "älex@example.com",
])  # fmt: skip
def test_what_is_no_address_gets_no_email(sent, text):
    with pytest.raises(codes.AddressError):
        codes.ask(text, None, HERE)
    assert sent == [] and used() == []


# ---------- one code ----------


def test_a_code_works_once_and_only_where_it_was_asked_for(sent):
    asked = codes.ask(f"  {ALEX.upper()} ", None, HERE)
    code = code_in(sent[0])
    assert 0 < asked.again_at - time.time() <= 60 and 0 < asked.expires_at - time.time() <= 900
    with pytest.raises(codes.ExpiredError):
        codes.enter("the ask of another browser", code, HERE)
    token = codes.enter(asked.ask, f" {code[:4]} {code[4:]}\n", HERE)
    assert accounts_store.session(token).account.email == ALEX
    with pytest.raises(codes.ExpiredError):
        codes.enter(asked.ask, code, HERE)


def test_somebody_else_asking_for_my_address_does_not_touch_my_code(sent):
    mine = codes.ask(ALEX, None, HERE)
    later(61)
    theirs = codes.ask(ALEX, None, "198.51.100.7")
    for _ in range(4):
        with pytest.raises(codes.WrongCodeError):
            codes.enter(theirs.ask, wrong(code_in(sent[1])), "198.51.100.7")
    with pytest.raises(codes.WrongCodeError):  # the code from my email is no use with their ask, nor theirs with mine
        codes.enter(mine.ask, code_in(sent[1]), HERE)
    assert codes.enter(mine.ask, code_in(sent[0]), HERE)


def test_a_code_is_over_after_fifteen_minutes(sent):
    asked = codes.ask(ALEX, None, HERE)
    later(890)
    with pytest.raises(codes.WrongCodeError, match="4 more tries"):
        codes.enter(asked.ask, wrong(code_in(sent[0])), HERE)
    later(20)
    with pytest.raises(codes.ExpiredError, match="Ask for a new one"):
        codes.enter(asked.ask, code_in(sent[0]), HERE)


def test_the_fifth_wrong_try_ends_the_code_and_says_when_a_new_one_can_come(sent):
    asked = codes.ask(ALEX, None, HERE)
    right = code_in(sent[0])
    for left in (4, 3, 2):
        with pytest.raises(codes.WrongCodeError, match=f"{left} more tries"):
            codes.enter(asked.ask, wrong(right), HERE)
    with pytest.raises(codes.WrongCodeError, match="1 more try"):
        codes.enter(asked.ask, wrong(right), HERE)
    for given in (wrong(right), right):  # the right one too, from now on
        with pytest.raises(accounts_store.WaitError, match=r"wrong 5 times.*new one in") as told:
            codes.enter(asked.ask, given, HERE)
        assert told.value.retry_at == pytest.approx(asked.again_at, abs=1)
    later(61)
    again = codes.ask(ALEX, asked.ask, HERE)
    assert again.ask == asked.ask and codes.enter(again.ask, code_in(sent[1]), HERE)


@pytest.mark.parametrize("typed", ["", "1234", "123456789", "abcdefgh"])
def test_what_cannot_be_a_code_uses_up_no_try(sent, typed):
    asked = codes.ask(ALEX, None, HERE)
    for _ in range(6):
        with pytest.raises(codes.WrongCodeError, match="8 digits"):
            codes.enter(asked.ask, typed, HERE)
    assert codes.enter(asked.ask, code_in(sent[0]), HERE)


def test_the_tables_hold_no_code_no_ask_and_no_network(sent):
    asked = codes.ask(ALEX, None, HERE)
    token = codes.enter(asked.ask, code_in(sent[0]), HERE)
    with state.common() as con:
        tables = ("sign_in_codes", "sign_in_tries", "account_sessions", "accounts")
        kept = str([tuple(row) for table in tables for row in con.execute(f"SELECT * FROM {table}").fetchall()])
    for secret in (asked.ask, token, code_in(sent[0]), HERE):
        assert secret not in kept


# ---------- asking again ----------


def test_asked_again_within_a_minute_the_first_code_stays(sent):
    first = codes.ask(ALEX, None, HERE)
    again = codes.ask(ALEX, first.ask, HERE)
    assert (again.ask, again.sent, again.expires_at) == (first.ask, False, first.expires_at)
    assert again.again_at == pytest.approx(first.again_at) and len(sent) == 1
    for other in (None, "made up"):
        with pytest.raises(accounts_store.WaitError, match=r"just sent a code.*in \d+ second") as told:
            codes.ask(ALEX, other, "198.51.100.7")
        assert told.value.retry_at == pytest.approx(first.again_at)
    later(61)
    new = codes.ask(ALEX, first.ask, HERE)
    assert new.sent and new.ask == first.ask and len(sent) == 2
    if code_in(sent[0]) != code_in(sent[1]):
        with pytest.raises(codes.WrongCodeError):
            codes.enter(new.ask, code_in(sent[0]), HERE)
    assert codes.enter(new.ask, code_in(sent[1]), HERE)


def test_an_ask_belongs_to_its_address(sent):
    first = codes.ask(ALEX, None, HERE)
    other = codes.ask("sam@example.com", first.ask, HERE)
    assert other.ask != first.ask
    assert accounts_store.session(codes.enter(first.ask, code_in(sent[0]), HERE)).account.email == ALEX


# ---------- the limits ----------


def _asks_until_refused(sent, email, network, most: int, step: float) -> accounts_store.WaitError:
    for n in range(most):
        assert codes.ask(email(n), None, network(n)).sent
        later(step)
    before = len(sent)
    with pytest.raises(accounts_store.WaitError) as told:
        codes.ask(email(most), None, network(most))
    assert len(sent) == before
    return told.value


def test_one_address_has_three_codes_an_hour_and_five_a_day(sent):
    names = ["alex", "alex+chess", "ALEX+2", "alex+3", "alex", "alex"]  # one mailbox
    told = _asks_until_refused(sent, lambda n: f"{names[n]}@example.com", lambda n: f"203.0.113.{n}", 3, 61)
    assert "This address" in str(told) and "in 57 minutes" in str(told)
    later(3600 - 3 * 61 + 1)
    assert codes.ask(ALEX, None, HERE).sent
    later(3600)
    assert codes.ask(ALEX, None, HERE).sent
    later(3600)
    with pytest.raises(accounts_store.WaitError, match=r"This address.*in 21 hours") as over:
        codes.ask(ALEX, None, HERE)
    later(over.value.retry_at - time.time() + 1)
    assert codes.ask(ALEX, None, HERE).sent


def test_one_network_has_fifteen_in_a_quarter_of_an_hour_and_forty_a_day(sent):
    told = _asks_until_refused(sent, lambda n: f"p{n}@example.com", lambda _: HERE, 15, 1)
    assert "where you are" in str(told) and "in 15 minutes" in str(told)
    assert codes.ask("p99@example.com", None, "198.51.100.7").sent, "another network is not held up"
    later(900)
    for n in range(100, 125):
        codes.ask(f"p{n}@example.com", None, HERE)
        later(61)
    with pytest.raises(accounts_store.WaitError, match=r"where you are.*hours"):
        codes.ask("p200@example.com", None, HERE)


def test_the_site_keeps_thirty_of_its_eighty_for_those_who_have_an_account(sent):
    accounts_store.session(codes.enter(codes.ask(ALEX, None, HERE).ask, code_in(sent[0]), HERE))
    later(61)
    told = _asks_until_refused(sent, lambda n: f"p{n}@example.com", lambda n: f"203.0.{n}.1", 49, 0)
    assert "all the codes I can send in a day" in str(told) and told.retry_at > time.time() + 86000
    for n, email in enumerate((ALEX, OWNER)):  # the owner's address counts as known before its first visit
        assert codes.ask(email, None, f"198.51.100.{n}").sent
    with state.common() as con:
        con.execute("UPDATE sign_in_tries SET at = ? WHERE who = 'site'", (time.time() - 5,))
        for _ in range(28):
            con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES ('code', 'site', ?)", (time.time() - 5,))
    later(61)
    with pytest.raises(accounts_store.WaitError, match="all the codes I can send in a day"):
        codes.ask(ALEX, None, "198.51.100.9")


def test_thirty_wrong_codes_from_one_network_stop_it_and_right_ones_do_not_count(sent):
    for n in range(6):
        asked = codes.ask(f"a{n}@example.com", None, f"203.0.113.{n}")
        for _ in range(4):
            with pytest.raises(codes.WrongCodeError):
                codes.enter(asked.ask, wrong(code_in(sent[-1])), HERE)
        codes.enter(asked.ask, code_in(sent[-1]), HERE)
    asked = codes.ask("b@example.com", None, "203.0.113.50")
    for _ in range(6):
        with pytest.raises((codes.ExpiredError, codes.WrongCodeError)):
            codes.enter("made up", "00000000", HERE)
    with pytest.raises(accounts_store.WaitError, match=r"wrong codes.*where you are.*minutes"):
        codes.enter(asked.ask, code_in(sent[-1]), HERE)
    assert codes.enter(asked.ask, code_in(sent[-1]), "198.51.100.7"), "another network is not held up"


def test_what_is_counted_goes_after_a_day(sent):
    asked = codes.ask(ALEX, None, HERE)
    with pytest.raises(codes.WrongCodeError):
        codes.enter(asked.ask, wrong(code_in(sent[0])), HERE)
    later(86401)
    codes.ask("sam@example.com", None, HERE)
    assert set(used()) == {"code"} and len(used()) == 4
    with state.common() as con:
        assert con.execute("SELECT count(*) FROM sign_in_codes").fetchone()[0] == 1


# ---------- who may have an account ----------


@pytest.mark.parametrize("setting", ["owner", "", None])
def test_a_site_that_is_not_open_says_so_and_sends_nothing(sent, monkeypatch, setting):
    if setting is None:
        monkeypatch.delenv("CHESS_COACH_SIGN_UP")
    else:
        monkeypatch.setenv("CHESS_COACH_SIGN_UP", setting)
    with pytest.raises(accounts_store.ClosedError, match="not open to everyone"):
        codes.ask(ALEX, None, HERE)
    assert sent == [] and used() == []
    assert codes.enter(codes.ask(OWNER, None, HERE).ask, code_in(sent[0]), HERE)


def test_closing_the_site_shuts_out_those_who_came_in_before(sent, monkeypatch):
    token = codes.enter(codes.ask(ALEX, None, HERE).ask, code_in(sent[0]), HERE)
    asked = codes.ask("sam@example.com", None, HERE)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "owner")
    assert accounts_store.session(token) is None
    with pytest.raises(accounts_store.ClosedError):
        codes.enter(asked.ask, code_in(sent[1]), HERE)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    assert accounts_store.session(token) is not None


def test_thirty_new_accounts_a_day_and_the_code_goes_on_working(sent, monkeypatch):
    monkeypatch.setattr(accounts_store, "NEW_A_DAY", 1)
    codes.enter(codes.ask(ALEX, None, HERE).ask, code_in(sent[0]), HERE)
    accounts_store.delete(accounts_store.named(ALEX).id)  # makes no room for another
    asked = codes.ask("sam@example.com", None, HERE)
    with pytest.raises(accounts_store.ClosedError, match="tomorrow"):
        codes.enter(asked.ask, code_in(sent[1]), HERE)
    assert codes.enter(codes.ask(OWNER, None, HERE).ask, code_in(sent[2]), HERE), "the owner always has room"
    monkeypatch.setattr(accounts_store, "NEW_A_DAY", 30)
    assert codes.enter(asked.ask, code_in(sent[1]), HERE)
    monkeypatch.setattr(accounts_store, "MOST_ACCOUNTS", 1)
    asked = codes.ask("pat@example.com", None, HERE)
    with pytest.raises(accounts_store.ClosedError, match="full"):
        codes.enter(asked.ask, code_in(sent[3]), HERE)
    later(61)
    assert codes.enter(codes.ask("sam@example.com", None, HERE).ask, code_in(sent[4]), HERE), "who has one comes in"


@pytest.mark.parametrize(("seconds", "words"), [
    (0.2, "in 1 second"), (40, "in 40 seconds"), (61, "in 2 minutes"), (3600, "in 60 minutes"),
    (3700, "in 2 hours"), (86400, "in 24 hours"), (90000, "in 2 days"),
])  # fmt: skip
def test_how_long_a_wait_is_in_words(seconds, words):
    assert accounts_store.after(seconds) == words
