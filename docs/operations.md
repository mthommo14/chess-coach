# Running the hosted copy

For the owner: releasing, going back, and what to look at when something is wrong.
The [README](../README.md#put-a-private-copy-online) says how the copy is set up, and [worker.md](worker.md) is about the computer that reads everybody's games.

## Release

1. The change is on `main`, and `main` is checked out with nothing uncommitted.
2. Make a [backup](#back-up) when the change touches `migrations.py`.
3. `./scripts/deploy.sh --production`, with `--settings` when a setting in `.env` has changed.
   `--settings` sends what `.env` says now, and nothing that only this computer's own settings have.
   Before it sends anything it names every setting that is missing, and stops when the site needs one of them.
   Who may sign up and whom the email is from are among those, so a release cannot close the site by accident.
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
| Is the database up? | `/api/health?database=true` has `"database":"ready"` in its answer, or is the error `503` |
| Which version is live? | "The source code of this copy", at the top of `/notices.txt` |
| What went wrong with a request? | `vercel logs <address>`. Vercel keeps them for a short time on the free plan |
| Does the worker run? | `chess-coach accounts list` ends with when it was last heard of |
| What did the worker do? | `engine/data-site/worker.log`, and `players/<id>/work.log` beside it |
| Who uses how much? | `chess-coach accounts list` |
| Why did the coach say that? | `chess-coach traces` for the copy on your own computer |

While the worker is stopped, people who wait see that their games are waiting, and nothing is lost.

## Get a message when something stops

Two kinds of free service do this, and both send the message to as many people as you name.

**For the worker and the backup**, one that sends a message when it has not been called for a while, such as [Healthchecks.io](https://healthchecks.io).
Make a check for each there, and put the addresses that it gives you in `.env`:

| Setting | Who calls it | Period | Grace time |
|---|---|---|---|
| `CHESS_COACH_WORKER_ALIVE_URL` | The worker, once a minute while it works and can reach the database | 2 minutes | 5 minutes |
| `CHESS_COACH_BACKUP_ALIVE_URL` | `chess-coach backup`, each time that one was made | 1 day | 6 hours |

Stop the worker and start it again, so that it reads the setting.
Whoever has such an address can say that all is well, so keep it as you keep a key.
When the service itself does not answer, the worker goes on and notes it once in its log.

**For the site and its database**, one that opens an address every few minutes, such as [UptimeRobot](https://uptimerobot.com).
Have it open `https://<your site>/api/health?database=true` and look for the words `"database":"ready"`.
The words matter: a version of the site from before this check answers as if all were well.
It has to ask with `GET`.
Anybody may open that address, and however many do, each copy of the server asks the database once in 10 seconds at most.

Name each check after what has stopped, and put the first step from this table in its description.

| What stopped | What to do first |
|---|---|
| The worker | Look whether the computer is on, online and signed in. Then read the end of `engine/data-site/worker.log`, and start it with `scripts\worker-start.ps1` |
| The backup | Run `uv run --env-file ../.env chess-coach backup` in `engine/` and read what it says |
| The site or its database | Open `/api/health`. When it answers, the database is away: look at the project in Supabase, which pauses one on the free plan that nobody uses. When it does not, look at the last deployment in Vercel, and [go back](#go-back) if it is new |

Try each one once: stop the worker, and wait for the message.
Pause the check in the service before you stop the worker on purpose for longer.
