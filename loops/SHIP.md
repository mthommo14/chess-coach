# A round that ships

What the loops kept is on the branch `loops`.
This round brings it into `main` through the gate and a pull request, and stops there: the live site changes only when the owner says so.

Your checkout is on a branch of its own that starts at `loops`.
Its packages are shared with the program that serves the live site: `uv run` only with `--no-sync`, never `uv sync` or `npm ci`.

1. **See what is in it.** `git log --first-parent --oneline origin/main..HEAD` and the new lines of `loops/ledger/`. Read the whole diff once: do the changes fit together?
2. **Test the whole.** Every test of `engine/` and `app/`, types, lint and the web build, through `loops/heavy.py`; the bugs that were mended, when there are any: `python -m loops.walking.ground loops.walking.proving <checkout> mended`. Each round was tested alone, and two that are fine alone can break each other.
3. **Look at it.** Serve it with `python -m loops.stand`, open every page at 1440x900, 1024x768 and 390x844 in light and dark, and play through what changed. Keep the pictures that show a change, before and after, in your work folder.
4. **Look for what is private**: `.scratch_loops/private.py origin/main HEAD`. Anything it finds stops the round.
5. **When something is wrong**, mend it here if it is small. Otherwise take that round's merge out (`git revert -m 1 <merge>`), and write an `idea` for its loop that says what broke.
6. **The gate.** From your checkout, with `NM_HOME` set to the folder `.no-mistakes-chessbrain` in the home folder of this computer's user and `NO_MISTAKES_NO_UPDATE_CHECK=1`: `no-mistakes axi run --skip=document --intent "..."`. The intent says what the owner asked for (`.scratch_loops/REQUEST.md`) and, for each kept round, what changed and the numbers. The skill `no-mistakes` tells how to drive it. The owner has asked not to be asked: decide on every finding yourself, and send back with `--action fix` whatever a player would meet. Never update no-mistakes, never use `git push`.
7. **The pull request.** Give it a title and a text that a person can read in a minute: what a player notices, the numbers before and after, what was dropped. No paths of this computer in it. Link it with `link_pull_request` when you have that tool.
8. **Merge** when the gate says `checks-passed`: `gh pr merge <n> --merge`.
9. `python -m loops.run shipped <round>` from `.scratch_loops/base`. It checks that `main` has it all, and brings `loops` up to date. Leave the main checkout as it is: the worker that reads the games of the live site runs from there.

Then end your turn with three sentences for the owner: what is new for a player, the best number, and that it is not live yet.
