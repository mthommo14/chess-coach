"""A file that somebody is reading is replaced all the same, a moment later."""

import threading

import pytest

from chess_coach import files, players


def test_a_file_is_replaced_once_its_reader_is_done(tmp_path):
    path, part = tmp_path / "game.json", tmp_path / "game.part"
    path.write_text("old", encoding="utf-8")
    part.write_text("new", encoding="utf-8")
    reader = path.open(encoding="utf-8")
    done = threading.Timer(0.2, reader.close)
    done.start()
    files.replace(part, path)
    done.join()
    assert path.read_text(encoding="utf-8") == "new"
    assert not part.exists()


def test_one_that_is_never_let_go_is_an_error_in_the_end(tmp_path, monkeypatch):
    def refused(*_):
        raise PermissionError

    monkeypatch.setattr(files, "WAITS", (0, 0))
    monkeypatch.setattr(files.os, "replace", refused)
    with pytest.raises(PermissionError):
        files.replace(tmp_path / "part", tmp_path / "whole")


def test_a_setting_is_kept_while_somebody_reads_the_settings(tmp_path):
    path = tmp_path / "player.json"
    players._write(path, {"name": "Robin"})
    reader = path.open(encoding="utf-8")
    done = threading.Timer(0.2, reader.close)
    done.start()
    players._write(path, {"name": "Kim"})
    done.join()
    assert '"Kim"' in path.read_text(encoding="utf-8")
