"""The shelf: every text the coach may read from, cut into passages, and the search over them.

`passages.py` has the shape of a passage and makes them from the notes. `finding.py` looks for them, and `find` is the
one way in.
"""

from chess_coach.shelf.finding import Found, find
from chess_coach.shelf.passages import Passage

__all__ = ["Found", "Passage", "find"]
