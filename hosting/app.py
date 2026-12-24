"""What Vercel runs: the same API as `chess-coach serve`, as the private hosted copy.

`scripts/deploy.sh` puts this file at the top of what it uploads, with the backend's source under `engine/`.
"""

import logging
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "engine" / "src"))

# Set here and not in Vercel's settings, so that no missing setting can leave the site open to everyone.
os.environ.update(CHESS_COACH_HOSTED="1", CHESS_COACH_STATE="postgres", CHESS_COACH_PROVIDER="openrouter")
os.environ.setdefault("CHESS_COACH_DATA_DIR", "/tmp/chess-coach")  # noqa: S108 - the only place that can be written

from chess_coach.server import create_app  # noqa: E402 - it reads the settings above

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # it logs addresses, which name the Supabase project

app = create_app()
