"""Who the made-up learners are. Eight of them, because a number that is told from fewer pairs is told by luck."""

from dataclasses import dataclass

# What costs the made-up player of `evals/player` most in their own games: quiet slips in the middlegame, material given
# away, and captures that were missed (GET /api/progress says so of them).
BLIND = frozenset({"quietMove", "defensiveMove", "hangingPiece"})


@dataclass(frozen=True)
class Who:
    name: str
    is_: str  # for whoever reads the log
    seed: int
    level: str | None  # what they told the app, or None for what their account's rating says
    sight: str  # one of head.SIGHT
    reads: bool  # who does not read presses the light button, whatever it says
    thinks: float  # seconds for a move
    size: tuple[int, int]
    days: tuple[int, ...]  # the days they come
    pictures: tuple[int, ...] = ()  # the days of which pictures are kept
    blind: frozenset[str] = BLIND


WIDE, PHONE, TABLET = (1440, 900), (390, 844), (1024, 768)
DAILY = (0, 1, 2, 3, 5, 7)

CAST = {who.name: who for who in (
    Who("newcomer", "has never played before this week", 11, "new", "weak", True, 25, WIDE, DAILY, (0, 3)),
    Who("child", "nine years old, reads one line at most", 12, "beginner", "weak", False, 10, TABLET, DAILY, (0, 3)),
    Who("bored", "on the sofa, presses the biggest button", 13, "beginner", "club", False, 12, PHONE, DAILY, (0, 3)),
    Who("club", "rated about 1100, the same mistakes for years", 14, None, "club", True, 30, WIDE, DAILY, (0, 3)),
    Who("blitz", "three-minute games and nothing else", 15, None, "club", False, 6, WIDE, DAILY, (0, 3)),
    Who("strong", "a strong club player", 16, "strong", "strong", True, 40, WIDE, DAILY),
    Who("on a phone", "a club player who never opens a computer", 17, None, "club", True, 25, PHONE, DAILY),
    Who("now and then", "comes twice a week", 18, None, "club", False, 20, WIDE, (0, 3, 6, 7)),
)}  # fmt: skip
