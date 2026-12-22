"""Which moves a fast scan cannot be trusted on, so they are searched again at full depth.

The rule is a plain threshold on the loss the depth-10 scan sees. `experiments/triage.py` measured it on 300 open
Lichess games (18,964 moves, 12.0% of them mistakes or blunders by a deep evaluation), each scored by models that
had not seen the game:

    moves searched again to catch 95% of the mistakes (95% interval over games)
    this threshold          24.1% (21.4%-27.4%)
    logistic regression     23.2% (21.3%-26.3%)
    boosted trees           22.5% (20.5%-25.8%)

Seventeen features and a trained model save one or two moves in a hundred, inside the noise, so there is no model to
ship. At 0.04 the rule caught 95.8% of the mistakes and searched 26.7% of the moves again. The full analysis that
follows a quick look searches everything, so what the rule misses is found then.
"""

SCAN_LOSS = 0.04


def flagged(rows: list[dict]) -> list[int]:
    """Indexes of the rows worth a deep look."""
    return [i for i, r in enumerate(rows) if r["loss"] >= SCAN_LOSS]
