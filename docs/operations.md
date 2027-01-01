# Running the hosted copy

For the owner: releasing, going back, and what to look at when something is wrong.
The [README](../README.md#put-a-private-copy-online) says how the copy is set up, and [worker.md](worker.md) is about the computer that reads everybody's games.

## Release

1. The change is on `main`, and `main` is checked out with nothing uncommitted.
2. Make a [backup](#back-up) when the change touches `migrations.py`.
3. `./scripts/deploy.sh --production`, with `--settings` when a setting in `.env` has changed.
   `--settings` sends what `.env` says now, so a setting that may be left out and is missing there goes back to its default: without `CHESS_COACH_SIGN_UP=open`, nobody but the owner can sign in any more.
   Only `CHESS_COACH_DAILY_USD` and `CHESS_COACH_BUCKET` then stay as they were sent before.
4. Run `chess-coach publish` when the README or the notes of the release say so, such as after a change to which part of the puzzle library goes online.
5. Stop the worker and start it again, so that it runs the same version.
6. Open the site, sign in, open a game and ask the coach one question.
   The line "The source code of this copy" at the top of `/notices.txt` names the commit that is live.

## Go back

```bash
vercel rollback <address of the deployment before> --scope <your Vercel team>
```

- On Vercel's free plan only the deployment just before can be gone back to.
- **After that, Vercel no longer puts a new deployment live by itself.**
  Deploy the mend, then run `vercel promote <its address> --scope <your Vercel team>`, which also ends that state.
- Settings are not rolled back.
- The database is not either, and need not be: a migration only adds, so the version before it still runs.

## Back up

The games can be fetched and analysed again.
Accounts, talks, puzzles tried and notes cannot, and they are only in the database.

- Supabase makes daily backups on its paid plans, and none on the free one.
- On the free plan, save the schemas whose names begin with `chess_coach` with [`supabase db dump`](https://supabase.com/docs/reference/cli/supabase-db-dump) or `pg_dump`, and keep the files away from Supabase and out of this repository.
- Try once to bring one back into an empty database.
- The files in the bucket are in no backup of the database.
  `publish` and the worker make them anew.

Nothing in this repository does this by itself yet.

## When something is wrong

| What | Where to look |
|---|---|
| Is the site up? | `/api/health` answers `"ok": true`. It says that the server runs, and nothing of the database |
| Which version is live? | "The source code of this copy", at the top of `/notices.txt`. `build` in `/api/health` begins with the same commit |
| Which version gave an answer? | The step "Made by the rules" in `chess-coach traces` and in what `chess-coach heard` opens under a question. On the hosted copy it begins with the commit |
| What broke, for whom and when? | `chess-coach errors`, and `chess-coach errors <code>` for the code that a player sends you. It has the last 30 days, of the browser, the server and the worker |
| What did the error say? | `vercel logs <address>`. Vercel keeps them for an hour on the free plan, and `chess-coach errors` leaves the words out, because they can have something of the player's in them |
| Does the worker run? | `chess-coach accounts list` ends with when it was last heard of |
| What did the worker do? | `engine/data-site/worker.log`, and `players/<id>/work.log` beside it |
| Who uses how much? | `chess-coach accounts list` |
| Why did the coach say that? | `chess-coach traces` for the copy on your own computer |

A place in the browser's script, such as `index-0a1b2c.js:3:4567`, is a line and a column of a file that has been made small.
To see what stands there, check out the commit that the version begins with, run `npm run build:web -- <folder>` in `app/`, and look at that column of the script with the same name.
The names of variables are short in it, but those of properties and every word on the page are as in the source.

Nobody is told by themselves when the worker stops.
People who wait see that their games are waiting, and nothing is lost.
