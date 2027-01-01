"""What players ask, and where the coach and the app fail them: `chess-coach heard`.

It is put together from what is kept of the conversations that are not deleted: the questions and answers, what the
players said about them and about puzzles, labels and patterns (`heard_api.py`), and how the coach came to them
(`coach/trace.py`). All of it is found by rules that can be read here, without a model, so nothing leaves the computer.

By itself the command writes one private page about the players of this computer, or on the hosted copy's state about
the owner's, to `state.report_file()`. The page repeats what people wrote. Only this command makes it, the server never
imports this module, and no address gives the file out. When a conversation is deleted for good, `state.forget_chats`
deletes the page with it.

What one account asked, and what all testers asked last, is only printed. Those players can delete what they wrote from
another computer, which reaches no file here.
"""

import itertools
import json
import os
import re
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from html import escape
from pathlib import Path
from statistics import median

from chess_coach import accounts_cli, accounts_store, config, knowledge, level, notesearch, players, state, words
from chess_coach.coach import trace, typed

ELSE = "Something else"
MOVED = "A move they played for the coach"
# What a question was about, by the first tool that was used for it. `ANY` say nothing about that.
SUBJECTS = {
    "Their games": ("list_games", "review_game", "find_thrown_games", "refresh_games", "analyse_game", "job_status",
                    "query_data"),
    "Their mistakes and how they are doing": ("get_mistakes", "get_profile", "get_training_history"),
    "A move or a position": ("analyse_position", "explain_move", "show_better"),
    "What to do next": ("whats_next", "training_plan"),
    "Puzzles": ("build_training_set", "create_puzzle_set", "open_puzzle_set", "search_my_puzzles",
                "search_library_puzzles", "watch_solving", "opening_puzzles", "mistake_puzzles", "theme_puzzles",
                "more_like_it", "puzzle_clue", "puzzle_answer", "keep_looking"),
    "Brilliant moves": ("find_brilliant_moves", "explain_brilliant_move"),
    "Openings": ("find_openings", "list_openings", "find_surprises", "opening_lines", "draft_opening_lesson",
                 "create_opening_lesson", "correct_opening_lesson"),
    "An opponent": ("look_at_opponent",),
    "Lessons on the board": ("teach", "lesson_step"),
    "Playing a game": ("start_practice_game", "play_practice_move"),
    "Games between AIs": ("read_ai_game",),
    "Themselves, and how to be spoken to": ("set_level", "remember", "update_memory", "get_memory"),
}  # fmt: skip
ANY = ("search_knowledge", "read_knowledge", "offer_choices", "show_position", "show_line", "set_find_move",
       "show_again", "write_pgn")  # fmt: skip
_BY_TOOL = {tool: subject for subject, names in SUBJECTS.items() for tool in names}
_BY_BOARD = {"puzzle": "Puzzles", "lesson": "Lessons on the board", "walk": "Lessons on the board",
             "game": "Their games"}  # fmt: skip

VERDICTS = {"helped": "It helped", "wrong": "Not right", "missed": "Not what they asked"}
WRONG = {"puzzle": "A puzzle", "label": "The label of a move", "pattern": "A pattern"}
SLOWEST = 10
# The topic in the id of a note, or of a passage from one.
_NOTE = re.compile(r'(?:^|"id": ")(?:note:|answer:)?([a-z-]+)/')
_NOT_THAT = re.compile("|".join((  # how a message begins that says the answer was not it
    r"no\b(?=\W+\w)(?!\W+(?:problem|worries|thanks?)\b)", r"nope\b", r"not (?:what|that|really)\b",
    r"that(?:'s| is|s) not\b", r"i meant?\b", r"i asked\b", r"you did(?:n'?t| not)\b",
    r"i (?:still )?do(?:n'?t| not) (?:get|understand)\b", r"(?:what|how) do you mean\b",
)), re.I)  # fmt: skip


@dataclass(frozen=True)
class Turn:
    number: int  # on this page
    who: str
    level: str  # one of level.STEPS: what it was then, or what it is now for a turn from before that was kept
    chat: str
    at: datetime  # in the player's own time zone
    asked: str
    status: str
    subject: str
    verdict: str | None
    words: str | None
    seconds: float | None  # None from before traces were kept
    nothing: str | None  # why the coach had nothing to go by
    offered: frozenset[str]  # the answers there were to press
    board: str  # what was on it when they asked
    whole: str


@dataclass(frozen=True)
class Wrong:
    """Something that a player said is wrong."""

    who: str
    at: datetime
    what: str
    words: str
    about: str  # the position, the game and what the app said, a line for each


@dataclass
class Found:
    """What the page shows."""

    turns: list[Turn]
    again: list[tuple[Turn, Turn]] = field(default_factory=list)  # asked, and asked again
    last: list[Turn] = field(default_factory=list)  # of each conversation
    wrong: list[Wrong] = field(default_factory=list)


# ---------- reading ----------


def read(days: int | None = None) -> Found:
    """Every question of the last `days`, or all there are, of whoever CHESS_COACH_PLAYER names or of everyone."""
    whom = [players.wanted()] if os.environ.get(config.WANTED_VARIABLE) else players.everyone()
    since = state.iso(datetime.now(UTC) - timedelta(days=days)) if days else ""
    turns: list[Turn] = []
    wrong: list[Wrong] = []
    for player in filter(_there(), whom):
        with config.playing_as(player):
            plays, who, zone = level.current().name, _called(), config.time_zone()
            for row in _rows(since):
                turns.append(_turn(row, len(turns) + 1, who, plays, zone))
            wrong += _said_wrong(who, zone, since)
    turns.sort(key=lambda t: t.at)
    wrong.sort(key=lambda w: w.at)
    chats: dict[str, list[Turn]] = {}
    for t in turns:
        chats.setdefault(t.chat, []).append(t)
    pairs = [pair for chat in chats.values() for pair in itertools.pairwise(chat)]
    # An answer that was pressed is what the coach offered.
    typed_next = [(a, b) for a, b in pairs if a.status == "done" and b.asked not in a.offered]
    again = [(a, b) for a, b in typed_next if asked_again(a.asked, b.asked)]
    return Found(turns, again, [chat[-1] for chat in chats.values()], wrong)


def _there() -> Callable[[config.Player | None], bool]:
    """Tells of a player whether they have anything saved. In the hosted database, looking would make it: whoever was
    added on this computer is not there, and neither is an account that has opened nothing."""
    if not config.shared_state():
        return lambda player: True
    ids = accounts_store.schemas()
    return lambda player: (player.id if player else "") in ids


def _called() -> str:
    card = players.card()
    return card["name"] or card["username"] or card["id"]


ALWAYS = "9999"  # after every time there is
ALL = 2**62


def _rows(since: str, until: str = ALWAYS, most: int = ALL) -> list[dict]:
    """The newest questions from `since` to `until`, the oldest of them first."""
    with state.connect() as con:
        sql = (
            "SELECT h.*, t.seconds, t.usd, t.steps_json FROM chat_history h "
            "JOIN chat_sessions s ON s.session_id = h.session_id AND s.deleted_at IS NULL "
            "LEFT JOIN turn_traces t ON t.id = h.id WHERE h.created_at >= ? AND h.created_at < ? "
            "ORDER BY h.id DESC LIMIT ?"
        )
        return [dict(r) for r in con.execute(sql, (since, until, most))][::-1]


def _said_wrong(who: str, zone, since: str, until: str = ALWAYS, most: int = ALL) -> list[Wrong]:
    with state.connect() as con:
        sql = "SELECT * FROM said_wrong WHERE created_at >= ? AND created_at < ? ORDER BY id DESC LIMIT ?"
        rows = con.execute(sql, (since, until, most)).fetchall()[::-1]
    return [
        Wrong(
            who, datetime.fromisoformat(r["created_at"]).astimezone(zone), WRONG[r["kind"]], r["words"],
            "\n".join(f"{name}: {told}" for name, told in json.loads(r["about_json"]).items() if told is not None),
        )
        for r in rows
    ]  # fmt: skip


def _turn(row: dict, number: int, who: str, plays: str, zone) -> Turn:
    events = json.loads(row["events_json"])
    board = json.loads(row["board_json"]) if row["board_json"] else {}
    steps = json.loads(row["steps_json"]) if row["steps_json"] else []
    asked = " ".join(typed.in_words(row["message"]).split())
    used = [e["data"]["name"] for e in events if e["event"] == "tool_start"]
    return Turn(
        number=number, who=who, chat=row["session_id"], asked=asked, status=row["status"], seconds=row["seconds"],
        level=next((s["level"] for s in steps if s.get("level")), plays),
        at=datetime.fromisoformat(row["created_at"]).astimezone(zone),
        subject=subject(asked, used, board, steps), verdict=row["verdict"], words=row["remark"],
        nothing=nothing_found(steps), board=_on_board(board), whole=_whole(row, events, steps),
        offered=frozenset(o["message"] for e in events if e["event"] == "choices" for o in e["data"]["options"]),
    )  # fmt: skip


def _whole(row: dict, events: list[dict], steps: list[dict]) -> str:
    answer = "".join(e["data"]["text"] for e in events if e["event"] == "text_delta")
    if row["steps_json"] is None:
        return f"The player wrote:\n{row['message']}\n\nThe player read:\n{answer or '(nothing)'}"
    return trace.in_words(row | {"question": row["message"], "answer": answer, "steps": steps})


def _on_board(board: dict) -> str:
    """What the board was about, and how it stood."""
    if not board:
        return "nothing was sent"
    about = []
    if puzzle := board.get("puzzle"):
        about.append(f"puzzle {puzzle.get('puzzle_id')} of the set {puzzle.get('set_id')}, {puzzle.get('status')}")
    if game := board.get("game"):
        about.append(f"game {game['game_id']} after {game['ply']} moves of either side")
    if lesson := board.get("lesson"):
        about.append(f"lesson {lesson['lesson_id']}, line {lesson['line_id']}")
    if walk := board.get("walk"):
        about.append(f"the lesson on the board {walk['id']}")
    if fen := board.get("fen"):
        about.append(fen)
    if answer := board.get("answer"):
        about.append(f"they played {answer.get('san')}")
    return ", ".join(about)


# ---------- one account, or all testers ----------

Whom = list[tuple[str, config.Player | None]]  # what each is called here, and who it is


def of_account(who: str, day: date | None = None, days: int | None = None) -> str:
    """Everything that one account asked and said is wrong, or that of one day by the player's own clock, as text."""
    return _told(*_gathered(_account(who), day, days))


def newest(most: int) -> str:
    """The last questions of all testers together, and the last things they said are wrong, as text."""
    turns, wrong = _gathered(_testers(), most=most)
    return _told(turns[-most:], wrong[-most:])


def _account(who: str) -> Whom:
    """On the hosted copy's state the players of the account with this address, and on this computer the player with
    this id."""
    if config.shared_state():
        known = accounts_cli.named(who)
        return _of_accounts([known], with_owner=True)
    try:
        player = players.find(who)
    except KeyError as err:
        here = ", ".join(one.id if one else players.USUAL for one in players.everyone())
        raise SystemExit(f"Nobody here has the id {who}. There are: {here}.") from err
    with config.playing_as(player):
        return [(_called(), player)]


def _testers() -> Whom:
    """Everyone with an account but the owner. Without accounts that is everyone on this computer."""
    if config.shared_state():
        accounts_cli.needs("ALLOWED_EMAIL")
        return _of_accounts(accounts_store.everybody(), with_owner=False)
    found: Whom = []
    for player in players.everyone():
        with config.playing_as(player):
            found.append((_called(), player))
    return found


def _of_accounts(known: list[accounts_store.Known], with_owner: bool) -> Whom:
    there = _there()
    found: Whom = []
    for one in known:
        owner = accounts_store.is_owner(one.email)
        if with_owner or not owner:
            theirs = [*(players.everyone() if owner else []), *accounts_store.players_of(one.id)]
            found += [(one.email, player) for player in theirs if there(player)]
    return found


def _gathered(
    whom: Whom, day: date | None = None, days: int | None = None, most: int = ALL
) -> tuple[list[Turn], list[Wrong]]:
    turns: list[Turn] = []
    wrong: list[Wrong] = []
    for who, player in whom:
        with config.playing_as(player), state.connect():
            zone = config.time_zone()
            since, until = "", ALWAYS
            if day:
                since, until = (_utc(one, zone) for one in (day, day + timedelta(days=1)))
            elif days:
                since = state.iso(datetime.now(UTC) - timedelta(days=days))
            turns += [_turn(row, row["id"], who, "", zone) for row in _rows(since, until, most)]
            wrong += _said_wrong(who, zone, since, until, most)
    return sorted(turns, key=lambda t: t.at), sorted(wrong, key=lambda w: w.at)


def _utc(day: date, zone) -> str:
    """When this day begins for the player, as the state writes a time."""
    return state.iso(datetime.combine(day, time(), zone).astimezone(UTC))


def _told(turns: list[Turn], wrong: list[Wrong]) -> str:
    """Both together, in the order they came, so that what was said stands beside what was done."""
    parts = [(t.at, f"{_headed(t.who, t.at, 'a question')}\nOn the board: {t.board}\n\n{t.whole}\n\n"
                    f"Did this help? {_helped(t)}") for t in turns]  # fmt: skip
    parts += [(w.at, f"{_headed(w.who, w.at, 'this is wrong')}\n{w.what}: {w.words}\n{w.about}") for w in wrong]
    counted = f"{_count(len(turns), 'question')}, and {_count(len(wrong), 'thing')} said to be wrong."
    return words.printable("\n\n\n".join([*(text for _, text in sorted(parts, key=lambda p: p[0])), counted]))


def _headed(who: str, at: datetime, what: str) -> str:
    return f"===== {who}, {at:%d %B %Y, %H:%M}: {what}"


def _helped(t: Turn) -> str:
    return f"{VERDICTS[t.verdict]}{f': {t.words}' if t.words else ''}" if t.verdict else "They did not say."


# ---------- the rules ----------


def subject(asked: str, used: Iterable[str], board: dict, steps: list[dict]) -> str:
    """What a question was about: by what the coach did for it, then by the notes it was given, then by what was on the
    board, and then by its own words."""
    if by_tool := next((_BY_TOOL[name] for name in used if name in _BY_TOOL), None):
        return by_tool
    taken = [i["id"] for s in steps if s["step"] == "items" for i in s["items"] if i["taken"]]
    for told in [*taken, *(s["result"] for s in _looked_up(steps))]:
        if (note := _NOTE.search(told)) and note[1] in knowledge.TOPICS:
            return knowledge.TOPICS[note[1]][0]
    if not asked:
        return MOVED if board.get("answer") else ELSE
    if by_board := next((name for part, name in _BY_BOARD.items() if board.get(part)), None):
        return by_board
    about = notesearch.about(asked)
    return knowledge.TOPICS[about.topic][0] if about else ELSE


def _looked_up(steps: list[dict]) -> list[dict]:
    return [s for s in steps if s["step"] == "tool" and s["name"] == "search_knowledge"]


def nothing_found(steps: list[dict]) -> str | None:
    """Why the coach had nothing to go by: no note on what it looked up, or neither a passage nor a tool."""
    for s in _looked_up(steps):
        if re.search(r'"notes": \[\]', s["result"]):
            return f'There is no note on "{s["args"].get("query", "")}"'
    searched = [s for s in steps if s["step"] == "search"]
    taken = any(i["taken"] for s in steps if s["step"] == "items" for i in s["items"])
    told = any(s["ok"] and s["name"] != "offer_choices" for s in steps if s["step"] == "tool")
    if not searched or taken or told:
        return None
    seen = sum(s["found"] for s in searched)
    return f"{f'None of {seen} passages was taken' if seen else 'No passage was found'}, and no tool was used"


def asked_again(first: str, second: str) -> bool:
    """Whether the second question looks like the first one in other words: it says that the answer was not it, or most
    of what it asks about was asked before."""
    if first and _NOT_THAT.match(second):
        return True
    a, b = set(notesearch.words(first)), set(notesearch.words(second))
    return bool(a) and (a == b or (len(a & b) >= 2 and 2 * len(a & b) >= min(len(a), len(b))))


# ---------- the page ----------


def write(days: int | None = None) -> Path:
    path = state.report_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(page(read(days)), encoding="utf-8")
    os.replace(tmp, path)
    return path


def page(found: Found) -> str:
    turns = found.turns
    names = len({t.who for t in turns}) > 1
    down = [t for t in turns if t.verdict in ("wrong", "missed")]
    nothing = [t for t in turns if t.nothing]
    stopped = [t for t in turns if t.status == "stopped"]
    failed = [t for t in turns if t.status not in ("done", "stopped")]
    waited = sorted((t for t in turns if t.seconds is not None and t.status == "done"), key=lambda t: t.seconds or 0)

    def table(rows: list[tuple[Turn, str]], head: str = "", none: str = "None.") -> str:
        if not rows:
            return f"<p>{none}</p>"
        body = "".join(
            f'<tr><td class="when">{_when(t, names)}<td>{t.level}<td>{_link(t)}{f"<td>{more}" if head else ""}'
            for t, more in rows
        )
        titles = f"<th>When<th>Level<th>Question{f'<th>{head}' if head else ''}"
        return f"<table><thead><tr>{titles}<tbody>{body}</table>"

    counted = Counter(t.verdict for t in turns)
    numbers = [
        ("asked", "Questions", len(turns)), ("marks", "It helped", counted["helped"]),
        ("marks", "Marked down", len(down)), ("again", "Asked again", len(found.again)),
        ("nothing", "Nothing found", len(nothing)), ("stops", "Stopped", len(stopped)),
        ("stops", "No answer came", len(failed)), ("wrong", "Said to be wrong", len(found.wrong)),
    ]  # fmt: skip
    if waited:
        numbers.append(("waits", "Half were answered within", _seconds(median(t.seconds or 0 for t in waited))))
    late = waited[-max(1, len(waited) // 10)].seconds or 0 if waited else 0
    written = f"{datetime.now(config.time_zone()):%d %B %Y, %H:%M}"
    parts = [
        f"<h1>What players ask</h1><p>Written {written}. {_span(found, names)} "
        "This page repeats what people wrote, also what they delete after this. Keep it on this computer, and write it "
        "again now and then.</p>",
        "<dl>" + "".join(f'<div><dt><a href="#{to}">{name}</a><dd>{n}</div>' for to, name, n in numbers) + "</dl>",
        '<h2 id="asked">What is asked</h2>', _subjects(turns, table),
        '<h2 id="marks">Marked down</h2>',
        table([(t, _verdict(t)) for t in reversed(down)], "What they said"),
        '<h2 id="again">Asked again right after the answer</h2><p>Found by their words, so some only go on with the '
        "same thing.</p>",
        table([(a, _link(b)) for a, b in reversed(found.again)], "And then"),
        '<h2 id="nothing">Where nothing was found</h2>',
        table([(t, escape(t.nothing or "")) for t in reversed(nothing)], "What was missing"),
        '<h2 id="waits">How long they waited</h2>',
        f"<p>From the question to the last word. One in ten took {_seconds(late)} or more. The slowest:</p>"
        if waited else "<p>Nothing is known about that yet.</p>",
        table([(t, _seconds(t.seconds or 0)) for t in reversed(waited[-SLOWEST:])], "Took", ""),
        '<h2 id="stops">Where they stopped</h2><h3>Before the answer had ended</h3>',
        table([(t, "") for t in reversed(stopped)]),
        "<h3>No answer came</h3>", table([(t, "") for t in reversed(failed)]),
        "<h3>The last question of each conversation</h3>",
        table([(t, _verdict(t)) for t in reversed(found.last)], "What they said"),
        '<h2 id="wrong">Said to be wrong</h2><p>Puzzles, labels of moves and patterns.</p>',
        *(_wrong(w, names) for w in reversed(found.wrong)),
        "<h2>Every question</h2>", *_all(turns, names),
    ]  # fmt: skip
    return _HEAD + "\n".join(parts) + "\n</main></html>\n"


def _span(found: Found, names: bool) -> str:
    if not found.turns:
        return "Nobody has asked anything yet."
    days = sorted(t.at for t in found.turns)
    people = f" of {len({t.who for t in found.turns})} players" if names else ""
    return (
        f"{_count(len(found.turns), 'question')} in {_count(len(found.last), 'conversation')}{people}, "
        f"{days[0]:%d %B %Y} to {days[-1]:%d %B %Y}."
    )


def _count(n: int, thing: str) -> str:
    return f"{n} {thing}{'' if n == 1 else 's'}"


def _seconds(n: float) -> str:
    return f"{n:.1f}&nbsp;s" if n < 10 else f"{n:.0f}&nbsp;s"


def _wrong(w: Wrong, names: bool) -> str:
    return (
        f'<details><summary><span class="when">{_when(w, names)}</span> {w.what}: {escape(w.words)}</summary>'
        f"<div><pre>{escape(w.about)}</pre></div></details>"
    )


def _when(t: Turn | Wrong, names: bool) -> str:
    return f"{f'{escape(t.who)}, ' if names else ''}{t.at:%d %b %H:%M}"


def _said(t: Turn) -> str:
    return escape(t.asked[:200] + ("..." if len(t.asked) > 200 else "")) or "(a move on the board)"


def _verdict(t: Turn) -> str:
    """What they said about the answer."""
    return f"<b>{VERDICTS[t.verdict]}</b>{f'. {escape(t.words)}' if t.words else ''}" if t.verdict else ""


def _link(t: Turn) -> str:
    return f'<a href="#turn-{t.number}">{_said(t)}</a>'


def _subjects(turns: list[Turn], table) -> str:
    """How often each subject was asked about at each level, and the questions themselves under it."""
    levels = [name for name in level.STEPS if any(t.level == name for t in turns)]
    by: dict[str, list[Turn]] = {}
    for t in turns:
        by.setdefault(t.subject, []).append(t)
    order = sorted(by, key=lambda name: (name == ELSE, -len(by[name]), name))
    rows, lists = [], []
    for n, name in enumerate(order):
        asked = by[name]
        cells = "".join(f'<td class="n">{sum(t.level == one for t in asked) or ""}' for one in levels)
        rows.append(f'<tr><td><a href="#about-{n}">{escape(name)}</a>{cells}<td class="n">{len(asked)}')
        lists.append(
            f'<details><summary>{escape(name)} ({len(asked)})</summary><div id="about-{n}">'
            f"{table([(t, '') for t in reversed(asked)])}</div></details>"
        )
    head = "".join(f'<th class="n">{one}' for one in levels)
    return f'<table><thead><tr><th>About{head}<th class="n">All<tbody>{"".join(rows)}</table>{"".join(lists)}'


def _all(turns: list[Turn], names: bool) -> Iterable[str]:
    before: dict[int, Turn] = {}
    after: dict[int, Turn] = {}
    newest: dict[str, Turn] = {}  # of each conversation so far
    for t in turns:
        if last := newest.get(t.chat):
            before[t.number], after[last.number] = last, t
        newest[t.chat] = t
    for t in turns:
        mark = f"<p>They said: {_verdict(t)}</p>" if t.verdict else ""
        ways = ("Before", before.get(t.number)), ("After", after.get(t.number))
        yield (
            f'<details><summary><span class="when">{_when(t, names)}</span> {_said(t)}</summary>'
            f'<div id="turn-{t.number}">{mark}<p>{escape(t.subject)}, {t.level}</p><pre>{escape(t.whole)}</pre>'
            f"{''.join(f'<p>{way}: {_link(other)}</p>' for way, other in ways if other)}</div></details>"
        )


# There is no script in it and it may load nothing, whatever a player has written. A link into something that is folded
# opens it.
_HEAD = """<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width">
<title>What players ask</title>
<style>
:root { color-scheme: light dark; --ink: light-dark(#1c1d20, #ececee); --soft: light-dark(#63656c, #9b9da5);
  --line: light-dark(#e2e3e8, #33353b); --page: light-dark(#fcfcfd, #1a1b1e); --tint: light-dark(#eef0f5, #26282d);
  --link: light-dark(#2b5ca3, #8db8f5); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 15px/23px system-ui, sans-serif; }
main { max-width: 1080px; margin: 0 auto; padding: 32px 24px 80px; }
h1 { margin: 0 0 8px; font-size: 26px; line-height: 32px; }
h2 { margin: 44px 0 8px; font-size: 19px; line-height: 26px; }
h3 { margin: 24px 0 4px; font-size: 15px; }
p { max-width: 720px; margin: 0 0 12px; color: var(--soft); }
a { color: var(--link); text-decoration: none; overflow-wrap: anywhere; }
td:first-child a { overflow-wrap: normal; }
a:hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 3px; }
dl { display: flex; flex-wrap: wrap; gap: 12px 32px; margin: 20px 0 0; }
dt { font-size: 13px; line-height: 18px; }
dd { margin: 0; font-size: 22px; line-height: 30px; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 7px 16px 7px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { color: var(--soft); font-size: 13px; font-weight: 500; }
.n { width: 84px; text-align: right; font-variant-numeric: tabular-nums; }
td.when, td.when + td { width: 1%; }
.when { color: var(--soft); white-space: nowrap; font-variant-numeric: tabular-nums; }
details { border-bottom: 1px solid var(--line); }
table + details { margin-top: 20px; border-top: 1px solid var(--line); }
summary { padding: 7px 0; cursor: pointer; overflow-wrap: anywhere; }
details > div { padding: 4px 0 16px 18px; scroll-margin-top: 60px; }
pre { margin: 0 0 12px; padding: 14px 16px; border-radius: 8px; background: var(--tint);
  font: 13px/20px ui-monospace, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
<main>
"""
