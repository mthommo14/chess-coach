"""The API must start without the packages the hosted copy leaves out."""

import subprocess
import sys

import pytest

from chess_coach import stockfish

LEFT_OUT = ("polars", "pyarrow", "numpy", "scipy", "sklearn", "claude_agent_sdk", "mcp")


def test_the_server_starts_without_the_heavy_packages():
    code = (
        f"import sys; sys.modules.update(dict.fromkeys({LEFT_OUT!r}))\n"  # None makes an import fail
        "import chess_coach.server"
    )
    run = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert run.returncode == 0, run.stderr


def test_a_hosted_copy_unpacks_the_node_it_brings_along(tmp_path, monkeypatch):
    zstd = pytest.importorskip("compression.zstd")  # Python 3.14, which is what the hosted copy runs on
    node = b"#!/bin/sh\necho packed $1\n"
    packed = tmp_path / "stockfish" / "node.zst"
    packed.parent.mkdir()
    packed.write_bytes(zstd.compress(node))
    monkeypatch.setattr(stockfish, "BROUGHT_ALONG", packed.parent)
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path / "data"))
    command = stockfish.command()
    script = tmp_path / "stockfish" / "stockfish-19-lite-single.js"
    unpacked = tmp_path / "data" / "node"
    assert command == [str(unpacked), str(script)]
    assert unpacked.read_bytes() == node
    if sys.platform != "win32":  # the hosted copy runs on Linux, and Windows cannot run a shell script as a program
        assert subprocess.run(command, capture_output=True, text=True, check=True).stdout == f"packed {script}\n"
    packed.write_bytes(b"unpacked once only")
    assert stockfish.command() == command
    assert [p.name for p in (tmp_path / "data").iterdir()] == ["node"]
