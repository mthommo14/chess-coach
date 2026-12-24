"""Heavy packages that load when they are first used, and not when a module that mentions them does.

The pipeline needs polars and the coach on this machine needs the Claude Agent SDK, but reading games, puzzles and
reviews needs neither. The hosted copy leaves both out, which keeps it about 500 MB smaller.
"""

import importlib
from types import ModuleType


class Lazy:
    """Stands for a module until something in it is asked for."""

    def __init__(self, name: str):
        self._name = name

    def load(self) -> ModuleType:
        return importlib.import_module(self._name)

    def __getattr__(self, item: str):
        return getattr(self.load(), item)


pl = Lazy("polars")
schemas = Lazy("chess_coach.schemas")
sdk = Lazy("claude_agent_sdk")
