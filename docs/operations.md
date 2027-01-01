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

`chess-coach backup` saves all of that in one encrypted file, and deletes the backups that are older than 30 days.
It runs on your computer, and it only reads the database.
Supabase makes daily backups of its own on its paid plans, and none on the free one.

### Set it up

1. Make a key, in `engine/`:

   ```bash
   uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```

   **Keep a copy of it away from this computer, such as in a password manager.**
   Without the key nobody can open a backup, and you cannot either.
2. Make a folder for the backups, outside of this repository.
   Any folder will do that this computer can write to, such as one on another disk, or one that a program copies to storage somewhere else.
   A backup that is only on this computer is gone when the computer is.
3. Put both in `.env`, with your own folder between the single quotes:

   ```
   CHESS_COACH_BACKUP_DIR='D:/backups/chess'
   CHESS_COACH_BACKUP_KEY='<the key>'
   ```

   Write `/` in place of each `\` of a Windows path, which Windows takes too.
   `uv` can take a `\` for something else, and then it leaves out that line and every line below it.

4. Say so on the privacy page first, which does not know of backups yet.
   Put this in `app/PRIVACY.md`, under "How long I keep it":

   > Every night an encrypted copy of everything but your games from Chess.com or Lichess and what I work out from them is made and kept at [the place you chose].
   > It is deleted after 30 days.
   > Our talks and your puzzle sets are in it, with the positions from your games that they show.

   And this under "How to delete it", after the sentence about deleting the account:

   > What you deleted stays in those copies for up to 30 days, and nobody looks at it there.

   On the same day, soften the words "nobody can bring them back" on that page, and in `Mine.tsx` and `words.ts` in `app/src/features/desktop/library/you/`, because a backup can.
   Then run `npm run about` in `app/`, and [release](#release) it.
   **Make no backup before that page is live.**
   An old backup is only deleted when a new one is made, so if you ever stop making them, delete those that are left yourself.
5. Make the first one:

   ```bash
   cd engine && uv run --env-file ../.env chess-coach backup
   ```

6. Have it made every night.
   On Windows, in PowerShell at the top of the repository:

   ```powershell
   $do = New-ScheduledTaskAction -Execute (Get-Command uv).Source -WorkingDirectory "$PWD\engine" -Argument 'run --no-sync --env-file ../.env chess-coach backup'
   $when = New-ScheduledTaskTrigger -Daily -At 03:30
   $how = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
   Register-ScheduledTask -TaskName 'ChessBrain backup' -Action $do -Trigger $when -Settings $how
   ```

   It runs while you are signed in, and after a night in which the computer was off it runs when you are back.
   On Linux, a line in `crontab -e`, with the whole path of `uv`:

   ```
   30 3 * * * cd /path/to/chess-coach/engine && /path/to/uv run --no-sync --env-file ../.env chess-coach backup
   ```

7. Have a [message](#get-a-message-when-something-stops) sent when a night is missed.

`uv` takes a setting that the computer itself has before the one in `.env`, so have these two in one place only.
A backup that fails deletes nothing, and says why when you run the command yourself.
Somebody who deletes their account is still in the backups of the 30 days before.

### Bring one back

`chess-coach restore` only writes to a database that has nothing of ChessBrain in it, so it cannot overwrite the live one.
It needs the key that the backup was made with.
When it fails half way, it takes away what it had written.

Try it once before you need it, with a database that you throw away afterwards:

```bash
docker run --rm -d --name chessbrain-try -p 127.0.0.1:55433:5432 -e POSTGRES_PASSWORD=test postgres:17
cd engine
uv run --env-file ../.env chess-coach restore <the backup> --to "host=127.0.0.1 port=55433 user=postgres password=test dbname=postgres"
docker exec chessbrain-try psql -U postgres -c "SELECT message FROM chess_coach.chat_history LIMIT 5"
docker stop chessbrain-try
```

The talks of somebody with an account are in `chess_coach_<the id of their player>`, and the others in `chess_coach`.

When the live database is lost:

1. Stop the worker.
2. Make a new Supabase project, and put its address, key, database host and password in `.env` in place of the old ones.
3. `uv run --env-file ../.env chess-coach restore <the backup>`, without `--to`.
4. Run `chess-coach publish`.
5. Shut out and delete once more the accounts that were shut out or deleted after the backup was made, as said below.
6. Start the worker, and [release](#release) with `--settings`.

Nobody is signed in after a restore, so everybody has to sign in once more, and you too.
That way a phone that somebody signed out after the backup was made stays signed out.

The backup does not know which accounts were shut out or deleted after it was made, so they are there again and can be used:

- **Those that you shut out:** `chess-coach accounts stop <address>`.
- **Those that were deleted**, by you or by the people themselves: `chess-coach accounts delete <address>`.
  Look in `engine/data-site/worker.log`, and in `worker.log.old` beside it if there is one, for `remove of <player id>` after the time of the backup.
  The log has the time of your computer, and the name of the backup has it in UTC.
  `chess-coach accounts list` shows whose id it is.
  Unlinking an account on Chess.com or Lichess writes the same line, so check each one.
  When the log has other work for that id further down, the account was not deleted.
  When it has none, ask them before you delete it: somebody who only unlinked has to do that once more themselves.
  The list can be incomplete: an account that was deleted while the worker was stopped, and that it had not got to when the database was lost, is not in the log.

A backup of an older version of ChessBrain can be brought back with a newer one, and not the other way round.

- The files in the bucket are in no backup.
  `publish` and the worker make them anew.
- The shelf (`chess_shelf`) is not either.
  `chess-coach shelf push` puts it there again.

## When something is wrong

| What | Where to look |
|---|---|
| Is the site up? | `/api/health` answers `"ok": true`. It says that the server runs, and nothing of the database |
| Is the database up? | `/api/health?database=true` has `"database":"ready"` in its answer, or is the error `503` |
| Which version is live? | "The source code of this copy", at the top of `/notices.txt` |
| What went wrong with a request? | `vercel logs <address>`. Vercel keeps them for a short time on the free plan |
| Does the worker run? | `chess-coach accounts list` ends with when it was last heard of |
| Was there a backup last night? | The newest file in the folder of `CHESS_COACH_BACKUP_DIR` has its time in its name, in UTC |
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
