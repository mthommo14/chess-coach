"""The API must start without the packages the hosted copy leaves out."""

import subprocess
import sys

LEFT_OUT = ("polars", "pyarrow", "numpy", "scipy", "sklearn", "claude_agent_sdk", "mcp")


def test_the_server_starts_without_the_heavy_packages():
    code = (
        f"import sys; sys.modules.update(dict.fromkeys({LEFT_OUT!r}))\n"  # None makes an import fail
        "import chess_coach.server"
    )
    run = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert run.returncode == 0, run.stderr
