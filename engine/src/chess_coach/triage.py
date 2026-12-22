"""Which moves a fast scan cannot be trusted on, so they are searched again at full depth."""

SCAN_LOSS = 0.04


def flagged(rows: list[dict]) -> list[int]:
    """Indexes of the rows worth a deep look."""
    return [i for i, r in enumerate(rows) if r["loss"] >= SCAN_LOSS]
