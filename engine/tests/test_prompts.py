"""The playbook: small files, each rule in one place, and each job's notes delivered when the job starts."""

import re

from chess_coach import config, level
from chess_coach.coach import prompts, tools
from chess_coach.config import Coaching


def spec(name: str, where: str = "mcp") -> tools.Spec:
    return next(s for s in tools.specs(where) if s.name == name)


def test_every_job_names_real_tools_and_no_tool_has_two_jobs():
    known = {s.name for s in tools.SPECS}
    named = [t for names, _ in prompts.jobs().values() for t in names]
    assert set(named) <= known and len(named) == len(set(named))


def test_every_route_starts_with_a_tool_both_kinds_of_coach_have():
    both = {s.name for s in tools.specs("app")} & {s.name for s in tools.specs("mcp")}
    routes = (prompts.PLAYBOOK / "routes.md").read_text(encoding="utf-8")
    rows = [line for line in routes.splitlines() if line.startswith("| ") and "`" in line]
    assert rows and {t for line in rows for t in re.findall(r"`(\w+)`", line)} <= both


def test_only_a_chat_without_a_board_passes_moves_on():
    """In the app the game is on the board: the coach once played on beside it, in a game nobody could see."""
    assert "play_practice_move" in {s.name for s in tools.specs("mcp")}
    assert "play_practice_move" not in {s.name for s in tools.specs("app")}
    assert "play_practice_move" in prompts.contract("practice", board=False)
    assert "play_practice_move" not in prompts.contract("practice", board=True)


def test_the_playbook_never_guesses_who_the_player_is():
    for path in prompts.PLAYBOOK.rglob("*.md"):
        text = path.read_text(encoding="utf-8")
        assert "\u2014" not in text, path
        if path.name in ("voice.md", "memory.md"):
            continue  # these say not to write "he"
        assert not re.search(r"\b(he|him|his|she|her)\b", text), path


def test_what_is_always_read_stays_small():
    assert len(prompts.rules_for_text_chat()) < 7_000 and len(prompts.app_prompt()) < 11_000
    assert len(prompts.INSTRUCTIONS) < 2_000  # clients cut longer instructions
    for text in (prompts.rules_for_text_chat(), prompts.app_prompt()):
        assert "{{" not in text and "Rules for chess facts" in text


def test_the_coach_knows_who_it_speaks_to(data_dir, monkeypatch):
    told = prompts.app_prompt
    assert "the personal chess coach of the chess.com player example_player." in told()
    assert "take them for a beginner. Name the piece with its square" in told()
    level.say("strong")
    assert "The player says they are a strong player. Give the line with its reason" in told()
    monkeypatch.setattr(config, "site", lambda: "lichess")
    assert "the lichess player example_player." in told()
    monkeypatch.setattr(config, "username", lambda: "")
    assert "a player without an account on a chess site, so none of their games are here." in told()


def test_the_coach_can_speak_before_anybody_is_set_up(data_dir, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.setattr(config, "player_file", lambda: data_dir / "no-player.json")
    assert "a player without an account" in prompts.app_prompt()


def test_the_rules_stay_small_for_every_player(data_dir, monkeypatch):
    monkeypatch.setattr(prompts, "player_name", lambda: None)
    monkeypatch.setattr(config, "username", lambda: "")
    for name in level.STEPS:
        level.say(name)
        assert len(prompts.rules_for_text_chat()) < 7_000 and len(prompts.app_prompt()) < 11_000, name


def test_how_they_want_to_be_spoken_to_is_there_in_the_next_conversation(data_dir):
    """ "Don't assume I know the modern names" was forgotten in the next tab."""
    before = prompts.app_prompt()
    assert "They asked this of you" not in before
    said = "You don't know the modern names of things, so I say what they mean."
    kept = tools.remember({"kind": "preference", "text": said})["memory"]
    tools.remember({"kind": "check", "text": "Look at the clock."})
    for prompt in (prompts.app_prompt(), prompts.rules_for_text_chat()):
        assert f'and after those about chess facts: "{said}"' in prompt and "Look at the clock" not in prompt
    tools.update_memory({"id": kept["id"], "status": "dropped"})
    assert prompts.app_prompt() == before


def test_the_notes_go_by_the_players_own_focus_and_time_zone(monkeypatch):
    monkeypatch.setenv("CHESS_COACH_COACHING_FOCUS", "look at every check first")
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "Asia/Tokyo")
    said = prompts.contract("data", board=True)
    assert "Coaching focus agreed with the player: look at every check first" in said
    assert "the player is in Asia/Tokyo, now UTC+09:00." in said
    monkeypatch.setattr(prompts, "coaching", Coaching)
    assert prompts.NO_FOCUS in prompts.contract("data", board=True)


def test_a_job_is_explained_once_in_a_conversation(built):
    first, ok = tools.call(spec("get_mistakes"), {}, "s1")
    assert ok and "Lead with the first sentence of `answer`" in first["how_to"]
    assert "how_to" not in tools.call(spec("get_profile"), {}, "s1")[0]  # the same job
    assert "how_to" in tools.call(spec("get_mistakes"), {}, "s2")[0]
    assert "how_to" not in tools.call(spec("get_mistakes"), {}, None)[0]


def test_the_notes_fit_the_kind_of_chat():
    assert "next_puzzle" in prompts.contract("training", board=False)
    assert "next_puzzle" not in prompts.contract("training", board=True)
    assert "In a text chat" not in prompts.contract("training", board=True)


def test_the_tables_come_before_the_first_query(built):
    out, ok = tools.call(spec("query_data"), {}, "s3")
    assert ok and "`games`: one row per game, from Chess.com or Lichess" in out["how_to"]
    refused, ok = tools.call(spec("query_data"), {"sql": "DROP TABLE games"}, "s4")
    assert not ok and "how_to" in refused
