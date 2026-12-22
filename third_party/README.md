# Third-party code

## lichess-puzzler-tagger

- What: the Lichess puzzle theme tagger (`tagger/` folder of lichess-puzzler), which names the tactical themes of a puzzle line (fork, pin, hangingPiece, mateIn2 and so on).
- Source: https://github.com/ornicar/lichess-puzzler, folder `tagger/`.
- Commit: `8e24b6d5e2b9618e41581a327926e4ac67c610a2` (2026-10-23, "Merge pull request #30 from cakiki/master").
- Licence: GNU AGPL-3.0, see `lichess-puzzler-tagger/LICENSE` (the repository's licence file).
  Chess Coach as a whole is under the same licence.
- Modifications: none.
  The files are copied byte for byte, plus the repository's `LICENSE`.
  The backend calls the tagger through an adapter, `engine/src/chess_coach/tagger.py`, which loads `cook.py`, `model.py` and `util.py` without editing them.
  Only `cook.cook()` is used; `tagger.py` (MongoDB batch job) and `zugzwang.py` (needs an engine) are kept for completeness but never imported.
- Upstream pins `chess==1.3.0`; the backend runs it with `chess` 1.11, and the adapter's tests run upstream test cases to check it still tags correctly.
