"""Files that are replaced as a whole, so that nobody reads half of one."""

import os
import time
from pathlib import Path

WAITS = (0.05, 0.1, 0.2, 0.4, 0.8, 1.6)


def replace(part: Path, path: Path) -> None:
    """Put `part` in the place of `path`. Windows refuses that while somebody has `path` open, such as another request
    or a virus scanner, and they are done in a moment."""
    for wait in WAITS:
        try:
            os.replace(part, path)
            return
        except PermissionError:
            time.sleep(wait)
    os.replace(part, path)
